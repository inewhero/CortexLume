import { create } from 'zustand';
import type { LayoutDefinition, PlanningStage, Vec3 } from '@cortexlume/contracts';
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
    // A hidden original replaced by calibration is history. Manually hidden
    // patches still occupy space and must remain safe when shown again.
    const replaced = new Set(project.instances.filter(item => item.digitizerSessionId)
      .map(item => item.derivedFromInstanceId));
    const existing = project.instances.filter(item => item.visible !== false || !replaced.has(item.id));
    const occupied = existing.map(instance => {
      const definition = project.layouts.find(item => item.id === instance.definitionId);
      if (!definition) throw new Error('Missing patch definition');
      return { layout: definition, instance };
    });
    const result = await api.generate({
      occupied,
      target, patches: [{ layout }],
      longChannelRangeMm: [Math.max(5, Math.min(25, ...long)), Math.min(80, Math.max(40, ...long))],
      optodeRadiusMm: settings.optodeRadiusMm ?? 3.6,
      transmissionDepthMm: Math.min(40, Math.max(5, settings.defaultDepthMm ?? 25)),
      seed: 'cortexlume',
    });
    if (!result || !current()) return;
    const place = (pose: { anchorRasMm: Vec3; rotationRad: number }, rank: number, adjusted: boolean) => {
      unsubscribe();
      const id = state.placeLayout(input, pose.anchorRasMm, pose.rotationRad);
      if (id && (adjusted || rank > 1)) {
        state.setToast(`Non-optimal placement: ${adjusted ? 'adjusted' : 'used'} candidate #${rank} to avoid overlap.`);
      }
      return id;
    };
    if (result.placement) return place(result.placement, result.placement.rank, result.placement.adjusted);
    // Also accept full planning previews from older workers.
    const ranked = result.projects[0]?.planning?.candidates ?? [];
    for (const candidate of [...ranked].sort((a, b) => a.rank - b.rank)) {
      if (!candidate.accepted) continue;
      const plan = result.projects.find(item => item.planning?.selectedCandidateId === candidate.stableId);
      const pose = plan?.instances[0];
      if (!pose || !plan) continue;
      if (existing.length) {
        const preview = { ...pose, definitionId: 'preview-layout' };
        const overlaps = findLayoutOverlaps([...project.layouts, { ...layout, id: preview.definitionId }],
          [...existing, preview], Math.max(12, 2 * settings.optodeRadiusMm));
        if (overlaps.some(pair => pair.a === pose.id || pair.b === pose.id)) continue;
      }
      return place(pose, candidate.rank, false);
    }
    state.setToast('No free placement on this target. Move a patch or clear the target.');
  } catch (error) {
    if (!current()) return;
    const reason = error instanceof Error ? error.message : String(error);
    state.setToast(/cranial scalp|valid placement|distinct scalp/.test(reason)
      ? 'No supported fit near this target. Try a smaller patch or check channel spacing.'
      : /channel/.test(reason) ? 'Check source and detector channels before placing this patch.'
      : 'Could not verify a safe target position. Check the head model and target, then retry.');
  } finally {
    stop();
    unsubscribe();
    if (current()) usePlacement.setState({ job: null });
  }
}
