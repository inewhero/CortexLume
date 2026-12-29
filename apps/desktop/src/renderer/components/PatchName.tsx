import { useProjectStore } from '../store/projectStore';

export function PatchName({ layout, label }: { layout: { id: string; name: string }; label: string }) {
  return <input key={layout.id + ':' + layout.name} className="patch-name" aria-label={label}
    title={layout.name} defaultValue={layout.name} maxLength={80}
    onFocus={event => event.currentTarget.select()}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') event.currentTarget.value = layout.name;
      if (event.key === 'Escape' || event.key === 'Enter') {
        event.preventDefault();
        event.currentTarget.blur();
      }
    }}
    onBlur={event => {
      const name = event.currentTarget.value.trim();
      event.currentTarget.value = name || layout.name;
      if (name && name !== layout.name) useProjectStore.getState().renamePatch(layout.id, name);
    }}
  />;
}
