import { placeIn3D, usePlacement } from '../store/targetPlacement';
import { patchLibraryEntryKey, useProjectStore } from '../store/projectStore';

export function LayoutLibrary() {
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
        <div className="library-card-info">
          <div className="library-card-heading">
            <strong title={layout.name}>{layout.name}</strong>
            <span className={`library-kind ${builtIn ? 'built-in' : ''}`}>
              {builtIn ? 'BUILT-IN' : 'PROJECT'}
            </span>
          </div>
          <span>{layout.optodes.length} optodes · {layout.pairs.length} channels</span>
        </div>
        <div className="library-card-actions">
          <button onClick={() => copyLayoutToEditor(entryKey)}>EDIT</button>
          <button disabled={placing || !layout.pairs.length} onClick={() => void placeIn3D(entryKey)}>LOAD TO 3D</button>
          <button
            className="library-remove-button"
            aria-label={`Remove ${layout.name} from library`}
            title="Remove from library"
            onClick={() => removeLibraryEntry(entryKey)}
          >×</button>
        </div>
      </div>
    );
  };
  return (
    <details className="control-block library-panel">
      <summary className="control-block-title"><span>PATCH LIBRARY</span><code>{library.length}</code></summary>
      <div className="library-list">
        {library.map(renderEntry)}
      </div>
    </details>
  );
}
