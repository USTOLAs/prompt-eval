import type { RunResult } from "./models";
import { casePassed, passRate } from "./models";

export interface Comparison {
  basePassRate: number;
  curPassRate: number;
  delta: number;
  ciLow: number;
  ciHigh: number;
  pValue: number;
  regressions: string[];
  improvements: string[];
}

export interface GateResult {
  ok: boolean;
  messages: string[];
}

export interface Thresholds {
  passRate: number;
  alpha: number;
}

/** Deterministic PRNG so bootstrap CIs are reproducible across CI runs. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Two-sided exact binomial test of k successes out of n at p = 0.5 (McNemar's exact test on discordant pairs). */
export function binomialTwoSidedP(k: number, n: number): number {
  if (n === 0) return 1;
  const lnFact = new Float64Array(n + 1);
  for (let i = 2; i <= n; i++) lnFact[i] = lnFact[i - 1] + Math.log(i);
  const lnChoose = (nn: number, r: number) => lnFact[nn] - lnFact[r] - lnFact[nn - r];
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += Math.exp(lnChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

export function compare(current: RunResult, baseline: RunResult, opts: { nBoot?: number; seed?: number } = {}): Comparison {
  const { nBoot = 10_000, seed = 0 } = opts;
  const base = new Map(baseline.cases.map((c) => [c.caseId, casePassed(c)]));
  const cur = new Map(current.cases.map((c) => [c.caseId, casePassed(c)]));
  const shared = [...base.keys()].filter((id) => cur.has(id)).sort();
  if (shared.length === 0) throw new Error("no shared case ids between current run and baseline");

  const diff = shared.map((id) => Number(cur.get(id)) - Number(base.get(id)));
  const n = diff.length;
  const delta = diff.reduce((a, b) => a + b, 0) / n;

  const rand = mulberry32(seed);
  const boots: number[] = [];
  for (let b = 0; b < nBoot; b++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += diff[Math.floor(rand() * n)];
    boots.push(sum / n);
  }
  boots.sort((a, b) => a - b);
  const ciLow = boots[Math.floor(0.025 * nBoot)];
  const ciHigh = boots[Math.min(nBoot - 1, Math.floor(0.975 * nBoot))];

  const worse = diff.filter((d) => d < 0).length;
  const better = diff.filter((d) => d > 0).length;
  const pValue = worse + better === 0 ? 1 : binomialTwoSidedP(Math.min(worse, better), worse + better);

  const mean = (xs: boolean[]) => xs.filter(Boolean).length / xs.length;
  return {
    basePassRate: mean(shared.map((id) => base.get(id)!)),
    curPassRate: mean(shared.map((id) => cur.get(id)!)),
    delta,
    ciLow,
    ciHigh,
    pValue,
    regressions: shared.filter((id) => base.get(id) && !cur.get(id)),
    improvements: shared.filter((id) => !base.get(id) && cur.get(id)),
  };
}

export function evaluateGate(current: RunResult, thresholds: Thresholds, comparison?: Comparison | null): GateResult {
  const messages: string[] = [];
  let ok = true;
  const rate = passRate(current);
  if (rate < thresholds.passRate) {
    ok = false;
    messages.push(`pass rate ${pct(rate)} is below the ${pct(thresholds.passRate)} threshold`);
  }
  if (!comparison) {
    messages.push("no baseline: checked against threshold only");
  } else if (comparison.delta < 0 && comparison.pValue < thresholds.alpha) {
    ok = false;
    messages.push(
      `significant regression: delta ${signedPct(comparison.delta)} (p=${comparison.pValue.toFixed(4)}), ` +
        `regressed cases: ${comparison.regressions.join(", ")}`,
    );
  }
  if (ok && messages.length === 0) messages.push("gate passed");
  return { ok, messages };
}

export function buildReport(result: RunResult, comparison?: Comparison | null, gate?: GateResult | null): string {
  const passed = result.cases.filter(casePassed).length;
  const lines = [
    `## prompt-eval: ${result.suite}`,
    "",
    `- Model: \`${result.model}\``,
    `- Pass rate: **${pct(passRate(result))}** (${passed}/${result.cases.length})`,
  ];
  if (comparison) {
    lines.push(
      "",
      "| Metric | Baseline | Current | Delta (95% CI) | McNemar p |",
      "|---|---|---|---|---|",
      `| Pass rate | ${pct(comparison.basePassRate)} | ${pct(comparison.curPassRate)} | ` +
        `${signedPct(comparison.delta)} (${signedPct(comparison.ciLow)} to ${signedPct(comparison.ciHigh)}) | ` +
        `${comparison.pValue.toFixed(4)} |`,
    );
    if (comparison.regressions.length) lines.push("", `**Regressions:** ${comparison.regressions.map((c) => `\`${c}\``).join(", ")}`);
    if (comparison.improvements.length) lines.push("", `**Improvements:** ${comparison.improvements.map((c) => `\`${c}\``).join(", ")}`);
  }
  if (gate) {
    lines.push("", `**Gate:** ${gate.ok ? "PASS" : "FAIL"}`, ...gate.messages.map((m) => `- ${m}`));
  }
  return lines.join("\n");
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const signedPct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
