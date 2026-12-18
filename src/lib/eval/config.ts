
import { existsSync, readFileSync } from "node:fs";
import YAML from "yaml";

export type ProviderName = "anthropic" | "gemini";

export interface Thresholds {
  passRate: number;
  alpha: number;
}

export interface EvalConfig {
  provider: ProviderName;
  judgeProvider: ProviderName;
  model: string;
  judgeModel: string;
  temperature: number;
  judgeTemperature: number;
  judgeRuns: number;
  maxTokens: number;
  maxConcurrency: number;
  useCache: boolean;
  baselineDir: string;
  thresholds: Thresholds;
}

export function loadConfig(path = "config/default.yaml"): EvalConfig {
  const raw = existsSync(path)
    ? YAML.parse(readFileSync(path, "utf8")) ?? {}
    : {};

  
const cfg: EvalConfig = {
  provider: "anthropic",
  judgeProvider: "anthropic",
  model: "claude-haiku-5-5",
  judgeModel: "claude-sonnet-5-5",
  temperature: 0,
  judgeTemperature: 0.5,
  judgeRuns: 3,
  maxTokens: 1024,
  maxConcurrency: 8,
  useCache: true,
  baselineDir: "baselines",
  ...raw,
  thresholds: {
    passRate: 0.9,
    alpha: 0.05,
    ...(raw.thresholds ?? {}),
  },
};


  cfg.provider = (
    process.env.EVAL_PROVIDER ?? cfg.provider
  ) as ProviderName;

  cfg.judgeProvider = (
    process.env.EVAL_JUDGE_PROVIDER ??
    raw.judgeProvider ??
    cfg.provider
  ) as ProviderName;

  cfg.model = process.env.EVAL_MODEL ?? cfg.model;

  cfg.judgeModel =
    process.env.EVAL_JUDGE_MODEL ??
    process.env.JUDGE_MODEL ??
    raw.judgeModel ??
    cfg.model;

  return cfg;
}
