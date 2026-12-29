// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_PATCH_LAYOUTS } from '@cortexlume/core';
import { useProjectStore } from '../store/projectStore';
import { useEditorGrid } from '../lib/editorGrid';
import { LayoutLibrary } from './LayoutLibrary';

describe('LayoutLibrary built-in overlay', () => {
  beforeEach(() => useProjectStore.getState().newProject());
  afterEach(cleanup);

  it('renames the stored patch in place and keeps placed copies independent', () => {
    const state = useProjectStore.getState();
    state.renameActiveLayout('Motor');
    state.saveLayoutToLibrary();
    const id = state.placeLayout(state.activeLayoutId);
    render(<LayoutLibrary />);
    fireEvent.click(screen.getByText('Patch library'));
    const input = screen.getByLabelText('Library patch name');
    input.focus();
    fireEvent.change(input, { target: { value: 'Discard' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveValue('Motor');
    input.focus();
    fireEvent.change(input, { target: { value: '  Temporal  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByLabelText('Library patch name')).toHaveValue('Temporal');
    const project = useProjectStore.getState().project;
    const placed = project.instances.find(i => i.id === id)!;
    expect(project.layouts.find(l => l.id === placed.definitionId)?.name).toBe('Motor P01');
    act(() => state.renamePatch(placed.definitionId, 'Right'));
    expect(screen.getByLabelText('Library patch name')).toHaveValue('Temporal');
    act(() => state.undoLayout());
    expect(screen.getByLabelText('Library patch name')).toHaveValue('Motor');
  });

  it('re-solves each built-in with matching geometry and places a copy', () => {
    render(<LayoutLibrary />);
    fireEvent.click(screen.getByText('Patch library'));
    const search = screen.getByRole('searchbox');
    for (const preset of BUILTIN_PATCH_LAYOUTS) {
      fireEvent.change(search, { target: { value: preset.name } });
      fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
      const { minDistance, maxDistance } = useEditorGrid.getState();
      act(() => useProjectStore.getState().generatePairs(minDistance, maxDistance));
      const state = useProjectStore.getState();
      const layout = state.project.layouts.find(item => item.id === state.activeLayoutId)!;
      const edges = (value: typeof layout) => {
        const labels = new Map(value.optodes.map(o => [o.id, o.label]));
        return value.pairs.map(p => labels.get(p.sourceId) + '/' + labels.get(p.detectorId)).sort();
      };
      expect(edges(layout), preset.name).toEqual(edges(preset));
      let id: string | null = null;
      act(() => { id = state.placeLayout(layout); });
      const instance = useProjectStore.getState().project.instances.find(item => item.id === id);
      expect(instance).toBeDefined();
      expect(instance!.anchorRasMm).toEqual([-55, -8, 70]);
      expect(instance!.rotationRad).toBe(0);
    }
  });

  it('shows editable presets with consistent actions', () => {
    render(<LayoutLibrary />);

    fireEvent.click(screen.getByText('Patch library'));
    expect(screen.getByText('Built-in')).toBeInTheDocument();
    expect(screen.queryByText(/^10-(5|10|20)\b/)).not.toBeInTheDocument();
    expect(screen.getByTitle('3x5 grid 30 mm')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(BUILTIN_PATCH_LAYOUTS.length);
    expect(screen.getAllByRole('button', { name: 'Load to 3D' })).toHaveLength(BUILTIN_PATCH_LAYOUTS.length);
    expect(screen.queryByRole('button', { name: /Remove .* from library/ })).not.toBeInTheDocument();

    const beforeLayouts = useProjectStore.getState().project.layouts.length;
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);

    const state = useProjectStore.getState();
    expect(state.project.layouts).toHaveLength(beforeLayouts + 1);
    expect(state.project.layouts.some((layout) => layout.id === state.activeLayoutId)).toBe(true);
    expect(BUILTIN_PATCH_LAYOUTS.some((layout) => layout.id === state.activeLayoutId)).toBe(false);

    const name = BUILTIN_PATCH_LAYOUTS[0]!.name;
    const remove = screen.getByRole('button', { name: 'Remove ' + name + ' from library' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(remove);
    expect(remove).toBeInTheDocument();
    fireEvent.click(remove);
    expect(remove).not.toBeInTheDocument();
    expect(screen.getByTitle(name)).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
    confirm.mockRestore();
    expect(useProjectStore.getState().project.layouts).toHaveLength(beforeLayouts + 1);
  });
});
