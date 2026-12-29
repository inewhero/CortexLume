import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { AutomaticPlanningRequestSchema, type PlanningStage } from '@cortexlume/contracts';
import { BUILTIN_PATCH_PRESETS } from '@cortexlume/core';
import { createProjectArchive, readProjectArchiveDetailed } from '@cortexlume/project-io';
import type { ScienceClient } from '@cortexlume/science-client';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { build } from 'vite';
import { CortexLumeMcpRuntime } from './mcpServer';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

let output: string;
let run: typeof import('./automaticPlanning').runAutomaticPlanning;

// Exercise real Node worker startup and termination, including the production
// filename convention. No prebuilt Forge output is required.
beforeAll(async () => {
  output = await mkdtemp(path.join(os.tmpdir(), 'planning-worker-'));
  await build({
    configFile: false, logLevel: 'error',
    build: {
      ssr: true, outDir: output, target: 'node22', minify: false,
      rollupOptions: {
        input: ['src/main/automaticPlanning.ts', 'src/main/planningWorker.ts'],
        output: { format: 'cjs', entryFileNames: '[name].js' },
      },
    },
    ssr: { noExternal: true },
  });
  run = createRequire(import.meta.url)(path.join(output, 'automaticPlanning.js')).runAutomaticPlanning;
}, 30_000);

afterAll(async () => {
  if (output) await rm(output, { recursive: true, force: true });
});

const options = {
  applicationVersion: '1.0.0',
  templateRoot: path.resolve('../../assets/templates/MNI152NLin6Asym'),
};
const label = 'Left Precentral Gyrus';
const request = AutomaticPlanningRequestSchema.parse({
  target: { kind: 'harvard-oxford-region', label },
  patches: [{ presetId: 'grid-3x5-30mm' }],
});
const target = {
  target: { id: 'fixture', label, aliases: [], peakRegions: [] },
  vertexCount: 25_000, vertexIndices: [12_500, 12_501, 12_502], values: [1, 0.8, 0.5],
  provenance: {
    sourceKind: 'harvard-oxford-region', sourceSpace: 'MNI152NLin6Asym',
    targetSpace: 'MNI152NLin6Asym', targetSurface: 'Cedalion-ICBM152-25k',
    statistic: 'Harvard-Oxford probability', mapSha256: 'a'.repeat(64),
  },
};
const profile = {
  atlasId: 'fixture', atlasSupportFraction: 1,
  regions: [{ atlasId: 'fixture', labelEn: label, massFraction: 1 }],
};

it('returns three ranked, archive-ready previews with shared provenance and individual selections', async () => {
  const stages: PlanningStage[] = [];
  const scienceRequest = vi.fn(async (route: string) =>
    route === '/v1/atlas/cortical-region-target' ? target : profile);
  const result = await run(request, {
    ...options, scienceRequest, signal: new AbortController().signal, onProgress: stage => stages.push(stage),
  });
  expect(stages).toEqual(['target', 'search', 'coverage', 'projects']);
  expect(scienceRequest.mock.calls.map(([route]) => route)).toEqual([
    '/v1/atlas/cortical-region-target', '/v1/coverage/target-profile',
    ...Array(3).fill('/v1/coverage/anatomical-summary'),
  ]);
  expect(result.projects).toHaveLength(3);
  expect(result.projects[0]!.planning!.selectedCandidateId).toBe(result.recommendedCandidateId);
  for (const [index, project] of result.projects.entries()) {
    const { planning } = readProjectArchiveDetailed(createProjectArchive(project, options.applicationVersion)).project;
    expect(planning!.selectedCandidateId).toBe(planning!.candidates[index]!.stableId);
    expect(planning!.candidates[index]!.metrics.anatomicalTargetAlignment).toBe(1);
    expect(planning!.recommendedCandidateId).toBe(result.recommendedCandidateId);
    expect(planning!.guidance!.requestedPatchCount).toBe(1);
    expect(planning!.targetAnatomy).toEqual(profile);
    expect(project.verifiedResults.length).toBeGreaterThan(0);
  }
}, 60_000);

it('plans the exact edited optodes and channel numbering instead of regenerating a matrix', async () => {
  const layout = structuredClone(BUILTIN_PATCH_PRESETS.find(p => p.id === 'grid-3x5-30mm')!.layout);
  layout.optodes[0]!.uvMm[0] += 1.2;
  layout.pairs[0]!.channelNumber = 42;
  for (const pair of layout.pairs) {
    const a = layout.optodes.find(o => o.id === pair.sourceId)!.uvMm;
    const b = layout.optodes.find(o => o.id === pair.detectorId)!.uvMm;
    pair.nominalDistanceMm = Math.hypot(a[0] - b[0], a[1] - b[1]);
  }
  const result = await run(AutomaticPlanningRequestSchema.parse({ target, patches: [{ layout }] }), {
    ...options, scienceRequest: async () => profile, signal: new AbortController().signal,
  });
  expect(result.projects).toHaveLength(3);
  for (const project of result.projects) {
    expect(project.layouts[0]!.optodes).toEqual(layout.optodes);
    expect(project.layouts[0]!.pairs).toEqual(layout.pairs);
  }
}, 60_000);

it('terminates a running search before requesting candidate coverage', async () => {
  const controller = new AbortController();
  const scienceRequest = vi.fn(async () => profile);
  await expect(run(AutomaticPlanningRequestSchema.parse({ ...request, target }), {
    ...options, scienceRequest, signal: controller.signal,
    onProgress(stage) { if (stage === 'search') controller.abort(); },
  })).rejects.toMatchObject({ name: 'AbortError' });
  expect(scienceRequest).toHaveBeenCalledTimes(1);
}, 30_000);

it('fails closed when atlas resolution fails', async () => {
  await expect(run(request, {
    ...options, signal: new AbortController().signal,
    scienceRequest: async () => { throw new Error('Atlas unavailable'); },
  })).rejects.toThrow('Atlas unavailable');
});

it('propagates worker validation failures without starting the mesh search', async () => {
  const stages: PlanningStage[] = [];
  await expect(run(request, {
    ...options, signal: new AbortController().signal, onProgress: stage => stages.push(stage),
    scienceRequest: async () => ({ ...target, vertexIndices: [] }),
  })).rejects.toThrow('vertexIndices');
  expect(stages).toEqual(['target']);
});

it('matches MCP rankings, recommendation and archived request hash for the same resolved quick target', async () => {
  const quick = {
    ...target,
    target: { ...target.target, id: 'fixture:quick' },
    provenance: { ...target.provenance, sourceKind: 'neurosynth-quick' },
  };
  const scienceRequest = async (route: string) => {
    if (route === '/v1/targets/fixture%3Aquick') return quick;
    if (route === '/v1/coverage/target-profile' || route === '/v1/coverage/anatomical-summary') return profile;
    throw new Error(`Unexpected science request: ${route}`);
  };
  const input = AutomaticPlanningRequestSchema.parse({ ...request, target: quick, seed: 'entry-parity' });
  const gui = await run(input, { ...options, signal: new AbortController().signal, scienceRequest });
  const server = new CortexLumeMcpRuntime({
    ...options, authorizedRoots: [output], openGui: vi.fn(),
    science: { request: scienceRequest } as unknown as ScienceClient,
  }).createServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'planning-parity', version: options.applicationVersion });
  await server.connect(serverTransport);
  try {
    await client.connect(clientTransport);
    const planned = await client.callTool({
      name: 'plan_project', arguments: { ...input, target: { kind: 'quick-target', id: quick.target.id } },
    });
    expect(planned.isError).not.toBe(true);
    const plan = planned.structuredContent as Record<string, unknown>;
    expect(plan.recommendedCandidateId).toBe(gui.recommendedCandidateId);
    expect(gui.projects).toHaveLength(3);
    const outputPath = path.join(output, 'parity.cortexlume');
    const saved = await client.callTool({
      name: 'save_project', arguments: {
        planId: plan.planId, candidateId: plan.recommendedCandidateId, outputPath,
      },
    });
    expect(saved.isError).not.toBe(true);
    const mcp = readProjectArchiveDetailed(await readFile(outputPath)).project;
    expect(mcp.name).toBe('CortexLume Agent plan');
    expect(mcp.planning!.selectedCandidateId).toBe(gui.projects[0]!.planning!.selectedCandidateId);
    for (const preview of gui.projects) {
      expect(preview.name).toBe(`${label} Auto Design`);
      expect(preview.planning!.candidates).toEqual(plan.candidates);
      expect(preview.planning!.canonicalRequestSha256).toBe(mcp.planning!.canonicalRequestSha256);
      expect(preview.planning!.assetHashes).toEqual(mcp.planning!.assetHashes);
    }
  } finally {
    await client.close();
    await server.close();
  }
}, 90_000);

it('places a live patch without requiring atlas enrichment or a mounted viewport', async () => {
  const scienceRequest = vi.fn(async () => { throw new Error('offline'); });
  const result = await run(AutomaticPlanningRequestSchema.parse({ ...request, target, occupied: [] }), {
    ...options, scienceRequest, signal: new AbortController().signal,
  });
  expect(scienceRequest).not.toHaveBeenCalled();
  expect(result.placement).toMatchObject({ rank: 1, adjusted: false });
}, 60_000);
