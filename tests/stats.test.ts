import { describe, expect, it } from "vitest";
import { binomialTwoSidedP, compare, evaluateGate } from "../src/lib/eval/stats";
import type { CaseResult, RunResult } from "../src/lib/eval/models";

const mk = (results: Record<string, boolean>): RunResult => ({
  suite: "s",
  model: "m",
  promptHash: "h",
  cases: Object.entries(results).map(([caseId, ok]): CaseResult => ({
    caseId,
    output: "",
    scores: [{ scorer: "x", passed: ok, detail: "" }],
    latencyMs: 0,
    cached: false,
  })),
});

describe("binomialTwoSidedP", () => {
  it("is 1 when outcomes are balanced", () => {
    expect(binomialTwoSidedP(0, 0)).toBe(1);
    expect(binomialTwoSidedP(5, 10)).toBeCloseTo(1, 6);
  });
  it("matches the exact value for 0 of 10", () => {
    expect(binomialTwoSidedP(0, 10)).toBeCloseTo(2 / 1024, 6);
  });
});

describe("compare", () => {
  it("detects regressions and improvements", () => {
    const base = mk(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`c${i}`, true])));
    const cur = mk({ ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`c${i}`, true])), c0: false, c1: false });
    const comp = compare(cur, base);
    expect(comp.regressions).toEqual(["c0", "c1"]);
    expect(comp.improvements).toEqual([]);
    expect(comp.delta).toBeLessThan(0);
  });

  it("reports no change as not significant", () => {
    const run = mk({ a: true, b: false });
    const comp = compare(run, run);
    expect(comp.pValue).toBe(1);
    expect(comp.delta).toBe(0);
  });

  it("fails the gate on a significant regression", () => {
    const base = mk(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`c${i}`, true])));
    const cur = mk(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`c${i}`, i >= 10])));
    const comp = compare(cur, base);
    expect(comp.pValue).toBeLessThan(0.05);
    expect(evaluateGate(cur, { passRate: 0.5, alpha: 0.05 }, comp).ok).toBe(false);
  });

  it("passes the gate when nothing regressed", () => {
    const base = mk(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`c${i}`, true])));
    expect(evaluateGate(base, { passRate: 0.9, alpha: 0.05 }, compare(base, base)).ok).toBe(true);
  });
});
