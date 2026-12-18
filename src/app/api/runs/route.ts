import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { runAndStore } from "@/lib/eval/service";

export const runtime = "nodejs";
export const maxDuration = 300;

const SUITE_NAME = /^[a-z0-9_-]+$/;

export async function GET() {
  const runs = await prisma.run.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, suite: true, model: true, passRate: true, isBaseline: true, gitSha: true, createdAt: true },
  });
  return NextResponse.json(runs);
}

/** POST { "suite": "summarize" } runs evals/suites/summarize.yaml and stores the result. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { suite?: unknown } | null;
  const suite = typeof body?.suite === "string" ? body.suite : "";
  if (!SUITE_NAME.test(suite)) {
    return NextResponse.json({ error: "suite must be a suite name like \"summarize\"" }, { status: 400 });
  }

  try {
    const outcome = await runAndStore({ suitePath: `evals/suites/${suite}.yaml` });
    return NextResponse.json({
      runId: outcome.runId,
      passRate: outcome.result.cases.filter((c) => c.scores.every((s) => s.passed)).length / outcome.result.cases.length,
      regressions: outcome.comparison?.regressions ?? [],
      gate: outcome.gate,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "run failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
