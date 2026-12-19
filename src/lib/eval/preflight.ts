
import type { EvalConfig, ProviderName } from "./config";

export interface Problem {
  level: "error" | "warning";
  message: string;
}

const KEY_NAMES: Record<ProviderName, string[]> = {
  anthropic: ["ANTHROPIC_API_KEY"],
  gemini: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  intellect: ["OPENROUTER_API_KEY"],
};

/** Infers the provider a model name belongs to, or null if unknown. */
export function providerForModel(model: string): ProviderName | null {
  if (/^gemini[-.]/i.test(model)) return "gemini";
  if (/^claude[-.]/i.test(model)) return "anthropic";
  return null;
}

/** Checks configuration before making API calls. */
export function preflight(
  cfg: EvalConfig,
  env: NodeJS.ProcessEnv = process.env
): Problem[] {
  const problems: Problem[] = [];

  const roles = [
    {
      role: "Model under test",
      provider: cfg.provider,
      model: cfg.model,
      vars: "EVAL_PROVIDER / EVAL_MODEL",
    },
    {
      role: "Judge",
      provider: cfg.judgeProvider,
      model: cfg.judgeModel,
      vars: "EVAL_JUDGE_PROVIDER / EVAL_JUDGE_MODEL",
    },
  ];

  for (const r of roles) {
    const names = KEY_NAMES[r.provider];

    if (!names.some((n) => env[n]?.trim())) {
      problems.push({
        level: "error",
        message: `${r.role} uses ${r.provider}, but ${names.join(
          " or "
        )} is empty. Add it to .env.`,
      });
    }

    const implied = providerForModel(r.model);

    if (implied && implied !== r.provider) {
      problems.push({
        level: "error",
        message: `${r.vars}: model "${r.model}" is a ${implied} model, but the provider is ${r.provider}. Fix one of them.`,
      });
    }
  }

  return problems;
}
