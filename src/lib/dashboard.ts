import type { ScoreResult } from "./eval/models";

/** Plain shapes the dashboard needs. Keeps the view logic free of Prisma types so it can be tested. */
export interface RunSummary {
  id: number;
  suite: string;
  model: string;
  promptHash: string;
  gitSha: string | null;
  passRate: number;
  isBaseline: boolean;
  createdAt: Date;
}

export interface CaseSummary {
  caseId: string;
  passed: boolean;
  output: string;
  scores: string; // JSON array of ScoreResult
}

export interface CaseChange {
  caseId: string;
  reason: string;
  before: string;
  after: string;
}

export type Tone = "regress" | "improve" | "neutral";

export interface DashboardView {
  sameRun: boolean;
  delta: number;
  deltaPoints: number;
  passedNow: number;
  total: number;
  regressions: CaseChange[];
  improvements: CaseChange[];
  status: { label: string; tone: Tone };
}

export function failureReason(scores: string): string {
  const failing = (JSON.parse(scores) as ScoreResult[]).filter((s) => !s.passed);
  return failing.map((s) => `${s.scorer}: ${s.detail}`).join(" · ") || "no failing scorer recorded";
}

/** Compares run `b` (after) against run `a` (before), matching cases by id. */
export function buildDashboard(
  a: RunSummary,
  b: RunSummary,
  rowsA: CaseSummary[],
  rowsB: CaseSummary[],
): DashboardView {
  const before = new Map(rowsA.map((r) => [r.caseId, r]));
  const shared = rowsB.filter((r) => before.has(r.caseId));

  const regressions: CaseChange[] = shared
    .filter((r) => before.get(r.caseId)!.passed && !r.passed)
    .map((r) => ({
      caseId: r.caseId,
      reason: failureReason(r.scores),
      before: before.get(r.caseId)!.output,
      after: r.output,
    }));

  const improvements: CaseChange[] = shared
    .filter((r) => !before.get(r.caseId)!.passed && r.passed)
    .map((r) => ({
      caseId: r.caseId,
      reason: `was: ${failureReason(before.get(r.caseId)!.scores)}`,
      before: before.get(r.caseId)!.output,
      after: r.output,
    }));

  const sameRun = a.id === b.id;
  const delta = b.passRate - a.passRate;
  const status = sameRun
    ? { label: "Single run", tone: "neutral" as const }
    : regressions.length > 0
      ? { label: "Regressed", tone: "regress" as const }
      : improvements.length > 0
        ? { label: "Improved", tone: "improve" as const }
        : { label: "Unchanged", tone: "neutral" as const };

  return {
    sameRun,
    delta,
    deltaPoints: Math.round(delta * 100),
    passedNow: rowsB.filter((r) => r.passed).length,
    total: rowsB.length,
    regressions,
    improvements,
    status,
  };
}
