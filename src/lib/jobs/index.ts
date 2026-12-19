import { runSuiteAndStore } from "../eval/service";
import type { UploadLimits } from "../eval/suite-yaml";
import { SerialQueue, recoverUploads as recoverCore, submitUpload as submitCore, type ExecuteSuite } from "./core";
import { prismaJobStore } from "./prisma-store";

// One queue for the whole server. Stored on globalThis so Next.js dev reloads do not create a second one.
const holder = globalThis as unknown as { __promptEvalQueue?: SerialQueue };
const queue = (holder.__promptEvalQueue ??= new SerialQueue());

function intEnv(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function uploadLimits(): { limits: UploadLimits; dailyLimit: number } {
  return {
    limits: { maxBytes: 100_000, maxCases: intEnv("EVAL_MAX_UPLOAD_CASES", 25) },
    dailyLimit: intEnv("EVAL_DAILY_UPLOAD_LIMIT", 5),
  };
}

/** Uploads are run with the server's API keys and stored per user. They never compare with repo baselines. */
const execute: ExecuteSuite = async (suite, userId) => {
  const outcome = await runSuiteAndStore(suite, { userId, compareToBaseline: false, useCache: true });
  return outcome.runId;
};

export function submitUpload(userId: number, filename: string, yaml: string) {
  const { limits, dailyLimit } = uploadLimits();
  return submitCore(
    { userId, filename, yaml },
    { store: prismaJobStore, limits, dailyLimit, enqueue: (task) => queue.enqueue(task), execute },
  );
}

/** Called once when the server starts. See src/instrumentation.ts. */
export function recoverUploads() {
  const { limits } = uploadLimits();
  return recoverCore({
    store: prismaJobStore,
    limits,
    execute,
    enqueue: (task) => queue.enqueue(task),
  });
}
