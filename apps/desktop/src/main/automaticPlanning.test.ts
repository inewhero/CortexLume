import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { AutomaticPlanningRequestSchema, type PlanningStage } from '@cortexlume/contracts';
import { createProjectArchive, readProjectArchiveDetailed } from '@cortexlume/project-io';
import { build } from 'vite';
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
