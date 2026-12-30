import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ANATOMICAL_COVERAGE_LIMITS, AnatomicalCoverageRequestSchema, type AnatomicalCoverageAnalysis } from '@cortexlume/contracts';
import { useProjectStore } from '../store/projectStore';
import {
  anatomicalCoverageRegionColors,
  anatomicalRegionColor,
  anatomicalCoverageDisplayLayer,
  anatomicalCoverageRequestKey,
  buildAnatomicalCoverageRequest,
  clearAnatomicalCoverageCache,
  requestAnatomicalCoverage,
  scientificCoverageAttributes,
} from './anatomicalCoverage';
import { registerVerifiedTestSurfaceProjectors } from './testSurfaceProjectors';

const analysis: AnatomicalCoverageAnalysis = {
  version: 1,
  sourceKind: 'geometric-anatomical-coverage-prior',
  targetSurface: 'Cedalion-ICBM152-25k',
  vertexCount: 25_000,
  channels: [{
    stableId: '42a7f8ca-5c2c-4db7-a5ad-1e8ea8ad4137:de4e021c-88fc-4cef-b060-0961c0e0e006',
    instanceId: '42a7f8ca-5c2c-4db7-a5ad-1e8ea8ad4137',
    pairId: 'de4e021c-88fc-4cef-b060-0961c0e0e006',
    channelNumber: 1,
    pathPointCount: 33,
    pathLengthMm: 54,
    pathSha256: 'a'.repeat(64),
  }],
  parameters: {
    kernelSigmaMm: 12,
    supportRadiusMm: 24,
    minimumAtlasMembership: 0.05,
    distanceMetric: 'euclidean-distance-to-polyline',
    kernel: 'truncated-gaussian',
    channelCombination: 'maximum-kernel-weight',
    mosaicAssignment: 'maximum-harvard-oxford-membership',
    regionAggregation: 'coverage-weighted-atlas-membership',
    atlasMembershipAggregation: 'sum-retained-top3-without-renormalization',
    summarySampling: 'vertex-sampled-not-surface-area-integrated',
  },
  mosaic: {
    geometricVertexIndices: [2, 5, 7],
    geometricCoverageWeights: [0.8, 0.6, 0.5],
    vertexIndices: [2, 7],
    coverageWeights: [0.8, 0.5],
    atlasMemberships: [0.5, 0.8],
    opacityWeights: [0.4, 0.4],
    regionIndices: [0, 1],
    dominantChannelIndices: [0, 0],
  },
  regions: [
    { regionIndex: 0, atlasId: 'HO', labelEn: 'Region A', colorHex: '#112233', coveredAtlasMassFraction: 0.7, weightedAtlasMass: 7, dominantVertexCount: 1, channelShares: [{ channelIndex: 0, stableId: '42a7f8ca-5c2c-4db7-a5ad-1e8ea8ad4137:de4e021c-88fc-4cef-b060-0961c0e0e006', geometricShare: 1 }] },
    { regionIndex: 1, atlasId: 'HO', labelEn: 'Region B', colorHex: '#AABBCC', coveredAtlasMassFraction: 0.3, weightedAtlasMass: 3, dominantVertexCount: 1, channelShares: [{ channelIndex: 0, stableId: '42a7f8ca-5c2c-4db7-a5ad-1e8ea8ad4137:de4e021c-88fc-4cef-b060-0961c0e0e006', geometricShare: 1 }] },
  ],
  qc: { geometricCoveredVertexCount: 3, atlasLabeledVertexCount: 2, unlabeledCoveredVertexCount: 1, atlasSupportFraction: 1, flags: ['partial_harvard_oxford_support'] },
  provenance: {
    templateAssetVersion: 'fixture', coordinateConvention: 'RAS+', units: 'mm',
    surfaceVertexCoordinatesSha256: 'b'.repeat(64), surfaceMeshSha256: 'c'.repeat(64),
    atlasId: 'HO', atlasIndexSha256: 'd'.repeat(64),
    atlasSampling: 'nearest-voxel-top3-original-membership',
    interpretation: 'Geometric anatomical coverage prior; not photon sensitivity, fluence, or Jacobian.',
  },
};

describe('anatomical coverage renderer data', () => {
  beforeEach(() => {
    clearAnatomicalCoverageCache();
    registerVerifiedTestSurfaceProjectors();
  });

  it('uses the visible WM surface when GM anatomy is hidden', () => {
    expect(anatomicalCoverageDisplayLayer(true, true)).toBe('grayMatter');
    expect(anatomicalCoverageDisplayLayer(false, true)).toBe('whiteMatter');
    expect(anatomicalCoverageDisplayLayer(false, false)).toBeNull();
  });

  it('builds stable paths for every channel in visible patches only', () => {
    useProjectStore.getState().newProject();
    const layoutId = useProjectStore.getState().activeLayoutId;
    useProjectStore.getState().placeLayout(layoutId);
    const request = buildAnatomicalCoverageRequest(useProjectStore.getState().project);
    expect(request?.channels).toHaveLength(22);
    expect(request?.channels.every((channel) => channel.pointsRasMm.length === 33)).toBe(true);
    expect(request?.channels.every((channel) => channel.sensitivityKernel?.model === 'sd-adaptive-geometric-v2')).toBe(true);
    expect(AnatomicalCoverageRequestSchema.safeParse(request).success).toBe(true);
    const instanceId = useProjectStore.getState().project.instances[0]!.id;
    useProjectStore.getState().toggleInstanceVisibility(instanceId);
    expect(buildAnatomicalCoverageRequest(useProjectStore.getState().project)).toBeNull();
  });

  it('uses separation-driven depth and makes explicit pair overrides part of the analysis key', () => {
    useProjectStore.getState().newProject();
    useProjectStore.getState().placeLayout(useProjectStore.getState().activeLayoutId);
    const project = structuredClone(useProjectStore.getState().project);
    const original = buildAnatomicalCoverageRequest(project)!;
    for (const channel of original.channels) {
      const kernel = channel.sensitivityKernel!;
      expect(kernel.effectiveDepthMm).toBeCloseTo(Math.min(Math.max(1,
        project.projectionSettings.defaultDepthMm ?? 25), Math.max(2,
        Math.min(40, kernel.sourceDetectorDistanceMm / 2))), 10);
    }
    const first = original.channels[0]!;
    project.instances[0]!.pairDepthOverridesMm = { [first.pairId]: 32 };
    const changed = buildAnatomicalCoverageRequest(project)!;
    const changedChannel = changed.channels.find((channel) => channel.pairId === first.pairId)!;
    expect(changedChannel.sensitivityKernel!.effectiveDepthMm).toBe(32);
    expect(changedChannel.sensitivityKernel!.sourceDetectorDistanceMm).toBe(first.sensitivityKernel!.sourceDetectorDistanceMm);
    expect(anatomicalCoverageRequestKey(changed)).not.toBe(anatomicalCoverageRequestKey(original));
  });

  it('uses four-sigma combined app defaults and honors explicit two-sigma support', () => {
    useProjectStore.getState().newProject();
    useProjectStore.getState().placeLayout(useProjectStore.getState().activeLayoutId);
    const project = useProjectStore.getState().project;
    const current = buildAnatomicalCoverageRequest(project)!;
    const historical = buildAnatomicalCoverageRequest(project, {
      kernelSigmaMm: 12, supportRadiusMm: 24, minimumAtlasMembership: 0.05,
    })!;
    expect(useProjectStore.getState().anatomicalCoverageSettings.supportRadiusMm).toBe(48);
    expect(current.settings.supportRadiusMm).toBe(48);
    for (let i = 0; i < current.channels.length; i++) {
      expect(current.channels[i]!.sensitivityKernel!.supportSigma).toBe(4);
      expect({ ...current.channels[i]!.sensitivityKernel, supportSigma: 2 })
        .toEqual(historical.channels[i]!.sensitivityKernel);
    }
    expect(anatomicalCoverageRequestKey(current)).not.toBe(anatomicalCoverageRequestKey(historical));
  });

  it('keeps the analysis key stable across channel-selection lock state changes', () => {
    useProjectStore.getState().newProject();
    useProjectStore.getState().placeLayout(useProjectStore.getState().activeLayoutId);
    const project = structuredClone(useProjectStore.getState().project);
    const unlocked = structuredClone(project);
    unlocked.instances[0]!.locked = false;
    const lockedRequest = buildAnatomicalCoverageRequest(project)!;
    const unlockedRequest = buildAnatomicalCoverageRequest(unlocked)!;
    expect(anatomicalCoverageRequestKey(unlockedRequest)).toBe(anatomicalCoverageRequestKey(lockedRequest));
  });

  it('keeps atlas region colors stable independently of rank', () => {
    expect(anatomicalRegionColor('HO', 'Left frontal pole')).toBe(anatomicalRegionColor('HO', 'Left frontal pole'));
    expect(anatomicalRegionColor('HO', 'Left frontal pole')).not.toBe(anatomicalRegionColor('HO', 'Right occipital pole'));
  });

  it('gives the eight visible mosaic regions distinct categorical colors', () => {
    const expanded = {
      ...analysis,
      regions: Array.from({ length: 8 }, (_, regionIndex) => ({
        ...analysis.regions[0]!,
        regionIndex,
        labelEn: `Region ${regionIndex}`,
      })),
    } satisfies AnatomicalCoverageAnalysis;
    expect(new Set(anatomicalCoverageRegionColors(expanded).values()).size).toBe(8);
  });

  it('expands the sparse mosaic and isolates one region without boundary interpolation', () => {
    const mosaic = scientificCoverageAttributes(analysis, null);
    expect(mosaic.geometricWeights[5]).toBeCloseTo(0.6);
    expect(mosaic.weights[2]).toBeCloseTo(0.4);
    const stableColor = Number.parseInt(anatomicalRegionColor('HO', 'Region A').slice(1), 16);
    expect(mosaic.colors[6]).toBeCloseTo(((stableColor >> 16) & 255) / 255);
    expect(mosaic.colors[7]).toBeCloseTo(((stableColor >> 8) & 255) / 255);
    expect(mosaic.colors[8]).toBeCloseTo((stableColor & 255) / 255);
    const selected = scientificCoverageAttributes(analysis, 1);
    expect(selected.weights[2]).toBe(0);
    expect(selected.weights[7]).toBeCloseTo(0.4);
    expect(selected.geometricWeights[2]).toBe(0);
    expect(selected.geometricWeights[7]).toBeCloseTo(0.4);
    expect(selected.regionIndices[2]).toBe(-1);
    expect(selected.regionIndices[7]).toBe(1);
  });

  it('keeps dense coverage in one request and reports excessive visible channels before IPC', async () => {
    useProjectStore.getState().newProject();
    useProjectStore.getState().placeLayout(useProjectStore.getState().activeLayoutId);
    const request = buildAnatomicalCoverageRequest(useProjectStore.getState().project)!;
    const { maximumChannels } = ANATOMICAL_COVERAGE_LIMITS;
    const channels = Array.from({ length: maximumChannels + 1 }, (_, i) => ({
      ...request.channels[i % request.channels.length]!,
      pairId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      channelNumber: i + 1,
    }));
    const analyze = vi.fn().mockResolvedValue(analysis);
    const dense = { ...request, channels: channels.slice(0, 20 + 84 + 42) };
    expect(dense.channels).toHaveLength(146);
    expect(AnatomicalCoverageRequestSchema.safeParse(dense).success).toBe(true);
    expect(AnatomicalCoverageRequestSchema.safeParse({ ...request, channels: channels.slice(1) }).success).toBe(true);
    await requestAnatomicalCoverage(dense, analyze);
    expect(analyze).toHaveBeenCalledWith(dense);
    await expect(requestAnatomicalCoverage({ ...request, channels }, analyze))
      .rejects.toThrow(`${maximumChannels + 1} visible channels exceed the coverage limit of ${maximumChannels}`);
    expect(analyze).toHaveBeenCalledOnce();
  });

  it('deduplicates identical analysis requests', async () => {
    const request = {
      channels: [{
        instanceId: analysis.channels[0]!.instanceId,
        pairId: analysis.channels[0]!.pairId,
        channelNumber: 1,
        pointsRasMm: [[0, 0, 0], [1, 1, 1]] as [[number, number, number], [number, number, number]],
      }],
      settings: { kernelSigmaMm: 12, supportRadiusMm: 24, minimumAtlasMembership: 0.05 },
    };
    const analyze = vi.fn().mockResolvedValue(analysis);
    await Promise.all([
      requestAnatomicalCoverage(request, analyze),
      requestAnatomicalCoverage(request, analyze),
    ]);
    expect(analyze).toHaveBeenCalledOnce();
  });

  it('converts a synchronous analysis bridge failure into a rejected promise', async () => {
    const request = {
      channels: [{
        instanceId: analysis.channels[0]!.instanceId,
        pairId: analysis.channels[0]!.pairId,
        pointsRasMm: [[0, 0, 0], [1, 1, 1]] as [[number, number, number], [number, number, number]],
      }],
      settings: { kernelSigmaMm: 12, supportRadiusMm: 24, minimumAtlasMembership: 0.05 },
    };
    await expect(requestAnatomicalCoverage(request, () => {
      throw new Error('Science bridge unavailable.');
    })).rejects.toThrow('Science bridge unavailable.');
  });
});
