import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  AnatomicalCoverageRequestSchema, CortexLumeProjectSchema, PlanningAnatomicalProfileSchema,
  type AgentPlanningRecord, type AnatomicalCoverageRequest, type CortexLumeProject,
  type FunctionalTargetMap, type PlanningAnatomicalProfile, type ProjectionResult, type Vec3,
} from '@cortexlume/contracts';
import {
  channelSensitivityProjection, DEFAULT_ADAPTIVE_KERNEL_SUPPORT_RADIUS_MM, deterministicUuid,
  distance3, planLayouts, summarizeTargetSurfaceComponents,
  type LoadedHeadModel, type PlannerCandidate, type PlannerPatchSpec,
} from '@cortexlume/core/node';
import { sha256Bytes } from '@cortexlume/project-io';

export type PlanningScienceRequest = (pathname: string, payload?: unknown) => Promise<unknown>;
export type PlanningStage = 'target' | 'search' | 'coverage' | 'projects';

interface PlanningSettings {
  patches: PlannerPatchSpec[];
  longChannelRangeMm: [number, number];
  optodeRadiusMm: number;
  transmissionDepthMm: number;
  seed: string;
}

export interface LayoutPlan {
  planId: string;
  requestHash: string;
  canonicalRequest: Record<string, unknown>;
  seed: string;
  target: FunctionalTargetMap;
  candidates: PlannerCandidate[];
  recommendedCandidateId: string;
  sourceProject: CortexLumeProject | null;
  sourceProjectSha256: string | null;
  plannedAt: string;
  optodeRadiusMm: number;
  transmissionDepthMm: number;
  targetAnatomy: PlanningAnatomicalProfile;
  guidance: {
    targetSurfaceComponentCount: number;
    significantTargetComponentCount: number;
    significantTargetRegionCount: number;
    requestedPatchCount: number;
    recommendedPatchCount: number;
    flags: string[];
  };
}

export function canonical(value: unknown): string {
  const normalize = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(normalize);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, normalize(child)]));
    return item;
  };
  return JSON.stringify(normalize(value));
}

export function sha256Text(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function defaultDevice() {
  return {
    manufacturer: 'Shimadzu', model: 'LABNIRS', wavelengthsNm: [780, 805, 830],
    measurementType: 'NIRSCWAMPLITUDE' as const, units: 'V', sourceType: 'LASER', detectorType: 'PMT', samplingFrequencyHz: null,
  };
}

const PLANNING_COVERAGE_SETTINGS = {
  kernelSigmaMm: 12,
  supportRadiusMm: DEFAULT_ADAPTIVE_KERNEL_SUPPORT_RADIUS_MM,
  minimumAtlasMembership: 0.05,
} as const;

function buildCandidateCoverageRequest(
  head: LoadedHeadModel['headModel'],
  candidate: PlannerCandidate,
  radiusMm: number,
  depthMm: number,
): AnatomicalCoverageRequest {
  const channels = candidate.instances.flatMap((instance, index) => {
    const layout = candidate.layouts[index]!;
    const positions = head.fittedOptodePositions(layout, instance);
    return layout.pairs.flatMap((pair) => {
      const source = positions.get(pair.sourceId);
      const detector = positions.get(pair.detectorId);
      if (!source || !detector) return [];
      const projection = channelSensitivityProjection(head, source, detector, radiusMm, depthMm,
        instance.pairDepthOverridesMm?.[pair.id], PLANNING_COVERAGE_SETTINGS);
      return [{
        instanceId: instance.id,
        pairId: pair.id,
        ...(pair.channelNumber == null ? {} : { channelNumber: pair.channelNumber }),
        pointsRasMm: projection.points,
        sensitivityKernel: projection.kernel,
      }];
    });
  }).sort((left, right) => `${left.instanceId}:${left.pairId}`.localeCompare(`${right.instanceId}:${right.pairId}`));
  return AnatomicalCoverageRequestSchema.parse({ channels, settings: PLANNING_COVERAGE_SETTINGS });
}

function anatomicalProfileOverlap(target: PlanningAnatomicalProfile, candidate: PlanningAnatomicalProfile): number {
  const candidateMass = new Map(candidate.regions.map((region) => [`${region.atlasId}\0${region.labelEn}`, region.massFraction]));
  return target.regions.reduce((sum, region) => (
    sum + Math.min(region.massFraction, candidateMass.get(`${region.atlasId}\0${region.labelEn}`) ?? 0)
  ), 0);
}

export function rerankEnrichedCandidates(candidates: PlannerCandidate[]): void {
  candidates.sort((left, right) => {
    if (left.summary.accepted !== right.summary.accepted) return left.summary.accepted ? -1 : 1;
    const lm = left.summary.metrics;
    const rm = right.summary.metrics;
    const nominalDifference = rm.nominalTargetMassCoverage - lm.nominalTargetMassCoverage;
    if (Math.abs(nominalDifference) > 0.005) return nominalDifference;
    return (rm.balancedTargetCoverage ?? 0) - (lm.balancedTargetCoverage ?? 0)
      || (rm.cranialRobustPassFraction ?? 0) - (lm.cranialRobustPassFraction ?? 0)
      || rm.robustP10TargetMassCoverage - lm.robustP10TargetMassCoverage
      || rm.robustWorstTargetMassCoverage - lm.robustWorstTargetMassCoverage
      || (rm.anatomicalTargetAlignment ?? 0) - (lm.anatomicalTargetAlignment ?? 0)
      || (lm.maximumScalpCortexGapMm ?? Number.POSITIVE_INFINITY) - (rm.maximumScalpCortexGapMm ?? Number.POSITIVE_INFINITY)
      || rm.minimumOptodeClearanceMm - lm.minimumOptodeClearanceMm
      || lm.meanSpacingDistortionMm - rm.meanSpacingDistortionMm
      || left.summary.stableId.localeCompare(right.summary.stableId);
  });
  candidates.forEach((candidate, index) => { candidate.summary.rank = index + 1; });
}

function buildProjectionResults(head: LoadedHeadModel['headModel'], candidate: PlannerCandidate, radiusMm: number, depthMm: number): ProjectionResult[] {
  const results: ProjectionResult[] = [];
  candidate.instances.forEach((instance, index) => {
    const layout = candidate.layouts[index]!;
    const contacts = head.fittedOptodePositions(layout, instance);
    const scalpCenters = new Map<string, Vec3>();
    const displayCenters = new Map<string, Vec3>();
    for (const optode of layout.optodes) {
      const contact = contacts.get(optode.id)!;
      const scalp = head.projectScalpSphereCenter(contact, radiusMm);
      const display = head.projectCortex(contact, radiusMm);
      scalpCenters.set(optode.id, scalp); displayCenters.set(optode.id, display);
      results.push({
        instanceId: instance.id, subjectKind: 'optode', subjectId: optode.id,
        scalpRasMm: scalp, displayRasMm: display, corticalRasMm: head.projectCorticalContact(contact), depthTargetRasMm: null,
        underlyingCorticalRegions: [], deepTargetStructures: [], tissueAtTarget: null,
        claimLevel: 'geometric', status: 'verified', qcFlags: ['surface_model_verified', 'atlas_lookup_pending'],
      });
    }
    for (const pair of layout.pairs) {
      const source = contacts.get(pair.sourceId)!; const detector = contacts.get(pair.detectorId)!;
      const sourceScalp = scalpCenters.get(pair.sourceId)!; const detectorScalp = scalpCenters.get(pair.detectorId)!;
      const sourceDisplay = displayCenters.get(pair.sourceId)!; const detectorDisplay = displayCenters.get(pair.detectorId)!;
      const midpoint = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const spacingError = Math.abs(distance3(sourceScalp, detectorScalp) - pair.nominalDistanceMm);
      const sensitivity = channelSensitivityProjection(head, source, detector, radiusMm, depthMm, instance.pairDepthOverridesMm?.[pair.id]);
      results.push({
        instanceId: instance.id, subjectKind: 'pair', subjectId: pair.id,
        scalpRasMm: midpoint(sourceScalp, detectorScalp), displayRasMm: midpoint(sourceDisplay, detectorDisplay),
        corticalRasMm: sensitivity.corticalContact, depthTargetRasMm: sensitivity.target,
        underlyingCorticalRegions: [], deepTargetStructures: [], tissueAtTarget: null,
        claimLevel: 'geometric', status: 'verified', qcFlags: spacingError > 5 ? ['surface_model_verified', 'distance_distortion_gt_5mm', 'atlas_lookup_pending'] : spacingError > 2 ? ['surface_model_verified', 'distance_distortion_gt_2mm', 'atlas_lookup_pending'] : ['surface_model_verified', 'atlas_lookup_pending'],
      });
    }
  });
  return results;
}

export async function loadTargetProfile(assets: LoadedHeadModel, target: FunctionalTargetMap, scienceRequest: PlanningScienceRequest) {
  return PlanningAnatomicalProfileSchema.parse(await scienceRequest('/v1/coverage/target-profile', {
    vertexIndices: target.vertexIndices,
    vertexMasses: target.vertexIndices.map((vertex, index) => assets.headModel.vertexAreasMm2[vertex]! * target.values[index]!),
    minimumAtlasMembership: PLANNING_COVERAGE_SETTINGS.minimumAtlasMembership,
  }));
}

export async function generateLayoutPlan(
  assets: LoadedHeadModel,
  target: FunctionalTargetMap,
  targetAnatomy: PlanningAnatomicalProfile,
  targetDescriptor: Record<string, unknown>,
  request: PlanningSettings,
  options: {
    scienceRequest: PlanningScienceRequest;
    source?: { project: CortexLumeProject; archiveProjectSha256: string } | null;
    exclusive?: <T>(work: () => T) => Promise<T>;
    clock?: () => number;
    onProgress?: (stage: PlanningStage) => void;
  },
): Promise<LayoutPlan> {
  const { source, scienceRequest } = options;
  const canonicalRequest = {
    target: targetDescriptor,
    resolvedTarget: {
      id: target.target.id,
      sourceKind: target.provenance.sourceKind,
      mapSha256: target.provenance.mapSha256,
    },
    patches: request.patches,
    longChannelRangeMm: request.longChannelRangeMm,
    optodeRadiusMm: request.optodeRadiusMm,
    transmissionDepthMm: request.transmissionDepthMm,
    seed: request.seed,
    assetHashes: assets.assetHashes,
    sourceProjectSha256: source?.archiveProjectSha256 ?? null,
  } as Record<string, unknown>;
  const requestHash = sha256Text(canonical(canonicalRequest));
  options.onProgress?.('search');
  const search = () => {
    return planLayouts(assets.headModel, {
      target, patches: request.patches, longChannelRangeMm: request.longChannelRangeMm,
      optodeRadiusMm: request.optodeRadiusMm, transmissionDepthMm: request.transmissionDepthMm, seed: `${request.seed}:${requestHash}`,
    });
  };
  const result = options.exclusive ? await options.exclusive(search) : search();
  options.onProgress?.('coverage');
  // The local science sidecar intentionally stays single-workload here:
  // three concurrent 25k-surface atlas reductions contend for the same
  // NumPy buffers and can make larger multi-patch plans less predictable.
  for (const [candidateIndex, candidate] of result.candidates.entries()) {
    let fullProfile: PlanningAnatomicalProfile;
    try {
      fullProfile = PlanningAnatomicalProfileSchema.parse(await scienceRequest(
        '/v1/coverage/anatomical-summary',
        buildCandidateCoverageRequest(assets.headModel, candidate, request.optodeRadiusMm, request.transmissionDepthMm),
      ));
    } catch (error) {
      throw new Error(`Candidate ${candidateIndex + 1} anatomical summary failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    candidate.summary.anatomicalCoverage = { ...fullProfile, regions: fullProfile.regions.slice(0, 5) };
    candidate.summary.metrics.anatomicalTargetAlignment = anatomicalProfileOverlap(targetAnatomy, fullProfile);
  }
  rerankEnrichedCandidates(result.candidates);
  result.recommendedCandidateId = result.candidates.find((candidate) => candidate.summary.accepted)!.summary.stableId;
  const components = summarizeTargetSurfaceComponents(assets.headModel, target);
  const significantComponents = components.filter((component) => component.massFraction >= 0.05);
  const significantRegionCount = targetAnatomy.regions.filter((region) => region.massFraction >= 0.05).length;
  const recommendedPatchCount = Math.min(3, Math.max(
    1,
    significantComponents.length,
    significantRegionCount >= 6 ? 2 : 1,
  ));
  const guidance = {
    targetSurfaceComponentCount: components.length,
    significantTargetComponentCount: Math.max(1, significantComponents.length),
    significantTargetRegionCount: significantRegionCount,
    requestedPatchCount: request.patches.length,
    recommendedPatchCount,
    flags: request.patches.length < recommendedPatchCount ? ['distributed_target_more_patches_recommended'] : [],
  };
  const planId = `plan_${requestHash.slice(0, 24)}`;
  return {
    planId, requestHash, canonicalRequest, seed: request.seed, target, candidates: result.candidates,
    recommendedCandidateId: result.recommendedCandidateId,
    sourceProject: source?.project ?? null, sourceProjectSha256: source?.archiveProjectSha256 ?? null,
    plannedAt: new Date((options.clock ?? Date.now)()).toISOString(),
    optodeRadiusMm: request.optodeRadiusMm,
    transmissionDepthMm: request.transmissionDepthMm,
    targetAnatomy,
    guidance,
  };
}

export async function buildPlannedProject(
  assets: LoadedHeadModel, entry: LayoutPlan, candidate: PlannerCandidate,
  options: { templateRoot: string; applicationVersion: string; clock?: () => number },
  projectName?: string,
): Promise<CortexLumeProject> {
  const manifestBytes = await readFile(path.join(options.templateRoot, 'manifest.json'));
  const templateManifest = JSON.parse(manifestBytes.toString('utf8')) as { assetVersion: string };
  const manifestSha256 = sha256Bytes(Buffer.from(manifestBytes.toString('utf8').replace(/\r\n/g, '\n')));
  const timestamp = new Date((options.clock ?? Date.now)()).toISOString();
  const selectedId = candidate.summary.stableId;
  const planning: AgentPlanningRecord = {
    version: 1, engine: 'cortexlume-deterministic-planner', engineVersion: options.applicationVersion,
    plannedAt: entry.plannedAt, canonicalRequestSha256: entry.requestHash, canonicalRequest: entry.canonicalRequest,
    seed: entry.seed, assetHashes: { ...assets.assetHashes, manifest: manifestSha256 }, sourceProjectSha256: entry.sourceProjectSha256,
    targetAnatomy: entry.targetAnatomy,
    guidance: entry.guidance,
    candidates: entry.candidates.map((item) => item.summary), recommendedCandidateId: entry.recommendedCandidateId, selectedCandidateId: selectedId,
  };
  const source = entry.sourceProject;
  const radius = entry.optodeRadiusMm;
  const depth = entry.transmissionDepthMm;
  const projectionSettings = {
    ...(source?.projectionSettings ?? { mode: 'scalp' as const, defaultDepthMm: 25, atlasProbabilityThreshold: 0, optodeRadiusMm: 3.6 }),
    defaultDepthMm: depth,
    optodeRadiusMm: radius,
  };
  return CortexLumeProjectSchema.parse({
    format: 'cortexlume-project', formatVersion: 3,
    id: deterministicUuid(entry.requestHash, `project:${selectedId}`),
    name: (() => {
      const baseName = projectName?.trim() || source?.name;
      return baseName ? `${baseName} · Agent plan` : 'CortexLume Agent plan';
    })(),
    createdAt: timestamp, updatedAt: timestamp,
    template: {
      id: 'MNI152NLin6Asym', assetVersion: templateManifest.assetVersion, coordinateConvention: 'RAS+', units: 'mm', verified: true,
      manifestSha256, scalpMeshSha256: assets.assetHashes.scalpGlb, cortexMeshSha256: assets.assetHashes.brainScientificGlb, atlasSha256: assets.assetHashes.harvardOxfordIndex,
    },
    layouts: candidate.layouts, instances: candidate.instances,
    deviceProfile: source?.deviceProfile ?? defaultDevice(),
    bidsSettings: source?.bidsSettings ?? { subjectLabel: '01', sessionLabel: '', taskLabel: 'layout', acquisitionLabel: '', runIndex: null },
    projectionSettings,
    verifiedResults: buildProjectionResults(assets.headModel, candidate, radius, depth), digitizerSessions: [],
    functionalTarget: entry.target, surfaceOverlay: 'functional-target', coverageRegion: null, planning,
  });
}
