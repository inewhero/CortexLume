// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createProjectStore } from '../store/projectStore';
import { directionBoxes, planarLayout, printPatches } from './fieldDiagram';
import { placementSheet } from './placementSheet';
import { drawFieldViews } from './fieldViews';
import { clearSurfaceProjectors, registerSurfaceProjectors, tangentBasis, add3, scale3 } from './geometry';

vi.mock('./fieldViews', () => ({ drawFieldViews: vi.fn() }));
beforeEach(() => {
  registerSurfaceProjectors({
    verified: true,
    source: 'test tangent plane',
    scalp: (p) => p,
    scalpSphereCenter: (p) => p,
    cortex: (p) => p,
    scalpOffset(anchor, angle, [x, y]) {
      const { u, v } = tangentBasis(anchor, angle);
      return add3(anchor, add3(scale3(u, x), scale3(v, y)));
    },
  });
});
afterEach(() => {
  clearSurfaceProjectors();
  vi.restoreAllMocks();
});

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
    const project = fixture();
    const patches = printPatches(project);
    expect(patches.map((p) => p.number)).toEqual(['P02']);
    const patch = patches[0]!;
    patch.instance.anchorRasMm = [0, 0, 100];
    patch.instance.rotationRad = Math.PI / 4;
    patch.instance.mappingRotationRad = Math.PI / 4;
    patch.instance.overrides = [{ optodeId: patch.layout.optodes[0]!.id, uvMm: [20, 10] }];
    const rotated = printPatches(project)[0]!;
    const delta = rotated.points[0]!.point.clone().sub(rotated.anchor);
    expect(delta.x).toBeCloseTo(-10);
    expect(delta.z).toBeCloseTo(-20);
    const [x, y] = planarLayout(rotated).optodes[0]!.uvMm;
    expect(x).toBeCloseTo(-10);
    // The focus axis tilts 12 mm anterior over 112 mm superior.
    expect(y).toBeCloseTo((-20 * 112) / Math.hypot(112, 12));
  });

  it.each([
    [-70, -45, 36],
    [65, -55, 42],
    [0, 0, 100],
    [10, 90, 30],
  ])('matches the camera at %i,%i,%i without mirroring measured contacts', (x, y, z) => {
    const project = fixture();
    const instance = project.instances[1]!;
    instance.anchorRasMm = [x, y, z];
    instance.rotationRad = 0.64;
    const layout = project.layouts.find((l) => l.id === instance.definitionId)!;
    const { u, v } = tangentBasis(instance.anchorRasMm, 0);
    instance.digitizerPositions = [
      {
        optodeId: layout.optodes[0]!.id,
        digitizerPointId: 'measured',
        scalpRasMm: add3(instance.anchorRasMm, add3(scale3(u, -11), scale3(v, 7))),
      },
    ];
    const patch = printPatches(project)[0]!;
    const diagram = planarLayout(patch);
    const camera = patch.camera.clone();
    const expected = patch.points[0]!.point.clone().applyMatrix4(camera.matrixWorldInverse);
    expect(diagram.optodes[0]!.uvMm[0]).toBeCloseTo(expected.x);
    expect(diagram.optodes[0]!.uvMm[1]).toBeCloseTo(-expected.y);
    camera.left = -70;
    camera.right = 70;
    camera.top = 85;
    camera.bottom = -85;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    for (const [i, o] of patch.points.entries()) {
      const point = o.point.clone().project(camera);
      expect(diagram.optodes[i]!.uvMm[0]).toBeCloseTo(point.x * 70);
      expect(diagram.optodes[i]!.uvMm[1]).toBeCloseTo(-point.y * 85);
    }
  });

  it.each([
    [-70, -45, 36, -1, 1],
    [65, -55, 42, 1, 1],
    [-40, 75, 40, -1, -1],
    [40, 75, 40, 1, -1],
  ])('keeps focus upright and projects anatomical bearings for %i,%i,%i', (x, y, z, anteriorX, rightX) => {
    const project = fixture();
    project.instances[1]!.anchorRasMm = [x, y, z];
    const patch = printPatches(project)[0]!;
    expect(patch.camera.up.toArray()).toEqual([0, 1, 0]);
    const boxes = directionBoxes(patch.camera, 0, 0, 300, 320, 30);
    const [a, p, l, r] = boxes;
    expect(Math.sign(a!.x)).toBe(anteriorX);
    expect(Math.sign(a!.y)).toBe(-rightX);
    expect(p!.x).toBeCloseTo(-a!.x);
    expect(p!.y).toBeCloseTo(-a!.y);
    expect(l!.x).toBeCloseTo(-r!.x);
    expect(l!.y).toBeCloseTo(-r!.y);
    expect(Math.sign(r!.x)).toBe(rightX);
    project.instances[1]!.mappingRotationRad = 1.5;
    expect(directionBoxes(printPatches(project)[0]!.camera, 0, 0, 300, 320, 30)).toEqual(boxes);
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
