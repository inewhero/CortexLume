// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProjectStore } from '../store/projectStore';
import { LayoutEditor, useEditorGrid } from './LayoutEditor';

const canvas = vi.hoisted(() => ({
  group: vi.fn(), stage: vi.fn(), shape: vi.fn(), layer: vi.fn(),
}));

vi.mock('react-konva', () => {
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Circle: Container,
    Group: canvas.group.mockImplementation(Container),
    Layer: canvas.layer.mockImplementation(Container),
    Line: Container,
    Rect: Container,
    Shape: canvas.shape.mockImplementation(Container),
    Stage: canvas.stage.mockImplementation(Container),
    Text: Container,
  };
});

class ResizeObserverStub {
  observe() {}
  disconnect() {}
}

describe('LayoutEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useEditorGrid.setState(useEditorGrid.getInitialState());
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    useProjectStore.getState().newProject();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps grid options collapsed and disables spacing for free placement', () => {
    render(<LayoutEditor />);
    expect(screen.queryByLabelText('SNAP GRID')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /ADVANCED/ }));
    const grid = screen.getByLabelText('SNAP GRID');
    const spacing = screen.getByLabelText('SPACING MM');
    expect(grid).toHaveValue('Square');
    expect(spacing).toHaveValue(10);
    fireEvent.change(spacing, { target: { value: '4.5' } });
    fireEvent.change(grid, { target: { value: 'Free' } });
    expect(spacing).toBeDisabled();
    fireEvent.change(grid, { target: { value: 'Pentagonal' } });
    expect(spacing).toHaveValue(4.5);
  });

  it('retains grid settings through a manual editor remount', () => {
    const editor = render(<LayoutEditor />);
    fireEvent.click(screen.getByRole('button', { name: /ADVANCED/ }));
    fireEvent.change(screen.getByLabelText('SNAP GRID'), { target: { value: 'Hexagonal' } });
    fireEvent.change(screen.getByLabelText('SPACING MM'), { target: { value: '6.5' } });
    editor.unmount();
    render(<LayoutEditor />);
    expect(screen.getByLabelText('SNAP GRID')).toHaveValue('Hexagonal');
    expect(screen.getByLabelText('SPACING MM')).toHaveValue(6.5);
  });

  it('places and drags freely, then resumes square snapping', () => {
    render(<LayoutEditor />);
    fireEvent.click(screen.getByRole('button', { name: /ADVANCED/ }));
    const grid = screen.getByLabelText('SNAP GRID');
    fireEvent.change(grid, { target: { value: 'Free' } });
    fireEvent.click(screen.getByRole('button', { name: '+ SOURCE' }));
    expect(canvas.layer.mock.lastCall![0].listening).toBe(false);
    const stage = { getStage: () => stage, getPointerPosition: () => ({ x: 201.5, y: 189.25 }) };
    act(() => canvas.stage.mock.lastCall![0].onMouseDown({ target: stage }));
    const position = () => {
      const state = useProjectStore.getState();
      const layout = state.project.layouts.find((item) => item.id === state.activeLayoutId)!;
      return layout.optodes.at(-1)!.uvMm;
    };
    const [u, v] = position();
    expect(u).toBeGreaterThan(0);
    expect(v).toBeLessThan(0);
    const drag = () => {
      const group = canvas.group.mock.lastCall![0];
      const point = group.dragBoundFunc({ x: 205, y: 193.5 });
      act(() => group.onDragEnd({ target: { x: () => point.x, y: () => point.y } }));
      return point;
    };
    expect(drag()).toEqual({ x: 205, y: 193.5 });
    expect(position()[0]).toBeCloseTo(2 * u);
    expect(position()[1]).toBeCloseTo(2 * v);
    fireEvent.change(grid, { target: { value: 'Square' } });
    drag();
    expect(position()[0] % 10).toBeCloseTo(0);
    expect(position()[1] % 10).toBeCloseTo(0);
  });

  it.each(['Triangular', 'Pentagonal', 'Hexagonal'])('aligns %s drag bounds to rendered vertices', (mode) => {
    render(<LayoutEditor />);
    fireEvent.click(screen.getByRole('button', { name: /ADVANCED/ }));
    fireEvent.change(screen.getByLabelText('SNAP GRID'), { target: { value: mode } });
    const shape = canvas.shape.mock.lastCall![0];
    const { dragBoundFunc } = canvas.group.mock.lastCall![0];
    const vertices: number[][] = [];
    const add = (x: number, y: number) => vertices.push([shape.x + x, shape.y + y * shape.scaleY]);
    shape.sceneFunc({ beginPath: vi.fn(), moveTo: add, lineTo: add, strokeShape: vi.fn() }, shape);
    for (const [x, y] of [[105, 151], [217, 192], [318, 263]] as const) {
      const point = dragBoundFunc({ x, y });
      expect(vertices.some(([a, b]) => Math.hypot(a! - point.x, b! - point.y) < 1e-7)).toBe(true);
    }
  });

  it('shows the store conflict clearly inside the channel editor', () => {
    const state = useProjectStore.getState();
    const layout = state.project.layouts.find((candidate) => candidate.id === state.activeLayoutId)!;
    state.updatePairChannelNumber(layout.pairs[0]!.id, layout.pairs[1]!.channelNumber!);

    render(<LayoutEditor />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      `CH${layout.pairs[1]!.channelNumber} is already assigned in this layout`,
    );
  });
});
