import type { AnatomicalCoverageAnalysis, CortexLumeProject, Optode, Vec3 } from '@cortexlume/contracts';
import { FIVE_POINT_LABELS, type FivePointLabel } from './digitizer';
import { add3, distance3, dot3, fittedOptodePositions, getSurfaceModelStatus, projectToScalpSurface, scale3 } from './geometry';

type Targets = Partial<Record<FivePointLabel, Vec3>>;
type Measurements = Record<FivePointLabel, number | null>;

function fiveValues(read: (label: FivePointLabel) => number | null): Measurements {
  return Object.fromEntries(FIVE_POINT_LABELS.map(label => [label, read(label)])) as Measurements;
}

// Sample an origin-centred angular sweep at <= 3 mm seed spacing, projecting
// each sample to the verified scalp mesh. This estimates a tape path, not a
// shortest geodesic. Reject ambiguous antipodes and jumps across mesh folds.
function scalpArc(a?: Vec3, b?: Vec3): number | null {
  if (!a || !b) return null;
  const ra = Math.hypot(...a);
  const rb = Math.hypot(...b);
  if (!ra || !rb) return null;
  const angle = Math.acos(Math.max(-1, Math.min(1, dot3(a, b) / (ra * rb))));
  if (!Number.isFinite(angle) || Math.PI - angle < 1e-5) return null;
  const steps = Math.max(1, Math.ceil((angle * Math.max(ra, rb) + Math.abs(ra - rb)) / 3));
  let previous = a;
  let length = 0;
  for (let index = 1; index <= steps; index++) {
    const t = index / steps;
    const radius = ra + (rb - ra) * t;
    const factor = (u: number) => angle < 1e-6 ? u : Math.sin(angle * u) / Math.sin(angle);
    const point = index === steps ? b : projectToScalpSurface(add3(
      scale3(a, radius * factor(1 - t) / ra), scale3(b, radius * factor(t) / rb),
    ));
    const segment = distance3(previous, point);
    if (!Number.isFinite(segment) || segment > 9) return null;
    length += segment;
    previous = point;
  }
  return length;
}

function referencePair(optodes: Optode[], positions: Map<string, Vec3>) {
  let pair = optodes.slice(0, 1);
  let maximum = 0;
  for (const [index, a] of optodes.entries()) {
    for (const b of optodes.slice(index + 1)) {
      const separation = distance3(positions.get(a.id)!, positions.get(b.id)!);
      if (separation > maximum) {
        maximum = separation;
        pair = [a, b];
      }
    }
  }
  return pair;
}

export function buildFieldMeasurements(
  project: CortexLumeProject, targets: Targets, coverage?: AnatomicalCoverageAnalysis | null,
) {
  const session = project.digitizerSessions.at(-1);
  const errors = new Map(session?.optodeMappings.map(m => [m.instanceId + ':' + m.optodeId, m.distanceMm]));
  const digitizer = session ? {
    name: session.name,
    rmsMm: session.calibration.rmsResidualMm,
    maxMm: session.calibration.maxResidualMm,
    mappedCount: session.optodeMappings.length,
    residualsMm: fiveValues(label => session.calibration.residuals.find(r => r.label === label)?.residualMm ?? null),
  } : null;

  const verified = getSurfaceModelStatus().verified && project.template.verified;
  const contacts: Targets = {};
  for (const label of FIVE_POINT_LABELS) {
    const point = targets[label];
    if (verified && point?.every(Number.isFinite)) contacts[label] = projectToScalpSurface(point);
  }
  const paths: [FivePointLabel, FivePointLabel][] = [['Nz', 'Cz'], ['Cz', 'Iz'], ['LPA', 'Cz'], ['Cz', 'RPA']];
  const checks = paths.map(([from, to]) => ({ from, to, distanceMm: scalpArc(contacts[from], contacts[to]) }));

  const patches = project.instances.flatMap((instance, index) => {
    if (instance.visible === false) return [];
    const layout = project.layouts.find(item => item.id === instance.definitionId);
    const positions = verified && layout ? fittedOptodePositions(layout, instance) : new Map<string, Vec3>();
    const pair = layout && verified ? referencePair(layout.optodes, positions) : [];
    const optodes = pair.map(({ id, label }) => ({
      label, optodeId: id,
      distancesMm: fiveValues(key => scalpArc(contacts[key], positions.get(id))),
      digitizerErrorMm: errors.get(instance.id + ':' + id) ?? null,
    }));
    // Attribute the global atlas mass fraction by each channel's geometric share.
    const regions = coverage?.regions.map(region => {
      const share = region.channelShares.reduce((sum, entry) =>
        coverage.channels[entry.channelIndex]?.instanceId === instance.id ? sum + entry.geometricShare : sum, 0);
      return { atlas: region.atlasId, label: region.labelEn, weight: region.coveredAtlasMassFraction * share };
    }).filter(region => region.weight > 0).sort((a, b) => b.weight - a.weight) ?? [];
    return [{ instanceId: instance.id, name: 'P' + (index + 1) + ' ' + (layout?.name ?? ''), optodes, regions }];
  });
  return { patches, checks, digitizer };
}

export type FieldMeasurements = ReturnType<typeof buildFieldMeasurements>;
