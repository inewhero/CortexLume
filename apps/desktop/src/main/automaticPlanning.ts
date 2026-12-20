import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { AutomaticPlanningRequest, AutomaticPlanningResult, PlanningStage } from '@cortexlume/contracts';
import type { PlanningScienceRequest } from './planningService';

export interface PlanningJob {
  templateRoot: string;
  applicationVersion: string;
  request: AutomaticPlanningRequest;
}

export type PlanningMessage =
  | { type: 'science'; pathname: string; payload: unknown }
  | { type: 'progress'; stage: PlanningStage }
  | { type: 'failed'; reason: string }
  | { type: 'complete'; result: AutomaticPlanningResult };

interface PlanningOptions extends Omit<PlanningJob, 'request'> {
  signal: AbortSignal;
  scienceRequest: PlanningScienceRequest;
  onProgress?: (stage: PlanningStage) => void;
}

export async function runAutomaticPlanning(
  request: AutomaticPlanningRequest,
  { signal, scienceRequest, onProgress, templateRoot, applicationVersion }: PlanningOptions,
): Promise<AutomaticPlanningResult> {
  signal.throwIfAborted();
  const job: PlanningJob = { request, templateRoot, applicationVersion };
  const worker = new Worker(path.join(__dirname, 'planningWorker.js'), { workerData: job });
  let cancel: () => void;
  try {
    return await new Promise<AutomaticPlanningResult>((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      worker.once('error', reject);
      worker.once('exit', (code) => reject(new Error(`Planning worker exited before completion (${code}).`)));
      worker.on('message', async (message: PlanningMessage) => {
        if (signal.aborted) return;
        try {
          switch (message.type) {
            case 'progress': onProgress?.(message.stage); break;
            case 'failed': reject(new Error(message.reason)); break;
            case 'complete': resolve(message.result); break;
            case 'science': {
              const response = await scienceRequest(message.pathname, message.payload);
              if (!signal.aborted) worker.postMessage(response);
              break;
            }
          }
        } catch (error) {
          reject(error);
        }
      });
    });
  } finally {
    signal.removeEventListener('abort', cancel!);
    await worker.terminate();
  }
}
