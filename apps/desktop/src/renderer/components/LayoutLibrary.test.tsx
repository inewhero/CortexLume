// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_PATCH_LAYOUTS } from '@cortexlume/core';
import { useProjectStore } from '../store/projectStore';
import { TEMPLATE_CAP_ANCHORS } from '@cortexlume/core';
import { useEditorGrid } from '../lib/editorGrid';
import { LayoutLibrary } from './LayoutLibrary';

describe('LayoutLibrary built-in overlay', () => {
  beforeEach(() => useProjectStore.getState().newProject());
  afterEach(cleanup);

  it('re-solves each built-in with matching geometry and places a copy', () => {
    render(<LayoutLibrary />);
    fireEvent.click(screen.getByText('PATCH LIBRARY'));
    const search = screen.getByRole('searchbox');
    for (const preset of BUILTIN_PATCH_LAYOUTS) {
      fireEvent.change(search, { target: { value: preset.name } });
      fireEvent.click(screen.getAllByRole('button', { name: 'EDIT' })[0]!);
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
      if (preset.templateAnchor) expect(instance!.anchorRasMm).toEqual(TEMPLATE_CAP_ANCHORS[preset.templateAnchor]);
      if (preset.templateAnchor === 'Fpz') expect(instance!.rotationRad).toBe(Math.PI);
    }
  });

  it('shows editable presets with consistent actions', () => {
    render(<LayoutLibrary />);

    fireEvent.click(screen.getByText('PATCH LIBRARY'));
    expect(screen.getAllByText('BUILT-IN')).toHaveLength(BUILTIN_PATCH_LAYOUTS.length);
    expect(screen.getAllByText(/^10-(5|10|20) ·/)).toHaveLength(7);
    expect(screen.getByTitle('3x5 grid 30 mm')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'EDIT' })).toHaveLength(BUILTIN_PATCH_LAYOUTS.length + 1);
    expect(screen.getAllByRole('button', { name: 'LOAD TO 3D' })).toHaveLength(BUILTIN_PATCH_LAYOUTS.length + 1);
    expect(screen.getAllByRole('button', { name: /Remove .* from library/ })).toHaveLength(BUILTIN_PATCH_LAYOUTS.length + 1);

    const beforeLayouts = useProjectStore.getState().project.layouts.length;
    fireEvent.click(screen.getAllByRole('button', { name: 'EDIT' })[0]!);

    const state = useProjectStore.getState();
    expect(state.project.layouts).toHaveLength(beforeLayouts + 1);
    expect(state.project.layouts.some((layout) => layout.id === state.activeLayoutId)).toBe(true);
    expect(BUILTIN_PATCH_LAYOUTS.some((layout) => layout.id === state.activeLayoutId)).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Remove 2x2 grid 30 mm from library' }));
    expect(screen.queryByText('2x2 grid 30 mm')).not.toBeInTheDocument();
    expect(useProjectStore.getState().project.layouts).toHaveLength(beforeLayouts + 1);
  });
});
