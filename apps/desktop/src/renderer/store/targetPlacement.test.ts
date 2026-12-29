// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { FunctionalTargetMap } from '@cortexlume/contracts';
import { findLayoutOverlaps } from '../lib/geometry';
import { useProjectStore } from './projectStore';
import { cancelPlacement, placeIn3D, usePlacement } from './targetPlacement';

vi.mock('../lib/geometry', () => ({ findLayoutOverlaps: vi.fn(() => []) }));
const generate = vi.fn();
const cancel = vi.fn(async () => {});
const state = useProjectStore.getState;
const current = () => state().project.layouts.find(l => l.id === state().activeLayoutId)!;
const map = { target: { label: 'Visual' } } as FunctionalTargetMap;
const candidates = ['first', 'second', 'third'].map((stableId, i) => ({ stableId, rank: i + 1, accepted: i < 2 }));
const result = {
  recommendedCandidateId: 'first',
  projects: candidates.map(({ stableId }, i) => ({
    planning: { selectedCandidateId: stableId, candidates },
    layouts: [],
    instances: [{ id: stableId, anchorRasMm: [i, 72, 15], rotationRad: 1.2 }],
  })).reverse(),
};

beforeEach(() => {
  vi.clearAllMocks();
  state().newProject();
  generate.mockResolvedValue(result);
  Object.defineProperty(window, 'cortexlume', { configurable: true, value: {
    planning: { generate, cancel, onProgress: () => () => {} },
  } });
});

it('keeps untargeted placement immediate and uses the live geometry instead of its library snapshot', async () => {
  state().moveOptode(current().optodes[0]!.id, [13, 17]);
  const layout = current();
  await placeIn3D(layout);
  expect(generate).not.toHaveBeenCalled();
  expect(state().project.instances[0]!.anchorRasMm).toEqual([-55, -8, 70]);
  expect(state().project.layouts.at(-1)!.optodes).toEqual(layout.optodes);
});

it('waits for placement before planning and copies only the best pose into the current project', async () => {
  state().setFunctionalTarget(map);
  const before = state().project;
  expect(generate).not.toHaveBeenCalled();
  const layout = current();
  await placeIn3D(layout);
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({ target: map, patches: [{ layout }] }));
  expect(state().project.id).toBe(before.id);
  expect(state().project.instances).toHaveLength(1);
  expect(state().project.instances[0]).toMatchObject({ anchorRasMm: [0, 72, 15], rotationRad: 1.2 });
  expect(state().project.layouts.at(-1)!.pairs).toEqual(layout.pairs);
});

it('skips an overlapping candidate and never repositions existing patches', async () => {
  state().placeLayout(current());
  const first = state().project.instances[0]!;
  state().setFunctionalTarget(map);
  vi.mocked(findLayoutOverlaps).mockReturnValueOnce([{ a: first.id, b: 'first', minimumDistanceMm: 0 }]);
  await placeIn3D(current().id);
  expect(state().project.instances[0]).toEqual(first);
  expect(state().toast).toContain('candidate #2');
  expect(state().project.instances[1]!.anchorRasMm).toEqual([1, 72, 15]);
});

it('does not add a patch when the project changes or placement is cancelled', async () => {
  state().setFunctionalTarget(map);
  const pending = placeIn3D(current());
  state().setFunctionalTarget(null);
  await pending;
  state().setFunctionalTarget(map);
  const second = placeIn3D(current());
  cancelPlacement();
  await second;
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(usePlacement.getState().job).toBeNull();
  expect(state().project.instances).toHaveLength(0);
});

it('reserves hidden patches except superseded calibration originals and reports adjustments', async () => {
  state().placeLayout(current());
  const project = state().project;
  const original = { ...project.instances[0]!, visible: false };
  const manual = { ...original, id: 'manual' };
  const measured = { ...original, id: 'measured', derivedFromInstanceId: original.id, digitizerSessionId: 'session' };
  useProjectStore.setState({ project: { ...project, instances: [original, manual, measured] } });
  state().setFunctionalTarget(map);
  generate.mockResolvedValueOnce({ projects: [], placement: {
    anchorRasMm: [4, 72, 15], rotationRad: 0, rank: 1, adjusted: true,
  } });
  await placeIn3D(current());
  expect(generate.mock.calls[0]![0].occupied.map((item: { instance: typeof manual }) => item.instance))
    .toEqual([manual, measured]);
  expect(state().toast).toContain('Non-optimal');
  expect(state().project.instances.at(-1)?.anchorRasMm).toEqual([4, 72, 15]);
});

it('leaves the project unchanged if no safe position remains', async () => {
  state().setFunctionalTarget(map);
  const before = state().project;
  generate.mockResolvedValueOnce({ projects: [], placement: null });
  await placeIn3D(current());
  expect(state().project).toBe(before);
  expect(state().toast).toContain('No free placement');
});
