import { describe, expect, it } from "vitest";
import {
  QuotaExceededError,
  SerialQueue,
  describeError,
  recoverUploads,
  runUpload,
  submitUpload,
  type JobStore,
  type UploadRecord,
} from "../src/lib/jobs/core";
import type { Suite } from "../src/lib/eval/models";

const LIMITS = { maxBytes: 100_000, maxCases: 5 };
const YAML_OK = `name: demo\nprompt_text: "Say hi to {{name}}"\ncases:\n  - id: c1\n    vars: {name: "Ada"}\n    expect:\n      - {type: contains_all, values: ["Ada"]}\n`;

/** In-memory JobStore, so the job logic can be tested without a database. */
function memoryStore(): JobStore & { rows: UploadRecord[] } {
  const rows: UploadRecord[] = [];
  let nextId = 1;
  return {
    rows,
    async createUpload(data) {
      const now = new Date();
      const row: UploadRecord = { ...data, id: nextId++, status: "queued", error: null, runId: null, createdAt: now, updatedAt: now };
      rows.push(row);
      return { ...row };
    },
    async updateUpload(id, data) {
      const row = rows.find((r) => r.id === id);
      if (row) Object.assign(row, data);
    },
    async findUpload(id) {
      const row = rows.find((r) => r.id === id);
      return row ? { ...row } : null;
    },
    async listUploadsWithStatus(statuses) {
      return rows.filter((r) => statuses.includes(r.status)).map((r) => ({ ...r }));
    },
    async countUploadsSince(userId, since) {
      return rows.filter((r) => r.userId === userId && r.createdAt >= since).length;
    },
  };
}

const okExecute = async (_suite: Suite, _userId: number) => 77;

describe("submitUpload", () => {
  it("stores a valid upload as queued and schedules it", async () => {
    const store = memoryStore();
    const tasks: Array<() => Promise<void>> = [];
    const upload = await submitUpload(
      { userId: 1, filename: "demo.yaml", yaml: YAML_OK },
      { store, limits: LIMITS, dailyLimit: 25, enqueue: (t) => tasks.push(t), execute: okExecute },
    );
    expect(upload.status).toBe("queued");
    expect(upload.suiteName).toBe("demo");
    expect(tasks).toHaveLength(1);

    await tasks[0]();
    expect(store.rows[0]).toMatchObject({ status: "done", runId: 77 });
  });

  it("stores nothing for an invalid file", async () => {
    const store = memoryStore();
    await expect(
      submitUpload(
        { userId: 1, filename: "bad.yaml", yaml: "name: x\n" },
        { store, limits: LIMITS, dailyLimit: 25, enqueue: () => {}, execute: okExecute },
      ),
    ).rejects.toThrow();
    expect(store.rows).toHaveLength(0);
  });

  it("enforces the daily quota per user", async () => {
    const store = memoryStore();
    const now = new Date("2026-12-19T12:00:00Z");
    const deps = { store, limits: LIMITS, dailyLimit: 2, enqueue: () => {}, execute: okExecute, now };
    await submitUpload({ userId: 1, filename: "a.yaml", yaml: YAML_OK }, deps);
    await submitUpload({ userId: 1, filename: "a.yaml", yaml: YAML_OK }, deps);
    await expect(submitUpload({ userId: 1, filename: "a.yaml", yaml: YAML_OK }, deps)).rejects.toBeInstanceOf(QuotaExceededError);

    // Another user is not affected by the first user's usage.
    await expect(submitUpload({ userId: 2, filename: "a.yaml", yaml: YAML_OK }, deps)).resolves.toBeDefined();
  });

  it("does not count uploads older than 24 hours against the quota", async () => {
    const store = memoryStore();
    await submitUpload({ userId: 1, filename: "a.yaml", yaml: YAML_OK }, { store, limits: LIMITS, dailyLimit: 1, enqueue: () => {}, execute: okExecute });
    // The store stamps rows with the real clock, so age the first upload explicitly.
    store.rows[0].createdAt = new Date("2026-12-17T10:00:00Z");
    await expect(
      submitUpload({ userId: 1, filename: "a.yaml", yaml: YAML_OK }, { store, limits: LIMITS, dailyLimit: 1, enqueue: () => {}, execute: okExecute, now: new Date("2026-12-19T10:00:00Z") }),
    ).resolves.toBeDefined();
  });
});

describe("runUpload", () => {
  it("records the failure message when execution throws", async () => {
    const store = memoryStore();
    const upload = await store.createUpload({ userId: 1, filename: "a.yaml", suiteName: "demo", yaml: YAML_OK });
    await runUpload(upload.id, { store, limits: LIMITS, execute: async () => { throw new Error("Missing GEMINI_API_KEY"); } });
    expect(store.rows[0]).toMatchObject({ status: "failed", error: "Missing GEMINI_API_KEY" });
  });

  it("does nothing for uploads that already finished", async () => {
    const store = memoryStore();
    const upload = await store.createUpload({ userId: 1, filename: "a.yaml", suiteName: "demo", yaml: YAML_OK });
    await store.updateUpload(upload.id, { status: "done", runId: 5 });
    let called = false;
    await runUpload(upload.id, { store, limits: LIMITS, execute: async () => { called = true; return 1; } });
    expect(called).toBe(false);
  });
});

describe("recoverUploads", () => {
  it("fails interrupted runs and re-queues waiting ones", async () => {
    const store = memoryStore();
    const a = await store.createUpload({ userId: 1, filename: "a.yaml", suiteName: "a", yaml: YAML_OK });
    const b = await store.createUpload({ userId: 1, filename: "b.yaml", suiteName: "b", yaml: YAML_OK });
    await store.updateUpload(a.id, { status: "running" });

    const tasks: Array<() => Promise<void>> = [];
    const result = await recoverUploads({ store, limits: LIMITS, execute: okExecute, enqueue: (t) => tasks.push(t) });

    expect(result).toEqual({ requeued: 1, interrupted: 1 });
    expect(store.rows.find((r) => r.id === a.id)).toMatchObject({ status: "failed" });
    expect(store.rows.find((r) => r.id === b.id)?.status).toBe("queued");
    await tasks[0]();
    expect(store.rows.find((r) => r.id === b.id)).toMatchObject({ status: "done", runId: 77 });
  });
});

describe("SerialQueue", () => {
  it("runs tasks one after another, in order", async () => {
    const q = new SerialQueue();
    const order: string[] = [];
    const slow = async (name: string, ms: number) => {
      order.push(`${name}:start`);
      await new Promise((r) => setTimeout(r, ms));
      order.push(`${name}:end`);
    };
    q.enqueue(() => slow("a", 30));
    q.enqueue(() => slow("b", 5));
    await q.idle();
    expect(order).toEqual(["a:start", "a:end", "b:start", "b:end"]);
    expect(q.size).toBe(0);
  });

  it("keeps running after a task throws", async () => {
    const q = new SerialQueue();
    let ran = false;
    q.enqueue(async () => { throw new Error("boom"); });
    q.enqueue(async () => { ran = true; });
    await q.idle();
    expect(ran).toBe(true);
  });
});

describe("describeError", () => {
  it("shortens very long messages", () => {
    expect(describeError(new Error("x".repeat(2000))).length).toBeLessThanOrEqual(501);
  });
});
