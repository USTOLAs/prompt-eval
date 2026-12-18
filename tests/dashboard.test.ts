import { describe, expect, it } from "vitest";
import { buildDashboard, type CaseSummary, type RunSummary } from "../src/lib/dashboard";

const run = (id: number, passRate: number, isBaseline = false): RunSummary => ({
  id,
  suite: "s",
  model: "m",
  promptHash: "h",
  gitSha: null,
  passRate,
  isBaseline,
  createdAt: new Date("2026-12-01T00:00:00+05:30"),
});

const row = (caseId: string, passed: boolean, output = "out"): CaseSummary => ({
  caseId,
  passed,
  output,
  scores: JSON.stringify([{ scorer: "forbidden", passed, detail: passed ? "ok" : "found=[\"60 days\"]" }]),
});

describe("buildDashboard", () => {
  it("separates regressions from improvements", () => {
    const a = run(1, 0.5, true);
    const b = run(2, 0.5);
    const before = [row("x", true), row("y", false), row("z", true)];
    const after = [row("x", false, "bad"), row("y", true, "good"), row("z", true)];

    const view = buildDashboard(a, b, before, after);
    expect(view.regressions.map((c) => c.caseId)).toEqual(["x"]);
    expect(view.regressions[0].reason).toContain("forbidden");
    expect(view.regressions[0].after).toBe("bad");
    expect(view.improvements.map((c) => c.caseId)).toEqual(["y"]);
    expect(view.status.tone).toBe("regress");
  });

  it("reports the change in whole points", () => {
    const view = buildDashboard(run(1, 0.833), run(2, 0.75), [row("a", true)], [row("a", true)]);
    expect(view.deltaPoints).toBe(-8);
    expect(view.passedNow).toBe(1);
    expect(view.total).toBe(1);
  });

  it("marks the same run as a single run", () => {
    const r = run(3, 1);
    const view = buildDashboard(r, r, [row("a", true)], [row("a", true)]);
    expect(view.sameRun).toBe(true);
    expect(view.status.label).toBe("Single run");
  });

  it("ignores cases that only exist in one run", () => {
    const view = buildDashboard(run(1, 1), run(2, 0), [row("old", true)], [row("new", false)]);
    expect(view.regressions).toEqual([]);
    expect(view.status.label).toBe("Unchanged");
  });
});
