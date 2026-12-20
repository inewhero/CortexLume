import { useEffect, useRef, useState } from 'react';
import type { AutomaticPlanningResult, CortexLumeProject, FunctionalTargetMap, PlanningStage } from '@cortexlume/contracts';
import type { AutoDesignConfig } from '../components/AutoDesign';
import { confirmProjectTransition } from '../lib/unsavedChanges';
import { loadQuickTarget } from '../lib/quickTarget';
import { createProjectStore, useProjectStore } from './projectStore';

const stages: Record<PlanningStage, number> = { target: 0.1, search: 0.25, coverage: 0.7, projects: 0.9 };
type Snapshot = ReturnType<typeof useProjectStore.getState>;

export function usePlanningWorkspace() {
  const [preview] = useState(createProjectStore);
  const [auto, setAuto] = useState(false);
  const [target, setTarget] = useState<FunctionalTargetMap | null>(null);
  const [regions, setRegions] = useState<string[]>([]);
  const [result, setResult] = useState<AutomaticPlanningResult | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [undo, setUndo] = useState<{ before: Snapshot; applied: CortexLumeProject; baseline: string } | null>(null);
  const project = useProjectStore(s => s.project);
  const baseline = useProjectStore(s => s.persistedProjectSnapshot);
  const request = useRef(0);
  const regionRequest = useRef(0);
  const base = useRef(preview.getState().project);
  const running = progress !== null;

  useEffect(() => {
    if (!auto) return;
    let active = true;
    void window.cortexlume.planning.regions().then(labels => {
      if (active) setRegions(labels);
    }).catch(() => { if (active) setError('Atlas unavailable'); });
    return () => { active = false; };
  }, [auto]);

  useEffect(() => {
    if (undo && (project !== undo.applied || baseline !== undo.baseline)) setUndo(null);
  }, [project, baseline, undo]);

  function reset() {
    request.current++;
    if (running) void window.cortexlume.planning.cancel().catch(() => {});
    setProgress(null);
    setResult(null);
    setSelectedId(null);
    setError('');
    preview.getState().loadProject(base.current);
  }

  function showTarget(map: FunctionalTargetMap | null) {
    base.current = { ...base.current, functionalTarget: map, surfaceOverlay: map ? 'functional-target' : 'none' };
    reset();
  }

  function functional(map: FunctionalTargetMap | null) {
    regionRequest.current++;
    setTarget(map);
    showTarget(map);
  }

  async function quickTarget(id: string) {
    const token = ++regionRequest.current;
    const map = await loadQuickTarget(id);
    if (token === regionRequest.current) functional(map);
  }

  async function region(label: string | null) {
    const token = ++regionRequest.current;
    showTarget(label === null ? target : null);
    if (!label) return;
    try {
      const map = await window.cortexlume.planning.regionTarget(label);
      if (token === regionRequest.current) showTarget(map);
    } catch {
      if (token === regionRequest.current) setError('Could not load region');
    }
  }

  function enter() {
    const state = useProjectStore.getState();
    preview.setState({ anatomyAppearance: state.anatomyAppearance, anatomyVisibility: state.anatomyVisibility });
    base.current = { ...state.project, instances: [], layouts: [], digitizerSessions: [], verifiedResults: [], planning: null, coverageRegion: null };
    functional(state.functionalTarget);
    setAuto(true);
  }

  function leave() {
    regionRequest.current++;
    reset();
    setAuto(false);
  }

  function select(id: string, source = result) {
    const candidate = source?.projects.find(item => item.planning?.selectedCandidateId === id);
    if (!candidate) return;
    preview.getState().loadProject(candidate);
    setSelectedId(id);
  }

  async function generate(config: AutoDesignConfig) {
    const input = config.target ?? target;
    if (!input || running) return;
    regionRequest.current++;
    reset();
    const token = request.current;
    setProgress(0);
    const api = window.cortexlume.planning;
    const unsubscribe = api.onProgress(stage => {
      if (token === request.current) setProgress(stages[stage]);
    });
    try {
      const next = await api.generate({ ...config, target: input });
      if (!next || token !== request.current) return;
      setResult(next);
      select(next.recommendedCandidateId, next);
    } catch {
      if (token === request.current) setError('Planning failed. Check target and patch constraints.');
    } finally {
      unsubscribe();
      if (token === request.current) setProgress(null);
    }
  }

  useEffect(() => {
    if (!result) return;
    const keyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey ||
        (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable]'))) return;
      const choice = result.projects[0]?.planning?.candidates.find(c => String(c.rank) === event.key);
      if (choice) select(choice.stableId, result);
    };
    window.addEventListener('keydown', keyDown);
    return () => window.removeEventListener('keydown', keyDown);
  }, [result]);

  async function apply(replace = false) {
    const candidate = result?.projects.find(item => item.planning?.selectedCandidateId === selectedId);
    if (!candidate?.planning?.candidates.some(c => c.stableId === selectedId && c.accepted)) return;
    const token = request.current;
    try {
      if (!replace && !await confirmProjectTransition()) return;
      if (token !== request.current) return;
      const before = useProjectStore.getState();
      const original = before.project;
      if (replace && original.digitizerSessions.length) return;
      before.loadProject({
        ...candidate, deviceProfile: original.deviceProfile, bidsSettings: original.bidsSettings,
        ...(replace ? { id: original.id, name: original.name, createdAt: original.createdAt } : {}),
      });
      const persistedProjectSnapshot = replace ? before.persistedProjectSnapshot : '';
      useProjectStore.setState({
        projectPath: replace ? before.projectPath : null, persistedProjectSnapshot,
        anatomyVisibility: preview.getState().anatomyVisibility,
        anatomyAppearance: preview.getState().anatomyAppearance,
      });
      setUndo({ before, applied: useProjectStore.getState().project, baseline: persistedProjectSnapshot });
      leave();
    } catch { setError('Could not apply plan'); }
  }

  return {
    auto, enter, leave, reset, preview, target, functional, quickTarget, region, regions, generate, select, apply,
    progress, running, result, selectedId, error,
    canReplace: !project.digitizerSessions.length,
    undo: undo && undo.applied === project && baseline === undo.baseline ? () => {
      useProjectStore.setState(undo.before, true);
      setUndo(null);
    } : null,
  };
}
