// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AutomaticPlanningRequestSchema, type AutomaticPlanningResult, type CortexLumeProject } from '@cortexlume/contracts';
import { useProjectStore } from './projectStore';
import { usePlanningWorkspace } from './usePlanningWorkspace';

const config = { ...AutomaticPlanningRequestSchema.parse({
  patches: [{}], target: { kind: 'harvard-oxford-region', label: 'Left Precentral Gyrus' },
}), target: { kind: 'harvard-oxford-region' as const, label: 'Left Precentral Gyrus' } };
const generate = vi.fn();
const cancel = vi.fn(async () => {});
const confirmUnsavedChanges = vi.fn();

function candidates(): AutomaticPlanningResult {
  const ids = ['one', 'two', 'three'];
  return {
    recommendedCandidateId: 'one',
    projects: ids.map(id => ({
      ...useProjectStore.getState().project, name: id,
      planning: { selectedCandidateId: id, candidates: ids.map((stableId, i) => ({
        stableId, rank: i + 1, accepted: i < 2,
      })) },
    } as unknown as CortexLumeProject)),
  };
}

beforeEach(() => {
  useProjectStore.getState().newProject();
  useProjectStore.getState().setProjectPath('original.cortexlume');
  generate.mockReset().mockResolvedValue(candidates());
  Object.defineProperty(window, 'cortexlume', { configurable: true, value: {
    planning: { generate, cancel, regions: async () => [], onProgress: () => () => {} },
    project: { confirmUnsavedChanges },
  } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('previews in isolation and restores the original project, path and dirty state on undo', async () => {
  const original = useProjectStore.getState();
  const { result } = renderHook(usePlanningWorkspace);
  await act(async () => result.current.enter());
  await act(async () => result.current.generate(config));
  expect(result.current.preview.getState().project.name).toBe('one');
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' })));
  expect(result.current.preview.getState().project.name).toBe('two');
  expect(useProjectStore.getState()).toBe(original);
  await act(async () => result.current.apply());
  expect(useProjectStore.getState().project.name).toBe('two');
  expect(useProjectStore.getState().projectPath).toBeNull();
  expect(useProjectStore.getState().isProjectDirty()).toBe(true);
  act(() => result.current.undo!());
  expect(useProjectStore.getState()).toBe(original);
});

it('keeps the current identity only for explicit replacement and invalidates undo on save', async () => {
  const original = useProjectStore.getState();
  const { result } = renderHook(usePlanningWorkspace);
  await act(async () => result.current.enter());
  await act(async () => result.current.generate(config));
  await act(async () => result.current.apply(true));
  const current = useProjectStore.getState();
  expect(current.project.name).toBe(original.project.name);
  expect(current.projectPath).toBe(original.projectPath);
  expect(current.project.planning?.selectedCandidateId).toBe('one');
  expect(current.isProjectDirty()).toBe(true);
  expect(result.current.undo).not.toBeNull();
  act(() => current.markProjectSaved(current.project, current.projectPath!));
  expect(result.current.undo).toBeNull();
});

it('ignores late results after cancellation and input changes', async () => {
  let resolve!: (value: AutomaticPlanningResult) => void;
  generate.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const { result } = renderHook(usePlanningWorkspace);
  await act(async () => result.current.enter());
  act(() => { void result.current.generate(config); });
  act(() => result.current.reset());
  expect(cancel).toHaveBeenCalledOnce();
  await act(async () => resolve(candidates()));
  expect(result.current.result).toBeNull();
  expect(result.current.running).toBe(false);
});

it('blocks rejected candidates and respects the unsaved project prompt', async () => {
  useProjectStore.getState().setProjectName('pending edits');
  const { result } = renderHook(usePlanningWorkspace);
  await act(async () => result.current.enter());
  await act(async () => result.current.generate(config));
  act(() => result.current.select('three'));
  await act(async () => result.current.apply());
  expect(confirmUnsavedChanges).not.toHaveBeenCalled();
  act(() => result.current.select('two'));
  confirmUnsavedChanges.mockResolvedValueOnce('cancel');
  await act(async () => result.current.apply());
  expect(confirmUnsavedChanges).toHaveBeenCalledOnce();
  expect(result.current.auto).toBe(true);
  expect(useProjectStore.getState().project.name).toBe('pending edits');
});
