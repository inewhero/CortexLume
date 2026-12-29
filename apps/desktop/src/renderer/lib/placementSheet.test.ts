// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProjectStore } from '../store/projectStore';
import { planarLayout, printPatches } from './fieldDiagram';
import { placementSheet } from './placementSheet';
import { drawFieldViews } from './fieldViews';

vi.mock('./fieldViews', () => ({ drawFieldViews: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

function fixture() {
  const store = createProjectStore();
  const state = store.getState();
  state.placeLayout(state.activeLayoutId);
  state.placeLayout(state.activeLayoutId);
  const project = store.getState().project;
  project.instances[0]!.visible = false;
  return project;
}

describe('technician setup sheet', () => {
  it('keeps visible instance numbering, overrides and both rotation components', () => {
    const patches = printPatches(fixture());
    expect(patches.map((p) => p.number)).toEqual(['P02']);
    const patch = patches[0]!;
    patch.instance.rotationRad = Math.PI / 4;
    patch.instance.mappingRotationRad = Math.PI / 4;
    patch.instance.overrides = [{ optodeId: patch.layout.optodes[0]!.id, uvMm: [20, 10] }];
    const [x, y] = planarLayout(patch).optodes[0]!.uvMm;
    expect(x).toBeCloseTo(-10);
    expect(y).toBeCloseTo(-20);
  });

  it('prints the solved numbers, one row of five landmarks and no calibration table', () => {
    const project = fixture();
    printPatches(project)[0]!.layout.pairs[0]!.channelNumber = 127;
    Object.defineProperty(project, 'digitizerSessions', {
      get() {
        throw new Error('Do not query sessions');
      },
    });
    const fillText = vi.fn();
    const strokeRect = vi.fn();
    const noop = () => undefined;
    const ctx = new Proxy(
      { fillText, strokeRect, measureText: (s: string) => ({ width: s.length * 20 }) },
      { get: (o, k) => Reflect.get(o, k) ?? noop },
    ) as unknown as CanvasRenderingContext2D;
    const canvas: { getContext(type: '2d'): CanvasRenderingContext2D | null } = HTMLCanvasElement.prototype;
    vi.spyOn(canvas, 'getContext').mockReturnValue(ctx);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,test');
    expect(placementSheet(project)).toBe('test');
    expect(drawFieldViews).toHaveBeenCalledOnce();
    const labels = fillText.mock.calls.map((c) => c[0]);
    expect(labels).toEqual(
      expect.arrayContaining(['CortexLume Optode Design', 'A', 'P', 'L', 'R', '127', 'Comments']),
    );
    const points = fillText.mock.calls.filter((c) => ['Nz', 'Iz', 'LPA', 'RPA', 'Cz'].includes(c[0]));
    expect(points.map((c) => c[0])).toEqual(['Nz', 'Cz', 'Iz', 'LPA', 'RPA']);
    expect(strokeRect).toHaveBeenCalledTimes(4);
    expect(new Set(points.map((c) => c[2])).size).toBe(1);
    expect(labels.join(' ')).not.toMatch(/Digitizer|Atlas region|Scalp estimates/);
  });

  it('does not export an empty design', () => {
    expect(() => placementSheet(createProjectStore().getState().project)).toThrow('Show a patch');
  });
});
