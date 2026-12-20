import { useState, type ReactNode } from 'react';
import { AutomaticPlanningRequestSchema, PROJECT_GRAPH_LIMITS, type AutomaticPlanningRequest } from '@cortexlume/contracts';
import { BUILTIN_PATCH_PRESETS, getBuiltinPatchPreset, isBuiltinPatchPresetId } from '@cortexlume/core';
import './AutoDesign.css';

export type AutoDesignConfig = Omit<AutomaticPlanningRequest, 'target'> & {
  target: { kind: 'harvard-oxford-region'; label: string } | null;
};

interface PanelProps {
  functionalTargetName: string | null;
  targetPicker: ReactNode;
  regions: string[];
  running: boolean;
  progress: number | null;
  onGenerate(config: AutoDesignConfig): void;
  onChange(): void;
  onRegionChange?(region: string | null): void;
  initialSettings?: { optodeRadiusMm: number; transmissionDepthMm: number };
  onCancel(): void;
}

type Patch = AutoDesignConfig['patches'][number];
const settingsSchema = AutomaticPlanningRequestSchema.omit({ target: true });
const defaults = settingsSchema.parse({ patches: [{}] });

function hardware(patch: Patch) {
  if ('presetId' in patch) {
    const { optodes, pairs } = getBuiltinPatchPreset(patch.presetId).layout;
    const sources = optodes.filter(item => item.type === 'source').length;
    return { sources, detectors: optodes.length - sources, channels: pairs.length, shorts: 0 };
  }
  const { rows, columns, reverseSourceDetector, shortChannelCount: shorts } = patch;
  const cells = rows * columns;
  const sources = reverseSourceDetector ? Math.floor(cells / 2) : Math.ceil(cells / 2);
  return { sources, detectors: cells - sources + shorts, channels: 2 * cells - rows - columns + shorts, shorts };
}

function NumberField({ label, value, min, max, step = 1, onEdit }: {
  label: string; value: number; min: number; max: number; step?: number | 'any'; onEdit(value: number): void;
}) {
  return <label>{label}
    <input type="number" required min={min} max={max} step={step} value={Number.isNaN(value) ? '' : value}
      onChange={event => onEdit(event.currentTarget.valueAsNumber)} />
  </label>;
}

export function AutoDesignPanel({ functionalTargetName, targetPicker, regions, running, progress, onGenerate, onChange, onCancel, onRegionChange, initialSettings }: PanelProps) {
  const [region, setRegion] = useState<string | null>(null);
  const [settings, setSettings] = useState(() => ({ ...defaults,
    optodeRadiusMm: initialSettings?.optodeRadiusMm ?? defaults.optodeRadiusMm,
    transmissionDepthMm: initialSettings?.transmissionDepthMm ?? defaults.transmissionDepthMm,
  }));
  const selectRegion = (value: string | null) => {
    if (value === region) return;
    setRegion(value);
    onChange();
    onRegionChange?.(value);
  };
  const [index, setIndex] = useState(0);
  const { patches, longChannelRangeMm: [minimum, maximum], optodeRadiusMm, transmissionDepthMm, seed } = settings;
  const current = patches[index]!;
  const counts = patches.map(hardware);
  const update = (changes: Partial<typeof settings>) => {
    setSettings({ ...settings, ...changes });
    onChange();
  };
  const edit = (patch: Patch) => update({ patches: patches.map((item, i) => i === index ? patch : item) });
  const append = (patch: Patch) => {
    setIndex(patches.length);
    update({ patches: [...patches, patch] });
  };
  const invalid = counts.findIndex(({ sources, detectors, channels, shorts }) =>
    shorts > sources || channels <= shorts || sources + detectors > PROJECT_GRAPH_LIMITS.optodesPerLayout
    || channels > PROJECT_GRAPH_LIMITS.pairsPerLayout);
  const message = invalid >= 0
    ? `Patch ${invalid + 1}: ${counts[invalid]!.shorts > counts[invalid]!.sources ? 'Too many short channels'
      : counts[invalid]!.channels <= counts[invalid]!.shorts ? 'No long channels' : 'Layout limit exceeded'}`
    : minimum > maximum ? 'Minimum exceeds maximum'
    : !settingsSchema.safeParse(settings).success ? 'Check patch and constraint values' : null;
  const validTarget = region === null ? Boolean(functionalTargetName) : regions.includes(region);
  const total = (key: keyof ReturnType<typeof hardware>) => message ? '—' : counts.reduce((sum, item) => sum + item[key], 0);

  return <section className="auto-design" aria-label="Auto Design">
    <fieldset disabled={running}>
      <h3>Target</h3>
      <div className="ad-actions">
        <button type="button" aria-pressed={region === null} onClick={() => selectRegion(null)}>Functional</button>
        <button type="button" aria-pressed={region !== null} onClick={() => selectRegion(region ?? '')}>Harvard–Oxford</button>
      </div>
      {region === null ? <div>{targetPicker}
        {functionalTargetName && <div className="ad-summary">{functionalTargetName}</div>}
      </div> : <select aria-label="Harvard–Oxford region" value={region} title={region}
        onChange={event => selectRegion(event.target.value)}>
        <option value="">Select region</option>
        {regions.map(label => <option key={label}>{label}</option>)}
      </select>}
      <h3>Patches</h3>
      <div className="ad-actions">
        {patches.map((_, i) => <button type="button" key={i} aria-label={`Patch ${i + 1}`}
          aria-pressed={i === index} onClick={() => setIndex(i)}>{i + 1}</button>)}
        <button type="button" disabled={patches.length === 4} onClick={() => append(defaults.patches[0]!)}>Add</button>
      </div>
      <select aria-label="Patch type" value={'presetId' in current ? current.presetId : 'matrix'}
        onChange={({ target: { value } }) => edit(isBuiltinPatchPresetId(value) ? { presetId: value } : defaults.patches[0]!)}>
        <option value="matrix">Matrix</option>
        {BUILTIN_PATCH_PRESETS.map(preset => <option key={preset.id} value={preset.id}>{preset.title}</option>)}
      </select>
      {!('presetId' in current) && <div className="ad-fields">
        <NumberField label="Rows" min={1} max={12} value={current.rows} onEdit={rows => edit({ ...current, rows })} />
        <NumberField label="Columns" min={1} max={12} value={current.columns} onEdit={columns => edit({ ...current, columns })} />
        <NumberField label="Pitch (mm)" min={5} max={80} step="any" value={current.pitchMm} onEdit={pitchMm => edit({ ...current, pitchMm })} />
        <NumberField label="Short channels" min={0} max={16} value={current.shortChannelCount}
          onEdit={shortChannelCount => edit({ ...current, shortChannelCount })} />
        <label className="ad-check"><input type="checkbox" checked={current.reverseSourceDetector}
          onChange={event => edit({ ...current, reverseSourceDetector: event.target.checked })} />Reverse source / detector</label>
      </div>}
      <div className="ad-actions">
        <button type="button" disabled={patches.length === 4} onClick={() => append(current)}>Duplicate</button>
        <button type="button" disabled={patches.length === 1} onClick={() => {
          setIndex(Math.min(index, patches.length - 2));
          update({ patches: patches.filter((_, i) => i !== index) });
        }}>Delete</button>
      </div>
      <div className="ad-summary ad-metrics" aria-live="polite">
        <span>Sources</span><code>{total('sources')}</code>
        <span>Detectors</span><code>{total('detectors')}</code>
        <span>Channels</span><code>{total('channels')}</code>
        <span>Short channels</span><code>{total('shorts')}</code>
      </div>
      <details>
        <summary>Advanced constraints</summary>
        <div className="ad-fields">
          <NumberField label="Long min (mm)" value={minimum} min={5} max={80} step="any" onEdit={min => update({ longChannelRangeMm: [min, maximum] })} />
          <NumberField label="Long max (mm)" value={maximum} min={5} max={80} step="any" onEdit={max => update({ longChannelRangeMm: [minimum, max] })} />
          <NumberField label="Optode radius (mm)" value={optodeRadiusMm} min={1} max={15} step="any" onEdit={value => update({ optodeRadiusMm: value })} />
          <NumberField label="Depth cap (mm)" value={transmissionDepthMm} min={5} max={40} step="any" onEdit={value => update({ transmissionDepthMm: value })} />
          <label className="ad-seed">Seed<input value={seed} maxLength={200} required onChange={event => update({ seed: event.target.value })} /></label>
        </div>
      </details>
      {message && <div role="alert" className="ad-warning">{message}</div>}
    </fieldset>
    {running ? <div className="ad-actions">
      <progress aria-label="Generating candidates" value={progress ?? undefined} max={1} />
      <button type="button" onClick={onCancel}>Cancel</button>
    </div> : <button className="primary" type="button" disabled={!validTarget || Boolean(message)}
      onClick={() => onGenerate({ ...settings, target: region === null ? null : { kind: 'harvard-oxford-region', label: region } })}>
      Generate
    </button>}
  </section>;
}
