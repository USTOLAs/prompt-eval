
import { execSync } from "node:child_process";
import { loadBaseline, saveBaseline } from "./baseline";
import { loadConfig } from "./config";
import { loadSuite } from "./loader";
import type { RunResult } from "./models";
import { createProvider } from "./providers/factory";
import { Runner, type RunOptions } from "./runner";
import { compare, evaluateGate, type Comparison, type GateResult } from "./stats";
import { PrismaCache, saveRun } from "./store";

export interface RunRequest extends Pick<RunOptions, "model" | "judgeModel" | "onProgress"> {
  suitePath: string;
  useCache?: boolean;
  saveBaseline?: boolean;
}

export interface RunOutcome {
  runId: number;
  result: RunResult;
  comparison: Comparison | null;
  gate: GateResult;
}

function gitSha(): string | null {
  try {
    return execSync("git rev-parse --short HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    }).toString().trim();
  } catch {
    return null;
  }
}

export async function runAndStore(req: RunRequest): Promise<RunOutcome> {
  const cfg = loadConfig();

  if (req.useCache === false) {
    cfg.useCache = false;
  }

  const suite = loadSuite(req.suitePath);

  const provider = createProvider(cfg.provider);
  const judgeProvider = createProvider(cfg.judgeProvider);

  const runner = new Runner(
    provider,
    cfg,
    new PrismaCache(),
    judgeProvider
  );

  const baseline = req.saveBaseline
    ? null
    : loadBaseline(cfg.baselineDir, suite.name);

  const result = await runner.runSuite(suite, {
    model: req.model,
    judgeModel: req.judgeModel,
    onProgress: req.onProgress,
  });

  const runId = await saveRun(result, {
    gitSha: gitSha(),
    isBaseline: req.saveBaseline,
  });

  if (req.saveBaseline) {
    saveBaseline(cfg.baselineDir, result);
  }

  const comparison = baseline
    ? compare(result, baseline)
    : null;

  const gate = evaluateGate(
    result,
    cfg.thresholds,
    comparison
  );

  return { runId, result, comparison, gate };
}
