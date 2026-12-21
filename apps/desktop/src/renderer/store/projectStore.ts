import { create } from 'zustand';
import type {
  BidsSettings,
  AnatomicalCoverageAnalysis,
  AnatomicalCoverageSettings,
  CortexLumeProject,
  DeviceProfile,
  DigitizerSession,
  DigitizerOptodeMapping,
  FunctionalTargetMap,
  LayoutDefinition,
  LayoutInstance,
  OptodeType,
  ProjectOperationProgress,
  ProjectionResult,
  Vec2,
  Vec3,
} from '@cortexlume/contracts';
import {
  BUILTIN_PATCH_PRESETS,
  DEFAULT_ADAPTIVE_KERNEL_SUPPORT_RADIUS_MM,
  instantiateBuiltinPatchLayout,
  type BuiltinPatchPresetId,
} from '@cortexlume/core';
import type { BidsField } from '../lib/bidsValidation';

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();

export type PatchLibraryEntry =
  | {
    source: 'builtin-rule';
    presetId: BuiltinPatchPresetId;
    group: null;
    version: number;
    layout: LayoutDefinition;
  }
  | {
    source: 'project';
    presetId: null;
    group: null;
    version: number;
    layout: LayoutDefinition;
  };

const builtinRuleEntries: PatchLibraryEntry[] = BUILTIN_PATCH_PRESETS.map((preset) => ({
  source: 'builtin-rule',
  presetId: preset.id,
  group: null,
  version: preset.version,
  layout: preset.layout,
}));

const projectEntry = (layout: LayoutDefinition): PatchLibraryEntry => ({
  source: 'project', presetId: null, group: null, version: layout.version, layout,
});

function withBuiltinPatchOverlay(projectLibrary: LayoutDefinition[]): PatchLibraryEntry[] {
  // Built-ins and project layouts intentionally occupy separate identities. A
  // legacy project is allowed to contain the same layout UUID as a built-in.
  return [...builtinRuleEntries, ...projectLibrary.map(projectEntry)];
}

export function patchLibraryEntryKey(entry: PatchLibraryEntry): string {
  if (entry.source === 'project') return `project:${entry.layout.id}`;
  return `${entry.source}:${entry.group ?? 'ungrouped'}:${entry.presetId}:v${entry.version}`;
}

export function resolveLibraryEntry(entries: PatchLibraryEntry[], keyOrProjectLayoutId: string): PatchLibraryEntry | undefined {
  return entries.find((entry) => patchLibraryEntryKey(entry) === keyOrProjectLayoutId)
    ?? entries.find((entry) => entry.source === 'project' && entry.layout.id === keyOrProjectLayoutId);
}

function cloneLayoutGraph(source: LayoutDefinition, name: string): LayoutDefinition {
  const timestamp = now();
  const optodeIdBySourceId = new Map<string, string>();
  const optodes = source.optodes.map((optode) => {
    const optodeId = id();
    optodeIdBySourceId.set(optode.id, optodeId);
    return { ...structuredClone(optode), id: optodeId };
  });
  return {
    ...structuredClone(source),
    id: id(),
    name,
    createdAt: timestamp,
    updatedAt: timestamp,
    optodes,
    pairs: source.pairs.map((pair) => ({
      ...structuredClone(pair),
      id: id(),
      sourceId: optodeIdBySourceId.get(pair.sourceId)!,
      detectorId: optodeIdBySourceId.get(pair.detectorId)!,
    })),
  };
}

function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

// Closed Gabriel graph: a third optode inside or on the diameter circle
// blocks a link. Test all optodes, including those of the same type.
function adjacent(a: Vec2, b: Vec2, optodes: LayoutDefinition['optodes']) {
  return !optodes.some(({ uvMm: p }) => p !== a && p !== b &&
    (p[0] - a[0]) * (p[0] - b[0]) + (p[1] - a[1]) * (p[1] - b[1]) <= 1e-8);
}

function createStarterLayout(): LayoutDefinition {
  const timestamp = now();
  const optodes: LayoutDefinition['optodes'] = [];
  const cells = new Map<string, LayoutDefinition['optodes'][number]>();
  let sourceCount = 0;
  let detectorCount = 0;
  // Optode identifiers scan down each column before advancing left-to-right.
  for (let column = 0; column < 5; column += 1) {
    for (let row = 0; row < 3; row += 1) {
      const type: OptodeType = (row + column) % 2 === 0 ? 'source' : 'detector';
      const count = type === 'source' ? ++sourceCount : ++detectorCount;
      const optode = {
        id: id(),
        label: `${type === 'source' ? 'S' : 'D'}${count}`,
        type,
        uvMm: [(column - 2) * 30, (1 - row) * 30],
      } satisfies LayoutDefinition['optodes'][number];
      optodes.push(optode);
      cells.set(`${column}:${row}`, optode);
    }
  }
  const pairs: LayoutDefinition['pairs'] = [];
  const addPair = (a: LayoutDefinition['optodes'][number], b: LayoutDefinition['optodes'][number]) => {
    const source = a.type === 'source' ? a : b;
    const detector = a.type === 'detector' ? a : b;
    pairs.push({
      id: id(), sourceId: source.id, detectorId: detector.id,
      channelNumber: pairs.length + 1, nominalDistanceMm: distance(a.uvMm, b.uvMm), shortChannel: false,
    });
  };
  // Channels scan left-to-right, then top-to-bottom: horizontal row,
  // vertical row boundary, then the next horizontal row.
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      addPair(cells.get(`${column}:${row}`)!, cells.get(`${column + 1}:${row}`)!);
    }
    if (row < 2) {
      for (let column = 0; column < 5; column += 1) {
        addPair(cells.get(`${column}:${row}`)!, cells.get(`${column}:${row + 1}`)!);
      }
    }
  }
  return {
    id: id(),
    version: 1,
    name: 'default',
    createdAt: timestamp,
    updatedAt: timestamp,
    gridSpacingMm: 30,
    optodes,
    pairs,
  };
}

function createProject(): CortexLumeProject {
  const layout = createStarterLayout();
  const timestamp = now();
  return {
    format: 'cortexlume-project',
    formatVersion: 3,
    id: id(),
    name: 'Untitled layout study',
    createdAt: timestamp,
    updatedAt: timestamp,
    template: {
      id: 'MNI152NLin6Asym',
      assetVersion: 'templateflow-c906e8d_cedalion-icbm152-26.5.1',
      coordinateConvention: 'RAS+',
      units: 'mm',
      verified: true,
      manifestSha256: '4e522c5a68e316f449dad1cd47c35f3c051951b0987d7f43eadc615b2cd7f46e',
      scalpMeshSha256: '28836d0d13d22ccbd16e039e28f49b2357c15fb398a2a9e630ef484d7a95f01d',
      cortexMeshSha256: 'e4c9033a515fd7693eb07fb80708509352b7f8044f860e690acf52cbc98119f1',
      atlasSha256: '8591df9e9b37df27748d5ae3c8ca0478201834bac8014950115ba46697c4f6d0',
    },
    layouts: [layout],
    instances: [],
    deviceProfile: {
      manufacturer: 'Shimadzu',
      model: 'LABNIRS',
      wavelengthsNm: [780, 805, 830],
      measurementType: 'NIRSCWAMPLITUDE',
      units: 'V',
      sourceType: 'LASER',
      detectorType: 'PMT',
      samplingFrequencyHz: null,
    },
    bidsSettings: {
      subjectLabel: '01',
      sessionLabel: '',
      taskLabel: 'layout',
      acquisitionLabel: '',
      runIndex: null,
    },
    projectionSettings: {
      mode: 'scalp',
      defaultDepthMm: 25,
      atlasProbabilityThreshold: 0,
      optodeRadiusMm: 3.6,
    },
    verifiedResults: [],
    digitizerSessions: [],
    functionalTarget: null,
    surfaceOverlay: 'none',
    coverageRegion: null,
    planning: null,
  };
}

type EditorTool = 'select' | 'add-source' | 'add-detector';
type InstanceEditMode = 'group' | 'individual';

export interface AnatomyVisibility {
  scalp: boolean;
  grayMatter: boolean;
  whiteMatter: boolean;
  fivePoint: boolean;
  tenTen: boolean;
  pointLabels: boolean;
  channelLabels: boolean;
}

export interface AnatomyAppearance {
  grayMatter: { color: string; opacity: number };
  whiteMatter: { color: string; opacity: number };
}

export type AnatomicalCoverageMode = 'mosaic' | 'region';
export type AnatomicalCoverageStatus = 'idle' | 'loading' | 'ready' | 'error';

interface ProjectStore {
  project: CortexLumeProject;
  projectPath: string | null;
  persistedProjectSnapshot: string;
  activeLayoutId: string;
  library: PatchLibraryEntry[];
  editorTool: EditorTool;
  selectedOptodeId: string | null;
  selectedInstanceId: string | null;
  selectedHeadOptodeId: string | null;
  selectedHeadPairId: string | null;
  instanceEditMode: InstanceEditMode;
  anatomyVisibility: AnatomyVisibility;
  anatomyAppearance: AnatomyAppearance;
  projectRevision: number;
  pastLayouts: LayoutDefinition[];
  futureLayouts: LayoutDefinition[];
  toast: string | null;
  projectOperation: ProjectOperationProgress | null;
  bidsSettingsExpanded: boolean;
  bidsValidationFields: BidsField[];
  activeDigitizerSessionId: string | null;
  digitizerPreview: { session: DigitizerSession; mappings: DigitizerOptodeMapping[] } | null;
  functionalTarget: FunctionalTargetMap | null;
  anatomicalCoverage: AnatomicalCoverageAnalysis | null;
  anatomicalCoverageEnabled: boolean;
  anatomicalCoverageMode: AnatomicalCoverageMode;
  selectedCoverageRegionIndex: number | null;
  anatomicalCoverageSettings: AnatomicalCoverageSettings;
  anatomicalCoverageStatus: AnatomicalCoverageStatus;
  anatomicalCoverageError: string | null;
  setToast(message: string | null): void;
  setProjectOperation(operation: ProjectOperationProgress | null | ((current: ProjectOperationProgress | null) => ProjectOperationProgress | null)): void;
  setBidsSettingsExpanded(expanded: boolean, validationFields?: BidsField[]): void;
  addDigitizerSession(session: DigitizerSession): void;
  confirmDigitizerMapping(session: DigitizerSession, mappings: DigitizerOptodeMapping[]): void;
  confirmFivePointCalibration(session: DigitizerSession, targetInstanceIds: string[]): void;
  setDigitizerPreview(preview: { session: DigitizerSession; mappings: DigitizerOptodeMapping[] } | null): void;
  setFunctionalTarget(target: FunctionalTargetMap | null): void;
  setFunctionalTargetVisible(visible: boolean): void;
  setAnatomicalCoverageEnabled(enabled: boolean): void;
  setAnatomicalCoverageResult(result: AnatomicalCoverageAnalysis | null): void;
  setAnatomicalCoverageMode(mode: AnatomicalCoverageMode): void;
  setSelectedCoverageRegion(regionIndex: number | null): void;
  setAnatomicalCoverageStatus(status: AnatomicalCoverageStatus, error?: string | null): void;
  removeDigitizerSession(sessionId: string): void;
  toggleDigitizerSession(sessionId: string): void;
  setActiveDigitizerSession(sessionId: string | null): void;
  newProject(): void;
  loadProject(project: CortexLumeProject): void;
  setProjectPath(path: string | null): void;
  markProjectSaved(project: CortexLumeProject, path: string): void;
  isProjectDirty(): boolean;
  setProjectName(name: string): void;
  setDeviceProfile(profile: Partial<DeviceProfile>): void;
  setBidsSettings(settings: Partial<BidsSettings>): void;
  renameActiveLayout(name: string): void;
  setEditorTool(tool: EditorTool): void;
  selectOptode(optodeId: string | null): void;
  addOptode(type: OptodeType, uvMm: Vec2): void;
  moveOptode(optodeId: string, uvMm: Vec2): void;
  deleteSelectedOptode(): void;
  generateGrid(columns: number, rows: number, pitchMm: number): void;
  reverseOptodeTypes(): void;
  generatePairs(...range: [] | [minMm: number, maxMm: number]): void;
  updatePairChannelNumber(pairId: string, channelNumber: number): void;
  undoLayout(): void;
  redoLayout(): void;
  saveLayoutToLibrary(): void;
  removeLibraryEntry(entryKey: string): void;
  copyLayoutToEditor(entryKey: string): string | null;
  placeLayout(source: string | LayoutDefinition, anchorRasMm?: Vec3, rotationRad?: number): string | null;
  selectInstance(instanceId: string | null, optodeId?: string | null): void;
  selectChannel(instanceId: string, pairId: string): void;
  setInstanceEditMode(mode: InstanceEditMode): void;
  updateInstanceAnchor(instanceId: string, anchorRasMm: Vec3): void;
  rotateInstance(instanceId: string, deltaRad: number): void;
  rotateMapping(instanceId: string, deltaRad: number): void;
  toggleInstanceVisibility(instanceId: string): void;
  removeInstance(instanceId: string): void;
  updateInstanceOverride(instanceId: string, optodeId: string, uvMm: Vec2): void;
  resetInstanceOverride(instanceId: string, optodeId: string): void;
  commitPlacement(instance: LayoutInstance, projections: ProjectionResult[]): void;
  setProjectionMode(mode: 'scalp' | 'cortex'): void;
  setOptodeRadius(radiusMm: number): void;
  setDefaultDepth(depth: number | null): void;
  setPairDepthOverride(instanceId: string, pairId: string, depth: number | null): void;
  setAnatomyLayer(layer: keyof AnatomyVisibility, visible: boolean): void;
  setAnatomyAppearance(layer: keyof AnatomyAppearance, appearance: Partial<AnatomyAppearance[keyof AnatomyAppearance]>): void;
}

function updatePairDistances(layout: LayoutDefinition): LayoutDefinition {
  const byId = new Map(layout.optodes.map((optode) => [optode.id, optode]));
  return {
    ...layout,
    updatedAt: now(),
    pairs: layout.pairs.flatMap((pair) => {
      const source = byId.get(pair.sourceId);
      const detector = byId.get(pair.detectorId);
      if (!source || !detector) return [];
      return [{ ...pair, nominalDistanceMm: distance(source.uvMm, detector.uvMm) }];
    }),
  };
}

/**
 * Invalidate scientific data that was computed from one or more instances.
 *
 * Placement edits must not leave a fit QC summary or verified projection
 * result attached to geometry that has since changed.  Keeping this policy in
 * one helper also makes small edits (such as removing a local optode offset)
 * behave exactly like the larger placement transforms.
 */
function invalidateInstanceDerivedData(
  project: CortexLumeProject,
  instanceIds: Iterable<string>,
): CortexLumeProject {
  const affected = new Set(instanceIds);
  return {
    ...project,
    instances: project.instances.map((instance) => affected.has(instance.id)
      ? { ...instance, fitQc: undefined }
      : instance),
    verifiedResults: project.verifiedResults.filter((result) => (
      result.instanceId == null || !affected.has(result.instanceId)
    )),
  };
}

export const createProjectStore = () => create<ProjectStore>((set, get) => {
  const initialProject = createProject();
  const snapshot = (project: CortexLumeProject) => JSON.stringify(project);

  const mutateActiveLayout = (mutator: (layout: LayoutDefinition) => LayoutDefinition) => {
    set((state) => {
      const current = state.project.layouts.find((layout) => layout.id === state.activeLayoutId);
      if (!current) return state;
      const nextLayout = updatePairDistances(mutator(current));
      return {
        project: {
          ...state.project,
          updatedAt: now(),
          layouts: state.project.layouts.map((layout) => layout.id === current.id ? nextLayout : layout),
          verifiedResults: [],
        },
        pastLayouts: [...state.pastLayouts.slice(-49), current],
        futureLayouts: [],
        projectRevision: state.projectRevision + 1,
      };
    });
  };

  return {
    project: initialProject,
    projectPath: null,
    persistedProjectSnapshot: snapshot(initialProject),
    activeLayoutId: initialProject.layouts[0]!.id,
    library: withBuiltinPatchOverlay([structuredClone(initialProject.layouts[0]!)]),
    editorTool: 'select',
    selectedOptodeId: null,
    selectedInstanceId: null,
    selectedHeadOptodeId: null,
    selectedHeadPairId: null,
    instanceEditMode: 'group',
    anatomyVisibility: {
      scalp: true,
      grayMatter: true,
      whiteMatter: false,
      fivePoint: true,
      tenTen: true,
      pointLabels: false,
      channelLabels: true,
    },
    anatomyAppearance: {
      grayMatter: { color: '#e3e3e3', opacity: 1 },
      whiteMatter: { color: '#fffbf0', opacity: 1 },
    },
    projectRevision: 0,
    pastLayouts: [],
    futureLayouts: [],
    toast: null,
    projectOperation: null,
    bidsSettingsExpanded: false,
    bidsValidationFields: [],
    activeDigitizerSessionId: null,
    digitizerPreview: null,
    functionalTarget: null,
    anatomicalCoverage: null,
    anatomicalCoverageEnabled: false,
    anatomicalCoverageMode: 'mosaic',
    selectedCoverageRegionIndex: null,
    anatomicalCoverageSettings: {
      kernelSigmaMm: 12,
      supportRadiusMm: DEFAULT_ADAPTIVE_KERNEL_SUPPORT_RADIUS_MM,
      minimumAtlasMembership: 0.05,
    },
    anatomicalCoverageStatus: 'idle',
    anatomicalCoverageError: null,

    setToast: (toast) => set({ toast }),
    setProjectOperation: (update) => set((state) => ({
      projectOperation: typeof update === 'function' ? update(state.projectOperation) : update,
    })),
    setBidsSettingsExpanded: (bidsSettingsExpanded, bidsValidationFields = []) => set({
      bidsSettingsExpanded,
      bidsValidationFields,
    }),
    addDigitizerSession: (session) => set((state) => ({
      project: { ...state.project, updatedAt: now(), digitizerSessions: [...state.project.digitizerSessions, session] },
      activeDigitizerSessionId: session.id,
    })),
    setDigitizerPreview: (digitizerPreview) => set({ digitizerPreview }),
    setFunctionalTarget: (functionalTarget) => set((state) => {
      const activateTarget = functionalTarget !== null;
      return {
        project: {
          ...state.project,
          updatedAt: now(),
          functionalTarget,
          surfaceOverlay: activateTarget
            ? 'functional-target'
            : state.project.surfaceOverlay === 'functional-target' ? 'none' : state.project.surfaceOverlay,
        },
        functionalTarget,
        anatomicalCoverageEnabled: activateTarget ? false : state.anatomicalCoverageEnabled,
        anatomicalCoverageStatus: activateTarget ? 'idle' as const : state.anatomicalCoverageStatus,
        anatomicalCoverageError: activateTarget ? null : state.anatomicalCoverageError,
      };
    }),
    setFunctionalTargetVisible: (visible) => set((state) => {
      if (visible && !state.functionalTarget) return state;
      return {
        project: {
          ...state.project,
          updatedAt: now(),
          surfaceOverlay: visible ? 'functional-target' : state.project.surfaceOverlay === 'functional-target' ? 'none' : state.project.surfaceOverlay,
        },
        anatomicalCoverageEnabled: false,
        anatomicalCoverageStatus: 'idle' as const,
        anatomicalCoverageError: null,
      };
    }),
    setAnatomicalCoverageEnabled: (anatomicalCoverageEnabled) => set((state) => ({
      project: {
        ...state.project,
        updatedAt: now(),
        surfaceOverlay: anatomicalCoverageEnabled
          ? state.anatomicalCoverageMode === 'region' ? 'coverage-region' : 'coverage-mosaic'
          : state.project.surfaceOverlay.startsWith('coverage-') ? 'none' : state.project.surfaceOverlay,
      },
      anatomicalCoverageEnabled,
      anatomicalCoverageStatus: anatomicalCoverageEnabled ? 'loading' : 'idle',
      anatomicalCoverageError: null,
    })),
    setAnatomicalCoverageResult: (anatomicalCoverage) => set((state) => ({
      anatomicalCoverage,
      anatomicalCoverageStatus: anatomicalCoverage ? 'ready' : 'idle',
      anatomicalCoverageError: null,
      selectedCoverageRegionIndex: state.selectedCoverageRegionIndex != null
        && anatomicalCoverage?.regions.some((region) => region.regionIndex === state.selectedCoverageRegionIndex)
        ? state.selectedCoverageRegionIndex
        : anatomicalCoverage?.regions.find((region) => (
          region.atlasId === state.project.coverageRegion?.atlasId
          && region.labelEn === state.project.coverageRegion?.labelEn
        ))?.regionIndex ?? null,
    })),
    setAnatomicalCoverageMode: (anatomicalCoverageMode) => set((state) => ({
      anatomicalCoverageMode,
      project: state.anatomicalCoverageEnabled ? {
        ...state.project,
        updatedAt: now(),
        surfaceOverlay: anatomicalCoverageMode === 'region' ? 'coverage-region' : 'coverage-mosaic',
      } : state.project,
    })),
    setSelectedCoverageRegion: (selectedCoverageRegionIndex) => set((state) => {
      const region = state.anatomicalCoverage?.regions.find((item) => item.regionIndex === selectedCoverageRegionIndex);
      return {
        selectedCoverageRegionIndex,
        anatomicalCoverageMode: selectedCoverageRegionIndex == null ? 'mosaic' : 'region',
        project: {
          ...state.project,
          updatedAt: now(),
          coverageRegion: region ? { atlasId: region.atlasId, labelEn: region.labelEn } : null,
          ...(state.anatomicalCoverageEnabled ? {
            surfaceOverlay: selectedCoverageRegionIndex == null ? 'coverage-mosaic' as const : 'coverage-region' as const,
          } : {}),
        },
      };
    }),
    setAnatomicalCoverageStatus: (anatomicalCoverageStatus, anatomicalCoverageError = null) => set({
      anatomicalCoverageStatus,
      anatomicalCoverageError,
    }),
    confirmDigitizerMapping: (session, mappings) => set((state) => {
      const pointPositions = new Map(session.calibratedPoints.map((point) => [point.pointId, point.rasMm]));
      const affected = new Set(mappings.map((mapping) => mapping.instanceId));
      const clones = state.project.instances.flatMap((original) => {
        if (!affected.has(original.id)) return [];
        const sourceLayout = state.project.layouts.find((layout) => layout.id === original.definitionId);
        if (!sourceLayout) return [];
        const instanceId = id();
        const layoutId = id();
        const clonedLayout: LayoutDefinition = {
          ...structuredClone(sourceLayout), id: layoutId,
          name: `${sourceLayout.name}D`, updatedAt: now(),
        };
        const remapped = mappings.filter((mapping) => mapping.instanceId === original.id).map((mapping) => ({ ...mapping, instanceId }));
        const instance: LayoutInstance = {
          ...structuredClone(original), id: instanceId, definitionId: layoutId, visible: true,
          digitizerPositions: remapped.map((mapping) => ({ optodeId: mapping.optodeId, digitizerPointId: mapping.pointId, scalpRasMm: pointPositions.get(mapping.pointId)! })),
          derivedFromInstanceId: original.id, digitizerSessionId: session.id, fitQc: undefined,
        };
        return [{ original, layout: clonedLayout, instance, mappings: remapped }];
      });
      const confirmedMappings = clones.flatMap((clone) => clone.mappings);
      return {
        project: {
          ...state.project,
          updatedAt: now(),
          digitizerSessions: [...state.project.digitizerSessions, { ...session, optodeMappings: confirmedMappings }],
          layouts: [...state.project.layouts, ...clones.map((clone) => clone.layout)],
          instances: [
            ...state.project.instances.map((instance) => affected.has(instance.id) ? { ...instance, visible: false } : instance),
            ...clones.map((clone) => clone.instance),
          ],
          verifiedResults: state.project.verifiedResults.filter((result) => !result.instanceId || !affected.has(result.instanceId)),
        },
        library: [...state.library, ...clones.map((clone) => projectEntry(structuredClone(clone.layout)))],
        selectedInstanceId: clones[0]?.instance.id ?? state.selectedInstanceId,
        activeDigitizerSessionId: session.id,
        digitizerPreview: null,
        anatomicalCoverage: null,
        anatomicalCoverageEnabled: false,
        anatomicalCoverageMode: 'mosaic',
        selectedCoverageRegionIndex: null,
        anatomicalCoverageStatus: 'idle',
        anatomicalCoverageError: null,
        projectRevision: state.projectRevision + 1,
      };
    }),
    confirmFivePointCalibration: (session, targetInstanceIds) => set((state) => {
      const affected = new Set(targetInstanceIds);
      const clones = state.project.instances.flatMap((original) => {
        if (!affected.has(original.id)) return [];
        const sourceLayout = state.project.layouts.find((layout) => layout.id === original.definitionId);
        if (!sourceLayout) return [];
        const layout: LayoutDefinition = {
          ...structuredClone(sourceLayout), id: id(),
          name: `${sourceLayout.name.replace(/\s+P\d+$/i, '')} five-point`, updatedAt: now(),
        };
        const instance: LayoutInstance = {
          ...structuredClone(original), id: id(), definitionId: layout.id, visible: true,
          digitizerPositions: [], derivedFromInstanceId: original.id, digitizerSessionId: session.id, fitQc: undefined,
        };
        return [{ layout, instance }];
      });
      return {
        project: {
          ...state.project, updatedAt: now(), digitizerSessions: [...state.project.digitizerSessions, session],
          layouts: [...state.project.layouts, ...clones.map((clone) => clone.layout)],
          instances: [...state.project.instances.map((instance) => affected.has(instance.id) ? { ...instance, visible: false } : instance), ...clones.map((clone) => clone.instance)],
        },
        library: [...state.library, ...clones.map((clone) => projectEntry(structuredClone(clone.layout)))],
        selectedInstanceId: clones[0]?.instance.id ?? state.selectedInstanceId,
        activeDigitizerSessionId: session.id,
        projectRevision: state.projectRevision + 1,
      };
    }),
    removeDigitizerSession: (sessionId) => set((state) => {
      const removed = state.project.digitizerSessions.find((session) => session.id === sessionId);
      const pointIds = new Set(removed?.calibratedPoints.map((point) => point.pointId) ?? []);
      const derived = state.project.instances.filter((instance) => instance.digitizerSessionId === sessionId);
      const derivedIds = new Set(derived.map((instance) => instance.id));
      const derivedLayoutIds = new Set(derived.map((instance) => instance.definitionId));
      const originalIds = new Set(derived.flatMap((instance) => instance.derivedFromInstanceId ? [instance.derivedFromInstanceId] : []));
      return {
      project: {
        ...state.project,
        updatedAt: now(),
        digitizerSessions: state.project.digitizerSessions.filter((session) => session.id !== sessionId),
        layouts: state.project.layouts.filter((layout) => !derivedLayoutIds.has(layout.id)),
        instances: state.project.instances.filter((instance) => !derivedIds.has(instance.id)).map((instance) => originalIds.has(instance.id) ? { ...instance, visible: true } : { ...instance, digitizerPositions: (instance.digitizerPositions ?? []).filter((position) => !pointIds.has(position.digitizerPointId)) }),
        verifiedResults: state.project.verifiedResults.filter((result) => !result.instanceId || !derivedIds.has(result.instanceId)),
      },
      library: state.library.filter((entry) => entry.source !== 'project'
        || !derivedLayoutIds.has(entry.layout.id)),
      activeDigitizerSessionId: state.activeDigitizerSessionId === sessionId
        ? state.project.digitizerSessions.find((session) => session.id !== sessionId)?.id ?? null
        : state.activeDigitizerSessionId,
      selectedInstanceId: derivedIds.has(state.selectedInstanceId ?? '') ? [...originalIds][0] ?? null : state.selectedInstanceId,
      projectRevision: state.projectRevision + (derived.length ? 1 : 0),
    }; }),
    toggleDigitizerSession: (sessionId) => set((state) => ({
      project: {
        ...state.project,
        updatedAt: now(),
        digitizerSessions: state.project.digitizerSessions.map((session) => session.id === sessionId ? { ...session, visible: !session.visible } : session),
      },
    })),
    setActiveDigitizerSession: (activeDigitizerSessionId) => set({ activeDigitizerSessionId }),
    newProject: () => {
      const project = createProject();
      set({
        project,
        projectPath: null,
        persistedProjectSnapshot: snapshot(project),
        activeLayoutId: project.layouts[0]!.id,
        library: withBuiltinPatchOverlay([structuredClone(project.layouts[0]!)]),
        selectedOptodeId: null,
        selectedInstanceId: null,
        selectedHeadOptodeId: null,
        selectedHeadPairId: null,
        instanceEditMode: 'group',
        projectRevision: 0,
        pastLayouts: [],
        futureLayouts: [],
        bidsSettingsExpanded: false,
        bidsValidationFields: [],
        activeDigitizerSessionId: null,
        digitizerPreview: null,
        functionalTarget: project.functionalTarget,
        anatomicalCoverage: null,
        anatomicalCoverageEnabled: project.surfaceOverlay === 'coverage-mosaic' || project.surfaceOverlay === 'coverage-region',
        anatomicalCoverageMode: project.surfaceOverlay === 'coverage-region' ? 'region' : 'mosaic',
        selectedCoverageRegionIndex: null,
        anatomicalCoverageStatus: project.surfaceOverlay === 'coverage-mosaic' || project.surfaceOverlay === 'coverage-region' ? 'loading' : 'idle',
        anatomicalCoverageError: null,
      });
    },
    loadProject: (project) => set(() => {
      const hydrated: CortexLumeProject = {
        ...structuredClone(project),
        instances: project.instances.map((instance) => ({
          ...structuredClone(instance),
          visible: instance.visible ?? true,
        })),
      };
      const referencedLayoutIds = new Set(hydrated.instances.map((instance) => instance.definitionId));
      const calibratedLayoutIds = new Set(hydrated.instances.flatMap((instance) =>
        instance.digitizerSessionId ? [instance.definitionId] : []));
      const reusableLayouts = hydrated.layouts.filter((layout) =>
        !referencedLayoutIds.has(layout.id) || calibratedLayoutIds.has(layout.id));
      const projectLibrary = (reusableLayouts.length > 0 ? reusableLayouts : hydrated.layouts)
        .map((layout) => structuredClone(layout));
      return {
        project: hydrated,
        persistedProjectSnapshot: snapshot(hydrated),
        activeLayoutId: projectLibrary[0]?.id ?? hydrated.layouts[0]?.id ?? '',
        library: withBuiltinPatchOverlay(projectLibrary),
        selectedOptodeId: null,
        selectedInstanceId: hydrated.instances[0]?.id ?? null,
        selectedHeadOptodeId: null,
        selectedHeadPairId: null,
        instanceEditMode: 'group',
        projectRevision: 0,
        pastLayouts: [],
        futureLayouts: [],
        bidsSettingsExpanded: false,
        bidsValidationFields: [],
        activeDigitizerSessionId: hydrated.digitizerSessions.at(-1)?.id ?? null,
        digitizerPreview: null,
        functionalTarget: hydrated.functionalTarget,
        anatomicalCoverage: null,
        anatomicalCoverageEnabled: hydrated.surfaceOverlay === 'coverage-mosaic' || hydrated.surfaceOverlay === 'coverage-region',
        anatomicalCoverageMode: hydrated.surfaceOverlay === 'coverage-region' ? 'region' : 'mosaic',
        selectedCoverageRegionIndex: null,
        anatomicalCoverageStatus: hydrated.surfaceOverlay === 'coverage-mosaic' || hydrated.surfaceOverlay === 'coverage-region' ? 'loading' : 'idle',
        anatomicalCoverageError: null,
      };
    }),
    setProjectPath: (projectPath) => set({ projectPath }),
    markProjectSaved: (savedProject, projectPath) => set({
      projectPath,
      persistedProjectSnapshot: snapshot(savedProject),
    }),
    isProjectDirty: () => snapshot(get().project) !== get().persistedProjectSnapshot,
    setProjectName: (name) => set((state) => ({
      project: { ...state.project, name, updatedAt: now() },
    })),
    setDeviceProfile: (profile) => set((state) => ({
      project: {
        ...state.project,
        updatedAt: now(),
        deviceProfile: { ...state.project.deviceProfile, ...profile },
      },
    })),
    setBidsSettings: (settings) => set((state) => ({
      project: {
        ...state.project,
        updatedAt: now(),
        bidsSettings: { ...state.project.bidsSettings, ...settings },
      },
    })),
    renameActiveLayout: (name) => {
      const normalized = name.trim();
      if (!normalized) {
        set({ toast: 'Layout name cannot be empty.' });
        return;
      }
      set((state) => {
        const current = state.project.layouts.find((layout) => layout.id === state.activeLayoutId);
        if (!current || current.name === normalized) return state;
        const renamed = { ...current, name: normalized, updatedAt: now() };
        return {
          project: {
            ...state.project,
            updatedAt: now(),
            layouts: state.project.layouts.map((layout) => layout.id === current.id ? renamed : layout),
          },
          library: state.library.map((entry) => entry.source === 'project' && entry.layout.id === current.id
            ? projectEntry(structuredClone(renamed))
            : entry),
          pastLayouts: [...state.pastLayouts.slice(-49), current],
          futureLayouts: [],
          projectRevision: state.projectRevision + 1,
        };
      });
    },
    setEditorTool: (editorTool) => set({ editorTool }),
    selectOptode: (selectedOptodeId) => set({ selectedOptodeId }),

    addOptode: (type, uvMm) => {
      const state = get();
      const layout = state.project.layouts.find((item) => item.id === state.activeLayoutId);
      if (!layout || layout.optodes.length >= 100) {
        set({ toast: 'The layout limit is 100 optodes.' });
        return;
      }
      const count = layout.optodes.filter((optode) => optode.type === type).length + 1;
      const optodeId = id();
      mutateActiveLayout((value) => ({
        ...value,
        optodes: [...value.optodes, {
          id: optodeId, label: `${type === 'source' ? 'S' : 'D'}${count}`, type, uvMm,
        }],
      }));
      set({ selectedOptodeId: optodeId, editorTool: 'select' });
    },
    moveOptode: (optodeId, uvMm) => mutateActiveLayout((layout) => ({
      ...layout,
      optodes: layout.optodes.map((optode) => optode.id === optodeId ? { ...optode, uvMm } : optode),
    })),
    deleteSelectedOptode: () => {
      const selected = get().selectedOptodeId;
      if (!selected) return;
      mutateActiveLayout((layout) => ({
        ...layout,
        optodes: layout.optodes.filter((optode) => optode.id !== selected),
        pairs: layout.pairs.filter((pair) => pair.sourceId !== selected && pair.detectorId !== selected),
      }));
      set({ selectedOptodeId: null });
    },
    generateGrid: (columns, rows, pitchMm) => {
      const safeColumns = Math.max(1, Math.min(12, Math.round(columns)));
      const safeRows = Math.max(1, Math.min(12, Math.round(rows)));
      if (safeColumns * safeRows > 100 || pitchMm < 1 || pitchMm > 100) {
        set({ toast: 'Grid must contain 100 optodes or fewer with a 1–100 mm pitch.' });
        return;
      }
      mutateActiveLayout((layout) => {
        let sourceCount = 0;
        let detectorCount = 0;
        const optodes: LayoutDefinition['optodes'] = [];
        for (let column = 0; column < safeColumns; column += 1) {
          for (let row = 0; row < safeRows; row += 1) {
            const type: OptodeType = (row + column) % 2 === 0 ? 'source' : 'detector';
            const count = type === 'source' ? ++sourceCount : ++detectorCount;
            optodes.push({
              id: id(),
              label: `${type === 'source' ? 'S' : 'D'}${count}`,
              type,
              uvMm: [
                (column - (safeColumns - 1) / 2) * pitchMm,
                ((safeRows - 1) / 2 - row) * pitchMm,
              ] as Vec2,
            });
          }
        }
        return { ...layout, gridSpacingMm: pitchMm, optodes, pairs: [] };
      });
      set({ selectedOptodeId: null, editorTool: 'select' });
    },
    reverseOptodeTypes: () => mutateActiveLayout((layout) => {
      let sourceCount = 0;
      let detectorCount = 0;
      const labels = new Map<string, string>();
      layout.optodes.slice().sort((a, b) => a.uvMm[0] - b.uvMm[0] || b.uvMm[1] - a.uvMm[1]).forEach((optode) => {
        const type: OptodeType = optode.type === 'source' ? 'detector' : 'source';
        const count = type === 'source' ? ++sourceCount : ++detectorCount;
        labels.set(optode.id, `${type === 'source' ? 'S' : 'D'}${count}`);
      });
      return {
        ...layout,
        optodes: layout.optodes.map((optode) => {
          const type: OptodeType = optode.type === 'source' ? 'detector' : 'source';
          return { ...optode, type, label: labels.get(optode.id)! };
        }),
        pairs: layout.pairs.map((pair) => ({
          ...pair,
          sourceId: pair.detectorId,
          detectorId: pair.sourceId,
        })),
      };
    }),
    generatePairs: (...range) => {
      const state = get();
      const layout = state.project.layouts.find((item) => item.id === state.activeLayoutId);
      if (!layout || (range.length && (!range.every(Number.isFinite) || range[0] <= 0 || range[1] < range[0]))) return;
      mutateActiveLayout((value) => {
        const generated: LayoutDefinition['pairs'] = [];
        const sources = value.optodes.filter((optode) => optode.type === 'source');
        const detectors = value.optodes.filter((optode) => optode.type === 'detector');
        for (const source of sources) {
          for (const detector of detectors) {
            const valueMm = distance(source.uvMm, detector.uvMm);
            if (valueMm < 1e-8) continue;
            const match = range.length
              ? valueMm >= range[0] - 1e-8 && valueMm <= range[1] + 1e-8
              : adjacent(source.uvMm, detector.uvMm, value.optodes);
            if (match && generated.length < 256) {
              generated.push({
                id: id(), sourceId: source.id, detectorId: detector.id,
                channelNumber: 0,
                nominalDistanceMm: valueMm, shortChannel: valueMm <= 15 + 1e-8,
              });
            }
          }
        }
        const byId = new Map(value.optodes.map((optode) => [optode.id, optode]));
        generated.sort((a, b) => {
          const aSource = byId.get(a.sourceId)!;
          const aDetector = byId.get(a.detectorId)!;
          const bSource = byId.get(b.sourceId)!;
          const bDetector = byId.get(b.detectorId)!;
          const aMid: Vec2 = [(aSource.uvMm[0] + aDetector.uvMm[0]) / 2, (aSource.uvMm[1] + aDetector.uvMm[1]) / 2];
          const bMid: Vec2 = [(bSource.uvMm[0] + bDetector.uvMm[0]) / 2, (bSource.uvMm[1] + bDetector.uvMm[1]) / 2];
          return bMid[1] - aMid[1] || aMid[0] - bMid[0];
        });
        return { ...value, pairs: generated.map((pair, index) => ({ ...pair, channelNumber: index + 1 })) };
      });
    },
    updatePairChannelNumber: (pairId, channelNumber) => {
      const state = get();
      const layout = state.project.layouts.find((candidate) => candidate.id === state.activeLayoutId);
      const target = layout?.pairs.find((pair) => pair.id === pairId);
      if (!layout || !target) return;
      const rounded = Math.round(channelNumber);
      const normalized = Number.isFinite(rounded) ? Math.max(1, rounded) : 1;
      const conflict = layout.pairs.find((pair) =>
        pair.id !== pairId && pair.channelNumber === normalized);
      if (conflict) {
        set({
          toast: `Channel number conflict: CH${normalized} is already assigned in this layout. Existing channel numbers were preserved.`,
        });
        return;
      }
      mutateActiveLayout((current) => ({
        ...current,
        pairs: current.pairs.map((pair) => pair.id === pairId
          ? { ...pair, channelNumber: normalized }
          : pair),
      }));
      if (get().toast?.startsWith('Channel number conflict:')) set({ toast: null });
    },
    undoLayout: () => set((state) => {
      const previous = state.pastLayouts.at(-1);
      const current = state.project.layouts.find((layout) => layout.id === state.activeLayoutId);
      if (!previous || !current) return state;
      return {
        project: {
          ...state.project,
          updatedAt: now(),
          layouts: state.project.layouts.map((layout) => layout.id === current.id ? previous : layout),
          verifiedResults: [],
        },
        pastLayouts: state.pastLayouts.slice(0, -1),
        futureLayouts: [current, ...state.futureLayouts],
        projectRevision: state.projectRevision + 1,
      };
    }),
    redoLayout: () => set((state) => {
      const next = state.futureLayouts[0];
      const current = state.project.layouts.find((layout) => layout.id === state.activeLayoutId);
      if (!next || !current) return state;
      return {
        project: {
          ...state.project,
          updatedAt: now(),
          layouts: state.project.layouts.map((layout) => layout.id === current.id ? next : layout),
          verifiedResults: [],
        },
        pastLayouts: [...state.pastLayouts, current],
        futureLayouts: state.futureLayouts.slice(1),
        projectRevision: state.projectRevision + 1,
      };
    }),
    saveLayoutToLibrary: () => {
      const state = get();
      const layout = state.project.layouts.find((item) => item.id === state.activeLayoutId);
      if (!layout) return;
      const snapshot = structuredClone({ ...layout, updatedAt: now() });
      set((value) => ({
        library: [
          ...value.library.filter((entry) => entry.source !== 'project' || entry.layout.id !== snapshot.id),
          projectEntry(snapshot),
        ],
        toast: `Saved “${snapshot.name}” to the layout library.`,
      }));
    },
    removeLibraryEntry: (entryKey) => set((state) => {
      const entry = resolveLibraryEntry(state.library, entryKey);
      if (!entry) return state;
      const resolvedKey = patchLibraryEntryKey(entry);
      return {
        library: state.library.filter((candidate) => patchLibraryEntryKey(candidate) !== resolvedKey),
        toast: `Removed “${entry.layout.name}” from this library view.`,
      };
    }),
    copyLayoutToEditor: (entryKey) => {
      const state = get();
      const entry = resolveLibraryEntry(state.library, entryKey);
      if (!entry) return null;
      const source = entry.layout;
      const timestamp = now();
      const copy = entry.source === 'builtin-rule'
        ? instantiateBuiltinPatchLayout(
          entry.presetId,
          `cortexlume:project-layout:${id()}`,
          timestamp,
          { name: source.name },
        )
        : cloneLayoutGraph(source, `${source.name} copy`);
      set((value) => ({
        project: {
          ...value.project,
          updatedAt: timestamp,
          layouts: [...value.project.layouts, copy],
        },
        activeLayoutId: copy.id,
        library: [...value.library, projectEntry(structuredClone(copy))],
        selectedOptodeId: null,
        editorTool: 'select',
        pastLayouts: [],
        futureLayouts: [],
        projectRevision: value.projectRevision + 1,
        toast: `Copied “${source.name}” to the layout editor.`,
      }));
      return copy.id;
    },
    placeLayout: (input, anchorRasMm = [-55, -8, 70], rotationRad = 0) => {
      const state = get();
      const entry = typeof input === 'string' ? resolveLibraryEntry(state.library, input) : undefined;
      const source = typeof input === 'string'
        ? entry?.layout ?? state.project.layouts.find((layout) => layout.id === input)
        : input;
      if (!source) return null;
      const instanceId = id();
      const timestamp = now();
      const placedName = `${source.name} P${String(state.project.instances.length + 1).padStart(2, '0')}`;
      const namespace = `cortexlume:project-instance-layout:${id()}`;
      const instanceLayout = entry?.source === 'builtin-rule'
        ? instantiateBuiltinPatchLayout(entry.presetId, namespace, timestamp, { name: placedName })
        : structuredClone({ ...source, id: id(), name: placedName, updatedAt: timestamp });
      const instance: LayoutInstance = {
        id: instanceId,
        definitionId: instanceLayout.id,
        anchorRasMm,
        rotationRad,
        mappingRotationRad: 0,
        visible: true,
        locked: true,
        overrides: [],
        pairDepthOverridesMm: {},
        digitizerPositions: [],
        derivedFromInstanceId: null,
        digitizerSessionId: null,
      };
      set((value) => ({
        project: {
          ...value.project,
          updatedAt: now(),
          layouts: [...value.project.layouts, instanceLayout],
          instances: [...value.project.instances, instance],
          verifiedResults: [],
        },
        selectedInstanceId: instanceId,
        selectedHeadOptodeId: null,
        selectedHeadPairId: null,
        instanceEditMode: 'group',
        projectRevision: value.projectRevision + 1,
      }));
      return instanceId;
    },
    selectInstance: (selectedInstanceId, selectedHeadOptodeId = null) => set({
      selectedInstanceId,
      selectedHeadOptodeId,
      selectedHeadPairId: null,
    }),
    selectChannel: (selectedInstanceId, selectedHeadPairId) => set((state) => {
      const selected = state.project.instances.find((instance) => instance.id === selectedInstanceId);
      const project = selected && !selected.locked ? {
        ...state.project,
        updatedAt: now(),
        instances: state.project.instances.map((instance) => instance.id === selectedInstanceId
          ? { ...instance, locked: true }
          : instance),
      } : state.project;
      return {
        selectedInstanceId,
        selectedHeadOptodeId: null,
        selectedHeadPairId,
        instanceEditMode: 'group',
        project,
      };
    }),
    setInstanceEditMode: (instanceEditMode) => set((state) => ({
      instanceEditMode,
      project: {
        ...state.project,
        updatedAt: now(),
        instances: state.project.instances.map((instance) => instance.id === state.selectedInstanceId
          ? { ...instance, locked: instanceEditMode === 'group' }
          : instance),
      },
    })),
    updateInstanceAnchor: (instanceId, anchorRasMm) => set((state) => {
      const invalidated = invalidateInstanceDerivedData(state.project, [instanceId]);
      return {
        project: {
          ...invalidated,
          updatedAt: now(),
          instances: invalidated.instances.map((instance) => instance.id === instanceId
            ? { ...instance, anchorRasMm }
            : instance),
        },
        projectRevision: state.projectRevision + 1,
      };
    }),
    rotateInstance: (instanceId, deltaRad) => set((state) => {
      const invalidated = invalidateInstanceDerivedData(state.project, [instanceId]);
      return {
        project: {
          ...invalidated,
          updatedAt: now(),
          instances: invalidated.instances.map((instance) => instance.id === instanceId
            ? { ...instance, rotationRad: instance.rotationRad + deltaRad }
            : instance),
        },
        projectRevision: state.projectRevision + 1,
      };
    }),
    rotateMapping: (instanceId, deltaRad) => set((state) => {
      const invalidated = invalidateInstanceDerivedData(state.project, [instanceId]);
      return {
        project: {
          ...invalidated,
          updatedAt: now(),
          instances: invalidated.instances.map((instance) => instance.id === instanceId
            ? { ...instance, mappingRotationRad: (instance.mappingRotationRad ?? 0) + deltaRad }
            : instance),
        },
        projectRevision: state.projectRevision + 1,
      };
    }),
    toggleInstanceVisibility: (instanceId) => set((state) => ({
      project: {
        ...state.project,
        updatedAt: now(),
        instances: state.project.instances.map((instance) => instance.id === instanceId
          ? { ...instance, visible: !(instance.visible ?? true) }
          : instance),
      },
      selectedHeadOptodeId: state.selectedInstanceId === instanceId ? null : state.selectedHeadOptodeId,
      selectedHeadPairId: state.selectedInstanceId === instanceId ? null : state.selectedHeadPairId,
    })),
    removeInstance: (instanceId) => set((state) => {
      const removed = state.project.instances.find((instance) => instance.id === instanceId);
      const instances = state.project.instances.filter((instance) => instance.id !== instanceId);
      const definitionStillUsed = removed && instances.some((instance) => instance.definitionId === removed.definitionId);
      return {
        project: {
          ...state.project,
          updatedAt: now(),
          instances,
          layouts: removed && !definitionStillUsed
            ? state.project.layouts.filter((layout) => layout.id !== removed.definitionId)
            : state.project.layouts,
          verifiedResults: state.project.verifiedResults.filter((result) => result.instanceId !== instanceId),
        },
        selectedInstanceId: state.selectedInstanceId === instanceId ? instances[0]?.id ?? null : state.selectedInstanceId,
        selectedHeadOptodeId: null,
        selectedHeadPairId: null,
        projectRevision: state.projectRevision + 1,
      };
    }),
    updateInstanceOverride: (instanceId, optodeId, uvMm) => set((state) => {
      const invalidated = invalidateInstanceDerivedData(state.project, [instanceId]);
      return {
        project: {
          ...invalidated,
          updatedAt: now(),
          instances: invalidated.instances.map((instance) => instance.id === instanceId
            ? {
                ...instance,
                overrides: [
                  ...instance.overrides.filter((override) => override.optodeId !== optodeId),
                  { optodeId, uvMm },
                ],
              }
            : instance),
        },
        projectRevision: state.projectRevision + 1,
      };
    }),
    resetInstanceOverride: (instanceId, optodeId) => set((state) => {
      const invalidated = invalidateInstanceDerivedData(state.project, [instanceId]);
      return {
        project: {
          ...invalidated,
          updatedAt: now(),
          instances: invalidated.instances.map((instance) => instance.id === instanceId
            ? { ...instance, overrides: instance.overrides.filter((override) => override.optodeId !== optodeId) }
            : instance),
        },
        projectRevision: state.projectRevision + 1,
      };
    }),
    commitPlacement: (committed, projections) => set((state) => ({
      project: {
        ...state.project,
        updatedAt: now(),
        instances: state.project.instances.map((instance) => instance.id === committed.id ? {
          ...instance,
          definitionId: committed.definitionId,
          anchorRasMm: committed.anchorRasMm,
          rotationRad: committed.rotationRad,
          mappingRotationRad: committed.mappingRotationRad,
          visible: committed.visible,
          locked: committed.locked,
          overrides: committed.overrides,
          fitQc: committed.fitQc,
        } : instance),
        verifiedResults: [
          ...state.project.verifiedResults.filter((result) => result.instanceId !== committed.id),
          ...projections,
        ],
      },
      projectRevision: state.projectRevision + 1,
    })),
    setProjectionMode: (mode) => set((state) => ({
      project: {
        ...state.project,
        updatedAt: now(),
        projectionSettings: { ...state.project.projectionSettings, mode },
        verifiedResults: [],
      },
      projectRevision: state.projectRevision + 1,
    })),
    setOptodeRadius: (radiusMm) => set((state) => ({
      project: {
        ...state.project,
        updatedAt: now(),
        projectionSettings: {
          ...state.project.projectionSettings,
          optodeRadiusMm: Math.max(1, Math.min(15, radiusMm)),
        },
        verifiedResults: [],
      },
      projectRevision: state.projectRevision + 1,
    })),
    setDefaultDepth: (defaultDepthMm) => set((state) => ({
      project: {
        ...state.project,
        updatedAt: now(),
        projectionSettings: { ...state.project.projectionSettings, defaultDepthMm },
        verifiedResults: [],
      },
      projectRevision: state.projectRevision + 1,
    })),
    setPairDepthOverride: (instanceId, pairId, depthMm) => set((state) => ({
      project: {
        ...state.project,
        updatedAt: now(),
        instances: state.project.instances.map((instance) => {
          if (instance.id !== instanceId) return instance;
          const pairDepthOverridesMm = { ...(instance.pairDepthOverridesMm ?? {}) };
          if (depthMm == null) delete pairDepthOverridesMm[pairId];
          else pairDepthOverridesMm[pairId] = Math.max(1, Math.min(100, depthMm));
          return { ...instance, pairDepthOverridesMm };
        }),
        verifiedResults: state.project.verifiedResults.filter((result) => result.instanceId !== instanceId),
      },
      projectRevision: state.projectRevision + 1,
    })),
    setAnatomyLayer: (layer, visible) => set((state) => ({
      anatomyVisibility: { ...state.anatomyVisibility, [layer]: visible },
    })),
    setAnatomyAppearance: (layer, appearance) => set((state) => ({
      anatomyAppearance: {
        ...state.anatomyAppearance,
        [layer]: {
          ...state.anatomyAppearance[layer],
          ...appearance,
          opacity: appearance.opacity === undefined
            ? state.anatomyAppearance[layer].opacity
            : Math.max(0.05, Math.min(1, appearance.opacity)),
        },
      },
    })),
  };
});

export const useProjectStore = createProjectStore();
