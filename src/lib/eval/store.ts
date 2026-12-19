import { prisma } from "../db";
import type { Cache } from "./cache";
import { casePassed, passRate, type RunResult } from "./models";

/** Persists a run and its cases. Saving a new baseline clears the flag on the previous one. */
export async function saveRun(
  run: RunResult,
  opts: { gitSha?: string | null; isBaseline?: boolean; userId?: number | null } = {},
): Promise<number> {
  const isBaseline = opts.isBaseline ?? false;
  return prisma.$transaction(async (tx) => {
    if (isBaseline) {
      await tx.run.updateMany({ where: { suite: run.suite, isBaseline: true }, data: { isBaseline: false } });
    }
    const row = await tx.run.create({
      data: {
        suite: run.suite,
        model: run.model,
        promptHash: run.promptHash,
        gitSha: opts.gitSha ?? null,
        passRate: passRate(run),
        isBaseline,
        userId: opts.userId ?? null,
        cases: {
          create: run.cases.map((c) => ({
            caseId: c.caseId,
            passed: casePassed(c),
            output: c.output,
            scores: JSON.stringify(c.scores),
            latencyMs: c.latencyMs,
            cached: c.cached,
          })),
        },
      },
    });
    return row.id;
  });
}

/** Cache backed by the CacheEntry table, so responses survive across CLI and web processes. */
export class PrismaCache implements Cache {
  async get(key: string) {
    const row = await prisma.cacheEntry.findUnique({ where: { key } });
    return row ? JSON.parse(row.value) : null;
  }

  async set(key: string, value: unknown) {
    const serialised = JSON.stringify(value);
    await prisma.cacheEntry.upsert({
      where: { key },
      create: { key, value: serialised },
      update: { value: serialised },
    });
  }
}
