import { existsSync, readFileSync } from "node:fs";
import YAML from "yaml";

export type ProviderName = "anthropic" | "gemini" | "intellect";
const PROVIDERS: readonly ProviderName[] = ["anthropic", "gemini", "intellect"];

/** Default model per provider, used when no model is configured. */
export const DEFAULT_MODEL: Record<ProviderName, string> = {
  anthropic: "claude-haiku-5-5",
  gemini: "gemini-3.5-flash",
  intellect: "intellect-4:free",
};

/** Default judge model per provider. The judge should be at least as strong as the model under test. */
export const DEFAULT_JUDGE_MODEL: Record<ProviderName, string> = {
  anthropic: "claude-sonnet-5-5",
  gemini: "gemini-3.5-flash",
  intellect: "intellect-4:free",
};

export interface Thresholds {
  passRate: number;
  alpha: number;
}

export interface EvalConfig {
  provider: ProviderName;
  model: string;
  judgeProvider: ProviderName;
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

function readNumber(name: string, fallback: number, env: NodeJS.ProcessEnv): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
}

function readBoolean(name: string, fallback: boolean, env: NodeJS.ProcessEnv): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === "") return fallback;
  if (["true", "1", "yes", "on"].includes(raw)) return true;
  if (["false", "0", "no", "off"].includes(raw)) return false;
  throw new Error(`${name} must be true or false, got "${env[name]}"`);
}

function readString(name: string, fallback: string, env: NodeJS.ProcessEnv): string {
  const raw = env[name]?.trim();
  return raw ? raw : fallback;
}

function readProvider(name: string, fallback: ProviderName, env: NodeJS.ProcessEnv): ProviderName {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === "") return fallback;
  if ((PROVIDERS as readonly string[]).includes(raw)) return raw as ProviderName;
  throw new Error(`${name} must be one of ${PROVIDERS.join(", ")}, got "${env[name]}"`);
}

/**
 * Precedence: environment variable > config/default.yaml > built-in default.
 *
 * The judge provider follows the model's provider unless EVAL_JUDGE_PROVIDER is set,
 * and each provider has its own default model name, so setting only EVAL_PROVIDER works.
 * JUDGE_MODEL is accepted as an alias for EVAL_JUDGE_MODEL.
 */
export function loadConfig(
  path = "config/default.yaml",
  env: NodeJS.ProcessEnv = process.env,
): EvalConfig {
  const raw = existsSync(path) ? (YAML.parse(readFileSync(path, "utf8")) ?? {}) : {};
  const fileThresholds = { passRate: 0.9, alpha: 0.05, ...(raw.thresholds ?? {}) };

  const provider = readProvider("EVAL_PROVIDER", raw.provider ?? "anthropic", env);
  const judgeProvider = readProvider("EVAL_JUDGE_PROVIDER", raw.judgeProvider ?? provider, env);

  const cfg: EvalConfig = {
    provider,
    model: readString("EVAL_MODEL", raw.model ?? DEFAULT_MODEL[provider], env),
    judgeProvider,
    judgeModel: readString(
      "EVAL_JUDGE_MODEL",
      readString("JUDGE_MODEL", raw.judgeModel ?? DEFAULT_JUDGE_MODEL[judgeProvider], env),
      env,
    ),
    temperature: readNumber("EVAL_TEMPERATURE", raw.temperature ?? 0, env),
    judgeTemperature: readNumber("EVAL_JUDGE_TEMPERATURE", raw.judgeTemperature ?? 0.5, env),
    judgeRuns: readNumber("EVAL_JUDGE_RUNS", raw.judgeRuns ?? 3, env),
    maxTokens: readNumber("EVAL_MAX_TOKENS", raw.maxTokens ?? 2048, env),
    maxConcurrency: readNumber("EVAL_MAX_CONCURRENCY", raw.maxConcurrency ?? 8, env),
    useCache: readBoolean("EVAL_USE_CACHE", raw.useCache ?? true, env),
    baselineDir: readString("EVAL_BASELINE_DIR", raw.baselineDir ?? "baselines", env),
    thresholds: {
      passRate: readNumber("EVAL_PASS_RATE_THRESHOLD", fileThresholds.passRate, env),
      alpha: readNumber("EVAL_ALPHA", fileThresholds.alpha, env),
    },
  };

  validate(cfg);
  return cfg;
}

function validate(cfg: EvalConfig): void {
  const fail = (msg: string) => {
    throw new Error(`invalid configuration: ${msg}`);
  };
  if (cfg.judgeRuns < 1 || !Number.isInteger(cfg.judgeRuns)) fail("EVAL_JUDGE_RUNS must be a positive integer");
  if (cfg.maxConcurrency < 1 || !Number.isInteger(cfg.maxConcurrency)) fail("EVAL_MAX_CONCURRENCY must be a positive integer");
  if (cfg.maxTokens < 1 || !Number.isInteger(cfg.maxTokens)) fail("EVAL_MAX_TOKENS must be a positive integer");
  for (const [name, t] of [["EVAL_TEMPERATURE", cfg.temperature], ["EVAL_JUDGE_TEMPERATURE", cfg.judgeTemperature]] as const) {
    if (t < 0 || t > 1) fail(`${name} must be between 0 and 1`);
  }
  if (cfg.thresholds.passRate < 0 || cfg.thresholds.passRate > 1) fail("EVAL_PASS_RATE_THRESHOLD must be between 0 and 1");
  if (cfg.thresholds.alpha <= 0 || cfg.thresholds.alpha >= 1) fail("EVAL_ALPHA must be between 0 and 1");
}
