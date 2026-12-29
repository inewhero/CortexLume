import { PatchPresetIdSchema, LayoutDefinitionSchema, type LayoutDefinition, type OptodeType } from '@cortexlume/contracts';

export const BUILTIN_PATCH_CATALOG_VERSION = 2 as const;
export const BUILTIN_PATCH_CATALOG_TIMESTAMP = '2000-01-01T00:00:00.000Z';

export const BUILTIN_PATCH_PRESET_IDS = PatchPresetIdSchema.options;

export type BuiltinPatchPresetId = typeof BUILTIN_PATCH_PRESET_IDS[number];

export interface BuiltinPatchPreset {
  readonly id: BuiltinPatchPresetId;
  readonly version: 1;
  readonly title: string;
  readonly description: string;
  readonly rows: number | null;
  readonly columns: number | null;
  readonly pitchMm: number;
  readonly layout: LayoutDefinition;
}

interface MutableLayoutSpec {
  templateAnchor?: LayoutDefinition['templateAnchor'];
  pitchMm?: number;
  description?: string;
  name: string;
  optodes: Array<{ key: string; label: string; type: OptodeType; uvMm: [number, number] }>;
  pairKeys: Array<[string, string]>;
}

/** Small synchronous hash used only to make stable UUID-shaped graph IDs. */
function stableUuid(namespace: string, value: string): string {
  const input = `${namespace}\0${value}`;
  const states = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  for (let offset = 0; offset < states.length; offset += 1) {
    let state = states[offset]!;
    for (let index = 0; index < input.length; index += 1) {
      state ^= input.charCodeAt(index) + offset * 0x9d;
      state = Math.imul(state, 0x01000193);
      state ^= state >>> 13;
    }
    states[offset] = state >>> 0;
  }
  const hex = states.map((state) => state.toString(16).padStart(8, '0')).join('').split('');
  hex[12] = '5';
  hex[16] = ((Number.parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8).join('')}-${hex.slice(8, 12).join('')}-${hex.slice(12, 16).join('')}-${hex.slice(16, 20).join('')}-${hex.slice(20).join('')}`;
}

function gridSpec(rows: number, columns: number): MutableLayoutSpec {
  const optodes: MutableLayoutSpec['optodes'] = [];
  const pairKeys: MutableLayoutSpec['pairKeys'] = [];
  let sourceCount = 0;
  let detectorCount = 0;
  for (let column = 0; column < columns; column += 1) {
    for (let row = 0; row < rows; row += 1) {
      const type: OptodeType = (row + column) % 2 === 0 ? 'source' : 'detector';
      const count = type === 'source' ? ++sourceCount : ++detectorCount;
      optodes.push({
        key: `${column}:${row}`,
        label: `${type === 'source' ? 'S' : 'D'}${count}`,
        type,
        uvMm: [(column - (columns - 1) / 2) * 30, ((rows - 1) / 2 - row) * 30],
      });
    }
  }
  // Canonical channel order: each horizontal row, then its following vertical boundary.
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      pairKeys.push([`${column}:${row}`, `${column + 1}:${row}`]);
    }
    if (row < rows - 1) {
      for (let column = 0; column < columns; column += 1) {
        pairKeys.push([`${column}:${row}`, `${column}:${row + 1}`]);
      }
    }
  }
  return { name: `${rows}x${columns} grid 30 mm`, optodes, pairKeys };
}

function crossSpec(): MutableLayoutSpec {
  return {
    name: '1S4D cross 30 mm',
    optodes: [
      { key: 'center', label: 'S1', type: 'source', uvMm: [0, 0] },
      { key: 'north', label: 'D1', type: 'detector', uvMm: [0, 30] },
      { key: 'east', label: 'D2', type: 'detector', uvMm: [30, 0] },
      { key: 'south', label: 'D3', type: 'detector', uvMm: [0, -30] },
      { key: 'west', label: 'D4', type: 'detector', uvMm: [-30, 0] },
    ],
    pairKeys: [['center', 'north'], ['center', 'east'], ['center', 'south'], ['center', 'west']],
  };
}

function materializeLayout(
  presetId: BuiltinPatchPresetId,
  spec: MutableLayoutSpec,
  namespace: string,
  timestamp: string,
  name = spec.name,
): LayoutDefinition {
  const optodes = spec.optodes.map((optode) => ({
    id: stableUuid(namespace, `optode:${optode.key}`),
    label: optode.label,
    type: optode.type,
    uvMm: [...optode.uvMm] as [number, number],
  }));
  const optodeByKey = new Map(spec.optodes.map((optode, index) => [optode.key, optodes[index]!]));
  const pairs = spec.pairKeys.map(([leftKey, rightKey], index) => {
    const left = optodeByKey.get(leftKey)!;
    const right = optodeByKey.get(rightKey)!;
    const source = left.type === 'source' ? left : right;
    const detector = left.type === 'detector' ? left : right;
    const nominalDistanceMm = Math.hypot(source.uvMm[0] - detector.uvMm[0], source.uvMm[1] - detector.uvMm[1]);
    return {
      id: stableUuid(namespace, `pair:${leftKey}:${rightKey}`),
      sourceId: source.id,
      detectorId: detector.id,
      channelNumber: index + 1,
      nominalDistanceMm,
      shortChannel: nominalDistanceMm <= 15 + 1e-8,
    };
  });
  return LayoutDefinitionSchema.parse({
    id: stableUuid(namespace, `layout:${presetId}`),
    version: 1,
    name,
    createdAt: timestamp,
    updatedAt: timestamp,
    gridSpacingMm: spec.pitchMm ?? 30,
    ...(spec.templateAnchor ? { templateAnchor: spec.templateAnchor } : {}),
    optodes,
    pairs,
  });
}

type Site = [x: number, y: number, source: boolean];

function distanceSpec(name: string, description: string, pitchMm: number, sites: Site[], maximum: number): MutableLayoutSpec {
  let sources = 0;
  let detectors = 0;
  const optodes = sites.map(([x, y, source]): MutableLayoutSpec['optodes'][number] => {
    const label = source ? 'S' + ++sources : 'D' + ++detectors;
    return { key: label, label, type: source ? 'source' : 'detector', uvMm: [x, y] };
  });
  const pairKeys: MutableLayoutSpec['pairKeys'] = [];
  for (const a of optodes) {
    if (a.type !== 'source') continue;
    for (const b of optodes) {
      if (b.type === 'detector' && Math.hypot(a.uvMm[0] - b.uvMm[0], a.uvMm[1] - b.uvMm[1]) <= maximum + 1e-8) {
        pairKeys.push([a.key, b.key]);
      }
    }
  }
  return { name, description, pitchMm, optodes, pairKeys };
}

function lightNirs(split: boolean): MutableLayoutSpec {
  const sites: Site[] = [];
  for (const center of split ? [-75, 75] : [0]) {
    const cols = split ? 4 : 8;
    for (let x = 0; x < cols; x++) {
      for (let y = 0; y < 2; y++) sites.push([center + (x - (cols - 1) / 2) * 30, 15 - y * 30, (x + y) % 2 === 0]);
    }
  }
  return distanceSpec('Shimadzu LIGHTNIRS ' + (split ? '2×4 + 2×4' : '2×8'),
    'Nominal 30 mm holder example.', 30, sites, 30);
}

// Local UV offsets fitted against HeadModel.projectScalpOffset on MNI152NLin6Asym.
// Rows run anterior to posterior, from the participant's left to right.
export const CAP_CZ_RAS_MM = [-0.2107, -11.5944, 100.5705] as const;
export const TEMPLATE_CAP_ANCHORS = {
  Cz: CAP_CZ_RAS_MM,
  C3: [-67.2831, -13.5156, 64.577],
  C4: [68.4881, -13.426, 65.8407],
  Fpz: [-0.0593, 87.189, -4.5553],
  Oz: [-0.06, -116.3935, 9.2773],
} as const;

function anchoredGrid(templateAnchor: 'Fpz' | 'C3' | 'C4' | 'Oz', region: string): MutableLayoutSpec {
  const frontal = templateAnchor === 'Fpz';
  const grid = gridSpec(3, frontal ? 5 : 3);
  if (frontal) for (const node of grid.optodes) node.uvMm[1] += 30;
  return {
    ...grid, templateAnchor,
    name: '10-20 · ' + region + ' ' + templateAnchor,
    description: frontal ? '30 mm frontal grid with bottom middle source at Fpz.'
      : '30 mm local grid with central source at ' + templateAnchor + '.',
  };
}

const centralSites: [number, number][][] = [
  [[-39.50, 37.77], [-0.17, 39.50], [40.50, 37.95]], // FC1 FCz FC2
  [[-38.98, -0.78], [0, 0], [39.98, -0.73]], // C1 Cz C2
  [[-38.17, -38.78], [-0.03, -39.48], [39.06, -39.16]], // CP1 CPz CP2
];

function centralCap(dense: boolean) {
  const sites: Site[] = [];
  const steps = dense ? 2 : 1;
  for (let row = 0; row <= 2 * steps; row++) {
    for (let col = 0; col <= 2 * steps; col++) {
      const x = col / steps, y = row / steps;
      const mean = (axis: 0 | 1) => {
        const at = (r: number) => (centralSites[r]![Math.floor(x)]![axis] + centralSites[r]![Math.ceil(x)]![axis]) / 2;
        return (at(Math.floor(y)) + at(Math.ceil(y))) / 2;
      };
      sites.push([mean(0), mean(1), (row + col) % 2 === 0]);
    }
  }
  return distanceSpec((dense ? '10-5' : '10-10') + ' · Cz local',
    dense ? 'Cz neighborhood with interpolated half steps.' : 'FC1 through CP2 fitted to the template scalp around Cz.',
    40 / steps, sites, dense ? 22 : 43);
}

function ninjaHex() {
  const sites: Site[] = [];
  for (let r = -2; r <= 2; r++) {
    for (let q = -2; q <= 2; q++) {
      if (Math.abs(q + r) <= 2) sites.push([18 * (q + r / 2), -9 * Math.sqrt(3) * r, q % 2 === 0 && r % 2 === 0]);
    }
  }
  return distanceSpec('ninjaNIRS · HD hex', 'Local example on an 18 mm triangular lattice with two distance bands.', 18, sites, 32);
}

function ring(count: number, pitch: number, centerSource: boolean): Site[] {
  const radius = pitch / (2 * Math.sin(Math.PI / count));
  const sites: Site[] = [[0, 0, centerSource]];
  for (let i = 0; i < count; i++) {
    const angle = i * 2 * Math.PI / count;
    sites.push([radius * Math.cos(angle), radius * Math.sin(angle), i % 2 === 0]);
  }
  return sites;
}

function diamond() {
  const sites: Site[] = [];
  for (let y = -3; y <= 3; y++) {
    for (let x = -3; x <= 3; x++) {
      if (Math.abs(x) + Math.abs(y) <= 3) sites.push([12 * x, 12 * y, (x + y) % 2 === 0]);
    }
  }
  return distanceSpec('HD diamond · 12 mm', 'Diamond with 12 mm short and 26.8 mm diagonal channels.', 12, sites, 27);
}

const SPECS: Record<BuiltinPatchPresetId, MutableLayoutSpec> = {
  '1s4d-cross-30mm': crossSpec(),
  'grid-2x2-30mm': gridSpec(2, 2),
  'grid-3x3-30mm': gridSpec(3, 3),
  'grid-3x5-30mm': gridSpec(3, 5),
  'grid-4x4-30mm': gridSpec(4, 4),
  'shimadzu-lightnirs-2x8': lightNirs(false),
  'shimadzu-lightnirs-bilateral': lightNirs(true),
  'nirx-pfc-8s7d': distanceSpec('NIRx · PFC 8S7D', 'Nominal prefrontal example in Fp, AF and F rows.', 25, [
    [-32, 25, false], [0, 25, true], [32, 25, false],
    [-55, 0, true], [-30, 0, true], [0, 0, false], [30, 0, true], [55, 0, true],
    [-75, -25, false], [-51, -25, true], [-28, -25, false], [0, -25, true],
    [28, -25, false], [51, -25, true], [75, -25, false],
  ], 35),
  'ninja-hd-18mm': ninjaHex(),
  'cap-10-20-c3': anchoredGrid('C3', 'Motor'),
  'cap-10-20-c4': anchoredGrid('C4', 'Motor'),
  'cap-10-20-fpz': anchoredGrid('Fpz', 'Frontal'),
  'cap-10-20-oz': anchoredGrid('Oz', 'Occipital'),
  'cap-10-20-central': { templateAnchor: 'Cz', ...distanceSpec('10-20 · Cz cross', 'Fz, C3, Cz, C4 and Pz with four intermediate sources.', 40, [
    [-0.58, 79.50, false], [-0.17, 39.50, true],
    [-78.44, -2.75, false], [-38.98, -0.78, true], [0, 0, false], [39.98, -0.73, true], [79.44, -2.67, false],
    [-0.03, -39.48, true], [-0.28, -78.95, false],
  ], 43) },
  'cap-10-10-central': { ...centralCap(false), templateAnchor: 'Cz' },
  'cap-10-5-central': { ...centralCap(true), templateAnchor: 'Cz' },
  'lumo-single': distanceSpec('LUMO · single tile', 'One hexagonal tile, nine 10 mm and three 20 mm channels.', 10, ring(6, 10, false), 20),
  'hd-diamond-12mm': diamond(),
  'hd-ring-16mm': distanceSpec('HD ring · 16 mm', 'Alternating perimeter with a central detector.', 16, ring(12, 16, false), 31),
};

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach((child) => deepFreeze(child));
  }
  return value;
}

export const BUILTIN_PATCH_PRESETS: readonly BuiltinPatchPreset[] = deepFreeze(
  BUILTIN_PATCH_PRESET_IDS.map((id): BuiltinPatchPreset => {
    const grid = /^grid-(\d+)x(\d+)-30mm$/.exec(id);
    const site = SPECS[id].templateAnchor;
    const standard = site === 'Fpz' || site === 'C3' || site === 'C4' || site === 'Oz';
    const rows = grid ? Number(grid[1]) : standard ? 3 : id === 'shimadzu-lightnirs-2x8' ? 2 : null;
    const columns = grid ? Number(grid[2]) : standard ? (site === 'Fpz' ? 5 : 3) : id === 'shimadzu-lightnirs-2x8' ? 8 : null;
    return {
      id,
      version: 1,
      title: SPECS[id].name,
      description: SPECS[id].description ?? (id === '1s4d-cross-30mm'
        ? 'One central source with four orthogonal detectors at 30 mm.'
        : `${rows} rows by ${columns} columns, top-left source checkerboard with orthogonal nearest-neighbor channels.`),
      rows,
      columns,
      pitchMm: SPECS[id].pitchMm ?? 30,
      layout: materializeLayout(id, SPECS[id], `cortexlume:builtin-patch:v1:${id}`, BUILTIN_PATCH_CATALOG_TIMESTAMP),
    };
  }),
);

export const BUILTIN_PATCH_LAYOUTS: readonly LayoutDefinition[] = deepFreeze(
  BUILTIN_PATCH_PRESETS.map((preset) => preset.layout),
);

const PRESETS_BY_ID = new Map(BUILTIN_PATCH_PRESETS.map((preset) => [preset.id, preset] as const));

export function isBuiltinPatchPresetId(value: unknown): value is BuiltinPatchPresetId {
  return typeof value === 'string' && PRESETS_BY_ID.has(value as BuiltinPatchPresetId);
}

export function getBuiltinPatchPreset(id: BuiltinPatchPresetId): BuiltinPatchPreset {
  return PRESETS_BY_ID.get(id)!;
}

export function instantiateBuiltinPatchLayout(
  id: BuiltinPatchPresetId,
  namespace: string,
  timestamp: string,
  options: { name?: string } = {},
): LayoutDefinition {
  const name = options.name?.trim() || SPECS[id].name;
  return materializeLayout(id, SPECS[id], namespace, timestamp, name);
}
