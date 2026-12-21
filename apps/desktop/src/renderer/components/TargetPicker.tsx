import { useEffect, useRef, useState } from 'react';
import type { FunctionalTargetMap } from '@cortexlume/contracts';
import { loadQuickTarget } from '../lib/quickTarget';
import { QuickTarget } from './QuickTarget';
import { TargetMapImportDialog } from './TargetMapImportDialog';

export function TargetPicker({ target, onChange, disabled, onToast }: {
  target: FunctionalTargetMap | null;
  onChange(value: FunctionalTargetMap | null): void;
  disabled: boolean;
  onToast(message: string): void;
}) {
  const [open, setOpen] = useState(false);
  const [atlas, setAtlas] = useState(target?.provenance.sourceKind === 'harvard-oxford-region');
  const [regions, setRegions] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const token = useRef(0);
  useEffect(() => {
    if (!atlas || !open) return;
    let current = true;
    window.cortexlume.planning.regions().then(labels => {
      if (current) setRegions(labels);
    }).catch(() => { if (current) setError('Atlas unavailable'); });
    return () => { current = false; };
  }, [open, atlas]);
  useEffect(() => () => { token.current++; }, [target, disabled]);
  function choose(map: FunctionalTargetMap | null) {
    token.current++;
    onChange(map);
    setOpen(false);
    setError('');
  }
  async function load(promise: Promise<FunctionalTargetMap>) {
    const current = ++token.current;
    setError('');
    try {
      const map = await promise;
      if (current === token.current) choose(map);
    } catch {
      if (current === token.current) setError('Could not load target');
    }
  }
  return <section className="target-picker">
    <div className="target-choice">
      <button disabled={disabled} aria-expanded={open} onClick={() => {
        token.current++; setOpen(!open); setError('');
      }}>
        <span>Target</span><strong title={target?.target.label}>{target?.target.label ?? 'Choose target'}</strong>
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {target && <button aria-label="Clear target" disabled={disabled} onClick={() => choose(null)}>×</button>}
    </div>
    {open && !disabled && <div className="target-options">
      <div className="segmented full-width">
        <button className={!atlas ? 'active' : ''} onClick={() => { token.current++; setAtlas(false); setError(''); }}>Quick Target</button>
        <button className={atlas ? 'active' : ''} onClick={() => { token.current++; setAtlas(true); setError(''); }}>Atlas</button>
        <button onClick={() => { token.current++; setImporting(true); }}>NIfTI…</button>
      </div>
      {atlas ? <select aria-label="Harvard–Oxford region" value="" onChange={event => {
        if (event.target.value) void load(window.cortexlume.planning.regionTarget(event.target.value));
      }}>
        <option value="">Harvard–Oxford</option>
        {regions.map(label => <option key={label}>{label}</option>)}
      </select> : <QuickTarget compact embedded selectedTarget={null} onClear={() => choose(null)}
        onSelect={id => load(loadQuickTarget(id))} />}
      {error && <div role="alert">{error}</div>}
    </div>}
    {importing && <TargetMapImportDialog importMap={space => window.cortexlume.input.targetNifti(space)}
      onApply={choose} onClose={() => setImporting(false)} onToast={onToast} />}
  </section>;
}
