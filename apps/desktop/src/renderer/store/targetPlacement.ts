import { create } from 'zustand';
import type { LayoutDefinition, PlanningStage } from '@cortexlume/contracts';
import { findLayoutOverlaps } from '../lib/geometry';
import { resolveLibraryEntry, useProjectStore } from './projectStore';

export const usePlacement = create<{ job: symbol | null; stage: PlanningStage }>(() => ({
  job: null, stage: 'target',
}));

export function cancelPlacement() {
  if (!usePlacement.getState().job) return;
  usePlacement.setState({ job: null });
  void window.cortexlume.planning.cancel().catch(() => {});
}

// One entry point for the live editor, library buttons and drag-and-drop.
export async function placeIn3D(input: string | LayoutDefinition) {
  if (usePlacement.getState().job) return;
  const state = useProjectStore.getState();
  const layout = typeof input === 'string'
    ? resolveLibraryEntry(state.library, input)?.layout ?? state.project.layouts.find(item => item.id === input)
    : input;
  if (!layout) return;
  const target = state.functionalTarget;
  if (!target) return state.placeLayout(input);
  if (!layout.pairs.length) {
    state.setToast('Generate channels before placing a patch on a target.');
    return;
  }

  const job = Symbol();
  usePlacement.setState({ job, stage: 'target' });
  const current = () => usePlacement.getState().job === job;
  const { project } = state;
  const settings = project.projectionSettings;
  const long = layout.pairs.filter(pair => !pair.shortChannel).map(pair => pair.nominalDistanceMm);
  const api = window.cortexlume.planning;
  const stop = api.onProgress(stage => { if (current()) usePlacement.setState({ stage }); });
  const unsubscribe = useProjectStore.subscribe(next => {
    if (current() && (next.project !== project || next.library !== state.library)) cancelPlacement();
  });
  try {
    const result = await api.generate({
      target, patches: [{ layout }],
      longChannelRangeMm: [Math.max(5, Math.min(25, ...long)), Math.min(80, Math.max(40, ...long))],
      optodeRadiusMm: settings.optodeRadiusMm ?? 3.6,
      transmissionDepthMm: Math.max(5, settings.defaultDepthMm ?? 25),
      seed: 'cortexlume',
    });
    if (!result || !current()) return;
    const existing = project.instances.filter(item => item.visible !== false);
    const ranked = result.projects[0]?.planning?.candidates ?? [];
    for (const candidate of [...ranked].sort((a, b) => a.rank - b.rank)) {
      if (!candidate.accepted) continue;
      const plan = result.projects.find(item => item.planning?.selectedCandidateId === candidate.stableId);
      const pose = plan?.instances[0];
      if (!pose || !plan) continue;
      if (existing.length) {
        const overlaps = findLayoutOverlaps([...project.layouts, ...plan.layouts], [...existing, pose]);
        if (overlaps.some(pair => pair.a === pose.id || pair.b === pose.id)) continue;
      }
      unsubscribe();
      return state.placeLayout(input, pose.anchorRasMm, pose.rotationRad);
    }
    state.setToast('No free placement on this target. Move a patch or clear the target.');
  } catch {
    if (current()) state.setToast('Target placement failed. Check channels or clear the target to place manually.');
  } finally {
    stop();
    unsubscribe();
    if (current()) usePlacement.setState({ job: null });
  }
}
