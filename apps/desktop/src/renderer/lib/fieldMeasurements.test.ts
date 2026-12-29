import { afterEach, describe, expect, it } from 'vitest';
import { LayoutInstanceSchema, type AnatomicalCoverageAnalysis, type Vec3 } from '@cortexlume/contracts';
import { createProjectStore } from '../store/projectStore';
import { clearSurfaceProjectors, registerSurfaceProjectors, scale3 } from './geometry';
import { buildFieldMeasurements } from './fieldMeasurements';
import { calibrateDigitizer } from './digitizer';

const targets: Record<'Nz' | 'Iz' | 'LPA' | 'RPA' | 'Cz', Vec3> = {
  Nz: [0, 100, 0], Iz: [0, -100, 0], LPA: [-100, 0, 0], RPA: [100, 0, 0], Cz: [0, 0, 100],
};

function fixture() {
  const project = createProjectStore().getState().project;
  const layout = project.layouts[0]!;
  const scalp = (p: Vec3) => scale3(p, 100 / Math.hypot(...p));
  registerSurfaceProjectors({ verified: true, source: 'sphere', scalp, cortex: scalp, scalpSphereCenter: scalp });
  project.instances = [true, false, true].map(visible => LayoutInstanceSchema.parse({
    id: crypto.randomUUID(), definitionId: layout.id, anchorRasMm: targets.Cz, rotationRad: 0, overrides: [], visible,
  }));
  return project;
}

describe('field measurements', () => {
  afterEach(clearSurfaceProjectors);

  it('samples quarter circles along the scalp and keeps hidden patch numbering stable', () => {
    const result = buildFieldMeasurements(fixture(), targets);
    for (const check of result.checks) expect(check.distanceMm).toBeCloseTo(50 * Math.PI, 1);
    expect(result.patches.map(p => p.name)).toEqual(['P1 3x5 grid 30 mm', 'P3 3x5 grid 30 mm']);
    expect(result.patches[0]!.optodes).toHaveLength(2);
    expect(result.digitizer).toBeNull();
  });

  it('leaves absent landmarks and unverified surfaces unmeasured', () => {
    const project = fixture();
    const result = buildFieldMeasurements(project, { Cz: targets.Cz });
    expect(result.patches[0]!.optodes[0]!.distancesMm.Nz).toBeNull();
    clearSurfaceProjectors();
    const unavailable = buildFieldMeasurements(project, targets);
    expect(unavailable.checks.every(check => check.distanceMm === null)).toBe(true);
    expect(unavailable.patches[0]!.optodes).toEqual([]);
  });

  it('scopes saved correspondence distances and geometric shares to the placed instance', () => {
    const project = fixture();
    const instanceId = project.instances[0]!.id;
    const optodeId = buildFieldMeasurements(project, targets).patches[0]!.optodes[0]!.optodeId;
    const points = Object.entries(targets).map(([label, rawPosition]) => ({
      id: label, label, rawPosition, kind: 'unknown' as const,
    }));
    const session = calibrateDigitizer({ name: 'Scan', source: { format: 'MANUAL', fileName: null, sha256: null }, points },
      { Nz: 'Nz', Iz: 'Iz', LPA: 'LPA', RPA: 'RPA', Cz: 'Cz' }, targets, 'mm');
    session.optodeMappings.push({ instanceId, optodeId, pointId: 'Nz', distanceMm: 2 });
    project.digitizerSessions.push(session);
    const coverage = {
      channels: [{ instanceId }, { instanceId: project.instances[2]!.id }],
      regions: [{ atlasId: 'HO', labelEn: 'A', coveredAtlasMassFraction: 0.8, channelShares: [
        { channelIndex: 0, geometricShare: 0.25 }, { channelIndex: 1, geometricShare: 0.75 },
      ] }],
    } as AnatomicalCoverageAnalysis;
    const result = buildFieldMeasurements(project, targets, coverage);
    expect(result.digitizer?.rmsMm).toBeCloseTo(0);
    expect(result.patches.map(p => p.optodes[0]!.digitizerErrorMm)).toEqual([2, null]);
    expect(result.patches[0]!.regions[0]!.weight).toBeCloseTo(0.2);
    expect(result.patches[1]!.regions[0]!.weight).toBeCloseTo(0.6);
  });
});
