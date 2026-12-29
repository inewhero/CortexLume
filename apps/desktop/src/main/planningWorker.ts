import { parentPort, workerData } from 'node:worker_threads';
import { FunctionalTargetMapSchema, type FunctionalTargetMap, type PlanningStage } from '@cortexlume/contracts';
import { loadHeadModelFromAssets, planTargetPlacement, validatePlannerPatchSpecs, type PlannerPatchSpec } from '@cortexlume/core/node';
import { buildPlannedProject, generateLayoutPlan, loadTargetProfile } from './planningService';
import type { PlanningJob, PlanningMessage } from './automaticPlanning';

const port = parentPort!;
const send = (message: PlanningMessage) => port.postMessage(message);
const onProgress = (stage: PlanningStage) => send({ type: 'progress', stage });

// Target resolution and each candidate reduction run sequentially on the main
// process's existing science client, with only one outstanding reply at a time.
function scienceRequest(pathname: string, payload?: unknown): Promise<unknown> {
  return new Promise((resolve) => {
    port.once('message', resolve);
    send({ type: 'science', pathname, payload });
  });
}

function describeTarget({ target, provenance }: FunctionalTargetMap) {
  switch (provenance.sourceKind) {
    case 'neurosynth-quick': return { kind: 'quick-target', id: target.id };
    case 'harvard-oxford-region': return { kind: 'harvard-oxford-region', label: target.label };
    case 'nifti-import': return { kind: 'nifti', declaredSpace: provenance.sourceSpace,
      path: provenance.fileName?.split(/[\\/]/).pop() ?? '', sha256: provenance.mapSha256 };
    case 'mni-point': return { kind: 'mni-point', rasMm: provenance.validation?.requestedRasMm, label: target.label };
  }
}

async function run(job: PlanningJob) {
  const { request } = job;
  const patches = request.patches as PlannerPatchSpec[];
  validatePlannerPatchSpecs(patches);
  onProgress('target');
  const target = 'kind' in request.target
    ? FunctionalTargetMapSchema.parse(await scienceRequest('/v1/atlas/cortical-region-target', { label: request.target.label }))
    : request.target;
  const assets = await loadHeadModelFromAssets(job.templateRoot);
  if (request.occupied) {
    onProgress('search');
    const result = planTargetPlacement(assets.headModel, { ...request, target, patches }, request.occupied);
    send({ type: 'complete', result });
    return;
  }
  const profile = await loadTargetProfile(assets, target, scienceRequest);
  const plan = await generateLayoutPlan(assets, target, profile,
    'kind' in request.target ? request.target : describeTarget(target),
    { ...request, patches }, { scienceRequest, onProgress });
  onProgress('projects');
  const name = `${target.target.label.trim().slice(0, 120) || 'CortexLume'} Auto Design`;
  const projects = await Promise.all(plan.candidates.map((candidate) =>
    buildPlannedProject(assets, plan, candidate, job, name)));
  send({ type: 'complete', result: { projects, recommendedCandidateId: plan.recommendedCandidateId } });
}

void run(workerData).catch((error) => {
  send({ type: 'failed', reason: error instanceof Error ? error.message : String(error) });
});
