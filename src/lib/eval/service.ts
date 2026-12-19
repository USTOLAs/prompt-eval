import { execSync } from "node:child_process";
import { loadBaseline, saveBaseline } from "./baseline";
import { loadConfig } from "./config";
import { loadSuite } from "./loader";
import type { RunResult, Suite } from "./models";
import { createProvider } from "./providers/factory";
import { Runner, type RunOptions } from "./runner";
import { compare, evaluateGate, type Comparison, type GateResult } from "./stats";
import { PrismaCache, saveRun } from "./store";

export interface RunOutcome {
  runId: number;
  result: RunResult;
  comparison: Comparison | null;
  gate: GateResult;
}

export interface SuiteRunOptions extends Pick<RunOptions, "model" | "judgeModel" | "onProgress"> {
  useCache?: boolean;
  saveBaseline?: boolean;
  /** Compare with the committed baseline of the same name. Uploads turn this off. */
  compareToBaseline?: boolean;
  userId?: number | null;
}

export interface RunRequest extends SuiteRunOptions {
  suitePath: string;
}

function gitSha(): string | null {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return null;
  }
}

/** Runs an already-loaded suite, stores the result, and evaluates the gate. Used by the CLI, the API and uploads. */
export async function runSuiteAndStore(suite: Suite, opts: SuiteRunOptions = {}): Promise<RunOutcome> {
  const cfg = loadConfig();
  if (opts.useCache === false) cfg.useCache = false;

  const runner = new Runner(
    createProvider(cfg.provider),
    cfg,
    new PrismaCache(),
    createProvider(cfg.judgeProvider),
  );

  const useBaseline = !opts.saveBaseline && opts.compareToBaseline !== false;
  const baseline = useBaseline ? loadBaseline(cfg.baselineDir, suite.name) : null;

  const result = await runner.runSuite(suite, {
    model: opts.model,
    judgeModel: opts.judgeModel,
    onProgress: opts.onProgress,
  });

  const runId = await saveRun(result, {
    gitSha: gitSha(),
    isBaseline: opts.saveBaseline,
    userId: opts.userId ?? null,
  });

  if (opts.saveBaseline) {
    saveBaseline(cfg.baselineDir, result);
  }

  const comparison = baseline ? compare(result, baseline) : null;
  const gate = evaluateGate(result, cfg.thresholds, comparison);
  return { runId, result, comparison, gate };
}

/** Loads a suite file from the repository and runs it. Used by the CLI. */
export async function runAndStore(req: RunRequest): Promise<RunOutcome> {
  return runSuiteAndStore(loadSuite(req.suitePath), req);
}
