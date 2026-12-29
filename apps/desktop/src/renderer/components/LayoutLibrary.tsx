import { PatchName } from './PatchName';
import { useState } from 'react';
import type { LayoutDefinition } from '@cortexlume/contracts';
import { useEditorGrid } from '../lib/editorGrid';
import { placeIn3D, usePlacement } from '../store/targetPlacement';
import { patchLibraryEntryKey, useProjectStore } from '../store/projectStore';

function PatchPreview({ layout }: { layout: LayoutDefinition }) {
  const points = new Map(layout.optodes.map(node => [node.id, node.uvMm]));
  const xs = layout.optodes.map(node => node.uvMm[0]);
  const ys = layout.optodes.map(node => -node.uvMm[1]);
  if (!xs.length) return <span aria-hidden="true" />;
  const left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  const radius = Math.max(1, width, height * 1.5) * (xs.length > 16 ? 0.042 : 0.052);
  const pad = radius * 1.5;
  return <svg aria-hidden="true" width="54" height="36" viewBox={[left - pad, top - pad, width + pad * 2, height + pad * 2].join(' ')}>
    {layout.pairs.map(pair => {
      const a = points.get(pair.sourceId), b = points.get(pair.detectorId);
      return a && b && <line key={pair.id} x1={a[0]} y1={-a[1]} x2={b[0]} y2={-b[1]} stroke="#96a3a5" strokeWidth={radius * 0.38} />;
    })}
    {layout.optodes.map(node => <circle key={node.id} cx={node.uvMm[0]} cy={-node.uvMm[1]} r={radius} fill={node.type === 'source' ? '#e34b40' : '#147ba7'} />)}
  </svg>;
}

export function LayoutLibrary() {
  const [query, setQuery] = useState('');
  const placing = usePlacement(state => !!state.job);
  const { library, removeLibraryEntry, copyLayoutToEditor } = useProjectStore();
  const renderEntry = (entry: (typeof library)[number]) => {
    const layout = entry.layout;
    const entryKey = patchLibraryEntryKey(entry);
    const builtIn = entry.source === 'builtin-rule';
    return (
      <div
        className="library-card"
        draggable={layout.pairs.length > 0}
        key={entryKey}
        onDragStart={(event) => {
          event.dataTransfer.setData('application/x-cortexlume-layout', entryKey);
          event.dataTransfer.effectAllowed = 'copy';
        }}
      >
        <span className="library-preview" title={`${layout.optodes.length} optodes, ${layout.pairs.length} channels`}>
          <PatchPreview layout={layout} />
        </span>
        {builtIn ? <strong title={layout.name}>{layout.name.replace('Shimadzu LIGHTNIRS ', 'Shimadzu ')}</strong>
          : <PatchName layout={layout} label="Library patch name" />}
        <div className="library-card-actions">
          <button onClick={() => {
            if (!copyLayoutToEditor(entryKey)) return;
            document.querySelector('.layout-editor-content .module-summary')?.scrollIntoView?.({ block: 'start' });
            if (!builtIn) return;
            const distances = layout.pairs.map(pair => pair.nominalDistanceMm);
            const classic = layout.gridSpacingMm === 30;
            const triangular = entry.presetId === 'ninja-hd-18mm' || entry.presetId === 'lumo-single';
            useEditorGrid.setState({
              mode: triangular ? 'Triangular' : classic || entry.presetId === 'hd-diamond-12mm' ? 'Square' : 'Free',
              spacing: classic ? (entry.presetId.startsWith('shimadzu') ? 15 : 10) : layout.gridSpacingMm,
              solver: 'range',
              minDistance: classic ? 25 : Math.floor(Math.min(...distances) + 1e-8),
              maxDistance: classic ? 40 : Math.ceil(Math.max(...distances) - 1e-8),
            });
          }}>Edit</button>
          <button title="Load to 3D" aria-label="Load to 3D" disabled={placing || !layout.pairs.length} onClick={() => void placeIn3D(entryKey)}>3D</button>
          {!builtIn && <button
            className="library-remove-button"
            aria-label={`Remove ${layout.name} from library`}
            title="Remove from library"
            onClick={() => {
              if (window.confirm(`Remove “${layout.name}” from the patch library?`)) removeLibraryEntry(entryKey);
            }}
          >×</button>}
        </div>
      </div>
    );
  };
  const matches = library.filter(entry => entry.layout.name.toLowerCase().includes(query.trim().toLowerCase()));
  const builtIns = matches.filter(entry => entry.source === 'builtin-rule');
  const saved = matches.filter(entry => entry.source === 'project');
  return (
    <details className="control-block library-panel">
      <summary className="control-block-title"><span>Patch library</span><code>{library.length}</code></summary>
      <div className="library-list">
        <input type="search" aria-label="Search patches" placeholder="Search patches" value={query} onChange={event => setQuery(event.target.value)} />
        {builtIns.length > 0 && <section><h4>Built-in</h4>{builtIns.map(renderEntry)}</section>}
        {saved.length > 0 && <section><h4>Project</h4>{saved.map(renderEntry)}</section>}
      </div>
    </details>
  );
}
