// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBuiltinPatchPreset } from '@cortexlume/core';
import { useProjectStore } from '../store/projectStore';
import { channelLabelFractions, throughOptodes } from '../lib/channelDrawing';
import { LayoutEditor, useEditorGrid } from './LayoutEditor';

const canvas = vi.hoisted(() => ({
  circle: vi.fn(), text: vi.fn(), group: vi.fn(), stage: vi.fn(), shape: vi.fn(), layer: vi.fn(),
}));

vi.mock('react-konva', () => {
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Circle: canvas.circle.mockImplementation(Container),
    Group: canvas.group.mockImplementation(Container),
    Layer: canvas.layer.mockImplementation(Container),
    Line: Container,
    Rect: Container,
    Shape: canvas.shape.mockImplementation(Container),
    Stage: canvas.stage.mockImplementation(Container),
    Text: canvas.text.mockImplementation(Container),
  };
});

class ResizeObserverStub {
  observe() {}
  disconnect() {}
}

function backgroundGesture(x: number, y: number, dx = 0, dy = 0) {
  const shell = document.querySelector<HTMLElement>('.konva-shell')!;
  shell.setPointerCapture = vi.fn();
  const stage = { getStage: () => stage, getPointerPosition: () => ({ x, y }) };
  const pointer = (type: string, clientX: number, clientY: number) =>
    Object.assign(new MouseEvent(type, { bubbles: true, clientX, clientY }), { pointerId: 1 });
  act(() => canvas.stage.mock.lastCall![0].onPointerDown({ target: stage, evt: pointer('pointerdown', x, y) }));
  fireEvent(shell, pointer('pointermove', x + dx, y + dy));
  fireEvent(shell, pointer('pointerup', x + dx, y + dy));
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
    expect(screen.queryByLabelText('Snap grid')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }));
    const grid = screen.getByLabelText('Snap grid');
    const spacing = screen.getByLabelText('Spacing (mm)');
    const diameter = screen.getByLabelText('Optode diameter in millimetres');
    fireEvent.change(diameter, { target: { value: '12' } });
    expect(useProjectStore.getState().project.projectionSettings.optodeRadiusMm).toBe(6);
    expect(diameter.closest('.control-block')?.querySelector('.control-block')).toBeNull();
    expect(grid).toHaveValue('Square');
    expect(spacing).toHaveValue(10);
    fireEvent.change(spacing, { target: { value: '4.5' } });
    fireEvent.change(grid, { target: { value: 'Free' } });
    expect(spacing).toBeDisabled();
    fireEvent.change(grid, { target: { value: 'Pentagonal' } });
    expect(spacing).toHaveValue(4.5);
  });

  it('requires a fresh solve after geometry or pairing changes and restores solved history', () => {
    const state = useProjectStore.getState();
    const layout = () => useProjectStore.getState().project.layouts[0]!;
    const point = layout().optodes[0]!;
    render(<LayoutEditor />);
    const action = () => document.querySelector('.editor-actions .primary')!;
    expect(action()).toHaveTextContent('Place in 3D');
    act(() => {
      state.renameActiveLayout('Custom');
      state.moveOptode(point.id, point.uvMm);
      state.updatePairChannelNumber(layout().pairs[0]!.id, 90);
    });
    expect(action()).toHaveTextContent('Place in 3D');
    act(() => state.moveOptode(point.id, [7, 4]));
    expect(action()).toHaveTextContent('Solve Channel');
    expect(layout().pairs).toHaveLength(0);
    fireEvent.click(screen.getByTitle('Undo'));
    expect(action()).toHaveTextContent('Place in 3D');
    fireEvent.click(screen.getByTitle('Redo'));
    fireEvent.click(action());
    expect(action()).toHaveTextContent('Place in 3D');
    expect(useProjectStore.getState().project.instances).toHaveLength(0);
    fireEvent.click(screen.getByText('Adjacent S/D'));
    expect(action()).toHaveTextContent('Solve Channel');
    fireEvent.click(action());
    expect(action()).toHaveTextContent('Place in 3D');
    fireEvent.click(screen.getByTitle('Undo'));
    expect(action()).toHaveTextContent('Solve Channel');
    fireEvent.click(screen.getByTitle('Redo'));
    expect(action()).toHaveTextContent('Place in 3D');
    act(() => state.reverseOptodeTypes());
    expect(action()).toHaveTextContent('Solve Channel');
    act(() => state.generateGrid(1, 1, 30));
    fireEvent.click(action());
    expect(action()).toHaveTextContent('Solve Channel');
    expect(useProjectStore.getState().project.instances).toHaveLength(0);
  });

  it('retains grid settings through a manual editor remount', () => {
    const editor = render(<LayoutEditor />);
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }));
    fireEvent.change(screen.getByLabelText('Snap grid'), { target: { value: 'Hexagonal' } });
    fireEvent.change(screen.getByLabelText('Spacing (mm)'), { target: { value: '6.5' } });
    editor.unmount();
    render(<LayoutEditor />);
    expect(screen.getByLabelText('Snap grid')).toHaveValue('Hexagonal');
    expect(screen.getByLabelText('Spacing (mm)')).toHaveValue(6.5);
  });

  it('warns about through-lines without removing valid 25–60 mm channels', () => {
    const state = useProjectStore.getState();
    state.addOptode('source', [-60, 60]);
    state.addOptode('detector', [-30, 60]);
    render(<LayoutEditor />);
    fireEvent.change(screen.getByLabelText('Max'), { target: { value: '60' } });
    fireEvent.click(screen.getByText('Solve Channel'));
    const layout = useProjectStore.getState().project.layouts[0]!;
    const nodes = new Map(layout.optodes.map(o => [o.id, o]));
    expect(layout.pairs).toHaveLength(28);
    const through = throughOptodes(layout);
    expect(through.map(p => [nodes.get(p.sourceId)!.label, nodes.get(p.detectorId)!.label])).toEqual([['S9', 'D1'], ['S3', 'D8']]);
    const fractions = channelLabelFractions(layout);
    const labels = layout.pairs.map(p => {
      const a = nodes.get(p.sourceId)!;
      const b = nodes.get(p.detectorId)!;
      expect([a.type, b.type]).toEqual(['source', 'detector']);
      const t = fractions.get(p.id) ?? 0.5;
      return a.uvMm.map((v, i) => v + t * (b.uvMm[i]! - v)).join(',');
    });
    expect(new Set(labels).size).toBe(28);
    expect(useProjectStore.getState().toast).toBe('Check overlapping channels, CH5, CH7');
    expect(screen.getByText('Place in 3D')).toBeEnabled();
    fireEvent.click(screen.getByText('25–40'));
    fireEvent.click(screen.getByText('Solve Channel'));
    expect(useProjectStore.getState().toast).toBeNull();
  });

  it('pairs the triangular ring locally, while preserving explicit distance bands and square defaults', () => {
    const state = useProjectStore.getState();
    state.generateGrid(1, 1, 10);
    const h = Math.sqrt(3) * 5;
    for (const sign of [-1, 1]) {
      state.addOptode('source', [0, sign * 2 * h]);
      state.addOptode('source', [15, sign * h]);
      state.addOptode('source', [-15, sign * h]);
      state.addOptode('detector', [10 * sign, 0]);
      state.addOptode('detector', [5, sign * h]);
      state.addOptode('detector', [-5, sign * h]);
    }
    const pairs = () => useProjectStore.getState().project.layouts.find(l => l.id === state.activeLayoutId)!.pairs;
    render(<LayoutEditor />);
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }));
    const grid = screen.getByLabelText('Snap grid');
    const generate = screen.getByRole('button', { name: 'Solve Channel' });
    expect(screen.getByLabelText('Min')).toHaveValue(25);
    fireEvent.change(grid, { target: { value: 'Triangular' } });
    expect(screen.getByText('Adjacent S/D')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(generate);
    expect(pairs()).toHaveLength(18);
    for (const pair of pairs()) {
      expect(pair.nominalDistanceMm).toBeCloseTo(10);
      expect(pair.shortChannel).toBe(true);
    }
    expect(new Set(pairs().map(pair => pair.sourceId)).size).toBe(7);
    fireEvent.click(screen.getByText('Distance (mm)'));
    fireEvent.click(generate);
    expect(pairs()).toHaveLength(12);
    expect(pairs()[0]!.nominalDistanceMm).toBeCloseTo(Math.sqrt(700));
    fireEvent.click(screen.getByText('05–15'));
    fireEvent.click(generate);
    expect(pairs()).toHaveLength(18);
    for (const mode of ['Hexagonal', 'Free', 'Pentagonal', 'Square']) {
      fireEvent.change(grid, { target: { value: mode } });
      expect(screen.getByText('Adjacent S/D')).toHaveAttribute('aria-pressed', String(mode !== 'Square'));
    }
  });

  it('pans without editing, retains selection and recenters on Fit view', () => {
    const state = useProjectStore.getState();
    state.selectOptode(state.project.layouts[0]!.optodes[0]!.id);
    render(<LayoutEditor />);
    const before = useProjectStore.getState();
    const marker = () => canvas.group.mock.lastCall![0];
    const { x, y } = marker();
    backgroundGesture(20, 25, 73, -49);
    expect(marker()).toMatchObject({ x: x + 73, y: y - 49 });
    expect(marker().dragBoundFunc({ x: x + 74, y: y - 50 })).toEqual({ x: x + 73, y: y - 49 });
    expect(useProjectStore.getState()).toBe(before);
    fireEvent.click(screen.getByTitle('Fit view'));
    expect(marker()).toMatchObject({ x, y });
    backgroundGesture(20, 25);
    expect(useProjectStore.getState().selectedOptodeId).toBeNull();
  });

  it('fits the edited bounds after channel generation without shifting optodes', () => {
    const state = useProjectStore.getState();
    state.generateGrid(1, 1, 30);
    state.addOptode('detector', [30, 10]);
    const points = () => useProjectStore.getState().project.layouts[0]!.optodes.map(o => o.uvMm);
    const before = points();
    render(<LayoutEditor />);
    backgroundGesture(12, 12, 80, -55);
    fireEvent.click(screen.getByTitle('Zoom in'));
    canvas.group.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Solve Channel' }));
    const [a, b] = canvas.group.mock.calls.filter(([props]) => props.dragBoundFunc).slice(-2).map(([props]) => props);
    expect((a.x + b.x) / 2).toBe(198);
    expect((a.y + b.y) / 2).toBe(185);
    expect(screen.getByTitle('Fit view')).toHaveTextContent('100%');
    expect(points()).toEqual(before);
  });

  it('opens the channel input at its translated midpoint after a click', () => {
    const { container } = render(<LayoutEditor />);
    canvas.group.mockClear();
    backgroundGesture(20, 25, 37, -18);
    const channel = canvas.group.mock.calls.find(([props]) => props.onClick)![0];
    const label = channel.children.find((child: { props?: { text?: string } }) => child?.props?.text);
    act(() => channel.onClick({ evt: { button: 0 } }));
    const input = container.querySelector<HTMLInputElement>('.canvas-channel-input')!;
    expect(input).toHaveFocus();
    expect(input.value).toBe(label.props.text);
    expect(Number.parseFloat(input.style.left)).toBeCloseTo(label.props.x - 10);
    expect(Number.parseFloat(input.style.top)).toBeCloseTo(label.props.y - 4);
  });

  it('pans without opening actions and inserts at the clicked grid point', () => {
    render(<LayoutEditor />);
    expect(screen.queryByRole('group', { name: 'Optode actions' })).toBeNull();
    const before = useProjectStore.getState();
    backgroundGesture(20, 25, -62, 38);
    expect(useProjectStore.getState()).toBe(before);
    expect(screen.queryByRole('group', { name: 'Optode actions' })).toBeNull();
    backgroundGesture(198 - 62 + 20, 185 + 38, 1, 1);
    fireEvent.click(screen.getByRole('button', { name: 'Add Detector' }));
    const optodes = useProjectStore.getState().project.layouts[0]!.optodes;
    expect(optodes).toHaveLength(before.project.layouts[0]!.optodes.length + 1);
    expect(optodes.at(-1)!.uvMm).toEqual([10, 0]);
  });

  it('places and drags freely, then resumes square snapping', () => {
    render(<LayoutEditor />);
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }));
    const grid = screen.getByLabelText('Snap grid');
    fireEvent.change(grid, { target: { value: 'Free' } });
    backgroundGesture(201.5, 189.25);
    fireEvent.click(screen.getByRole('button', { name: 'Add Source' }));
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
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }));
    fireEvent.change(screen.getByLabelText('Snap grid'), { target: { value: mode } });
    backgroundGesture(25, 25, -731, 520);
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

  it('keeps zoom while adding optodes and caps both zoom controls at 600%', () => {
    render(<LayoutEditor />);
    const zoomIn = screen.getByTitle('Zoom in');
    fireEvent.click(zoomIn);
    act(() => useProjectStore.getState().addOptode('source', [7, 3]));
    expect(screen.getByTitle('Fit view')).toHaveTextContent('116%');
    for (let i = 0; i < 12; i++) fireEvent.click(zoomIn);
    expect(screen.getByTitle('Fit view')).toHaveTextContent('600%');
    const wheel = canvas.stage.mock.lastCall![0].onWheel;
    act(() => wheel({ evt: { preventDefault: vi.fn(), deltaY: -1 } }));
    expect(screen.getByTitle('Fit view')).toHaveTextContent('600%');
    fireEvent.click(screen.getByTitle('Fit view'));
    expect(screen.getByTitle('Fit view')).toHaveTextContent('100%');
  });

  it('keeps all LUMO labels on distinct half segments', () => {
    const { layout } = getBuiltinPatchPreset('lumo-single');
    const through = throughOptodes(layout);
    expect(through).toHaveLength(3);
    const fractions = channelLabelFractions(layout);
    for (const pair of through) expect(fractions.get(pair.id)).toBe(0.75);
    expect(layout.pairs.filter(pair => pair.shortChannel)).toHaveLength(9);
  });

  it.each([1, 2])('fits nearby markers and keeps the selected label visible at %i mm', pitch => {
    const state = useProjectStore.getState();
    state.generateGrid(2, 1, pitch);
    const project = useProjectStore.getState();
    const layout = project.project.layouts.find((item) => item.id === project.activeLayoutId)!;
    const [first, second] = layout.optodes;
    state.selectOptode(first!.id);
    render(<LayoutEditor />);
    const groups = canvas.group.mock.calls.filter(([props]) => props.draggable);
    const distance = Math.abs(groups[0]![0].x - groups[1]![0].x);
    const markers = canvas.circle.mock.calls.filter(([props]) => props.fill).slice(-2);
    expect(markers).toHaveLength(2);
    for (const [marker] of markers) {
      expect(2 * marker.radius + marker.strokeWidth).toBeLessThan(distance);
    }
    const labels = canvas.text.mock.calls.map(([props]) => props.text);
    expect(labels).toContain(first!.label);
    if (pitch === 1) expect(labels).not.toContain(second!.label);
    else expect(labels).toContain(second!.label);
    canvas.text.mockClear();
    act(() => state.moveOptode(second!.id, [30, 0]));
    expect(canvas.circle.mock.lastCall![0].radius).toBe(12.5);
    expect(canvas.text.mock.calls.map(([props]) => props.text)).toContain(second!.label);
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
