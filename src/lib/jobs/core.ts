import type { Suite } from "../eval/models";
import { parseUploadedSuite, SuiteValidationError, type UploadLimits } from "../eval/suite-yaml";

export type UploadStatus = "queued" | "running" | "done" | "failed";

export interface UploadRecord {
  id: number;
  userId: number;
  filename: string;
  suiteName: string;
  yaml: string;
  status: UploadStatus;
  error: string | null;
  runId: number | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Everything the job code needs from the database. The Prisma version lives in prisma-store.ts. */
export interface JobStore {
  createUpload(data: { userId: number; filename: string; suiteName: string; yaml: string }): Promise<UploadRecord>;
  updateUpload(id: number, data: Partial<Pick<UploadRecord, "status" | "error" | "runId">>): Promise<void>;
  findUpload(id: number): Promise<UploadRecord | null>;
  listUploadsWithStatus(statuses: UploadStatus[]): Promise<UploadRecord[]>;
  countUploadsSince(userId: number, since: Date): Promise<number>;
}

/** Runs a parsed suite for a user and returns the new run id. */
export type ExecuteSuite = (suite: Suite, userId: number) => Promise<number>;

export class QuotaExceededError extends Error {}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ERROR_LENGTH = 500;

/** Runs uploads one at a time, so a burst of uploads cannot run many model calls in parallel. */
export class SerialQueue {
  private tail: Promise<void> = Promise.resolve();
  private pending = 0;

  enqueue(task: () => Promise<void>): void {
    this.pending++;
    this.tail = this.tail
      .then(task)
      .catch((err) => console.error("[jobs] task failed:", err))
      .finally(() => {
        this.pending--;
      });
  }

  get size(): number {
    return this.pending;
  }

  /** Resolves when everything queued so far has finished. */
  idle(): Promise<void> {
    return this.tail;
  }
}

/** Parses the uploaded YAML, checks the daily quota, stores the upload as queued, and schedules it. */
export async function submitUpload(
  input: { userId: number; filename: string; yaml: string },
  deps: {
    store: JobStore;
    limits: UploadLimits;
    dailyLimit: number;
    enqueue: (task: () => Promise<void>) => void;
    execute: ExecuteSuite;
    now?: Date;
  },
): Promise<UploadRecord> {
  // Validate first, so the user gets problems back immediately and nothing is stored for a bad file.
  const suite = parseUploadedSuite(input.yaml, deps.limits);

  const now = deps.now ?? new Date();
  const used = await deps.store.countUploadsSince(input.userId, new Date(now.getTime() - DAY_MS));
  if (used >= deps.dailyLimit) {
    throw new QuotaExceededError(
      `You have used today's ${deps.dailyLimit} runs. Try again tomorrow.`,
    );
  }

  const upload = await deps.store.createUpload({
    userId: input.userId,
    filename: input.filename,
    suiteName: suite.name,
    yaml: input.yaml,
  });

  deps.enqueue(() => runUpload(upload.id, deps));
  return upload;
}

/** Executes one upload and records the outcome. Never throws: failures are stored on the upload. */
export async function runUpload(
  id: number,
  deps: { store: JobStore; limits: UploadLimits; execute: ExecuteSuite },
): Promise<void> {
  const upload = await deps.store.findUpload(id);
  if (!upload || upload.status === "done" || upload.status === "failed") return;

  await deps.store.updateUpload(id, { status: "running", error: null });
  try {
    const suite = parseUploadedSuite(upload.yaml, deps.limits);
    const runId = await deps.execute(suite, upload.userId);
    await deps.store.updateUpload(id, { status: "done", runId });
  } catch (err) {
    await deps.store.updateUpload(id, { status: "failed", error: describeError(err) });
  }
}

/**
 * After a restart: uploads that were running are marked failed (their work was lost),
 * and uploads still waiting in the queue are scheduled again.
 */
export async function recoverUploads(deps: {
  store: JobStore;
  limits: UploadLimits;
  execute: ExecuteSuite;
  enqueue: (task: () => Promise<void>) => void;
}): Promise<{ requeued: number; interrupted: number }> {
  const stale = await deps.store.listUploadsWithStatus(["queued", "running"]);
  let requeued = 0;
  let interrupted = 0;
  for (const upload of stale) {
    if (upload.status === "running") {
      await deps.store.updateUpload(upload.id, {
        status: "failed",
        error: "The server restarted before this run finished. Upload the file again.",
      });
      interrupted++;
    } else {
      deps.enqueue(() => runUpload(upload.id, deps));
      requeued++;
    }
  }
  return { requeued, interrupted };
}

export function describeError(err: unknown): string {
  if (err instanceof SuiteValidationError) return err.problems.join("; ");
  const message = err instanceof Error ? err.message : String(err);
  return message.length > MAX_ERROR_LENGTH ? `${message.slice(0, MAX_ERROR_LENGTH)}…` : message;
}
