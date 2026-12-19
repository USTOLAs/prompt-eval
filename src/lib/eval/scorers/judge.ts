import type { Cache } from "../cache";
import { cacheKey } from "../cache";
import type { ScoreResult } from "../models";
import type { Provider } from "../providers/types";

export const JUDGE_TEMPLATE = `You are grading an AI assistant's response against a rubric.

<rubric>
{rubric}
</rubric>

<input>
{input}
</input>

<response>
{output}
</response>

Score the response from 1 (fails the rubric) to 5 (fully meets it).
Reply with ONLY a JSON object: {"score": <integer 1-5>, "reason": "<one sentence>"}`;

export interface JudgeContext {
  provider: Provider;
  model: string;
  temperature: number;
  runs: number;
  /** Output budget per judge call. Thinking models draw on it too. */
  maxTokens?: number;
  cache?: Cache | null;
}

export interface Judgment {
  score: number;
  reason: string;
}

export function parseJudgment(text: string): Judgment {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`judge returned no JSON: ${text.slice(0, 200)}`);
  const data = JSON.parse(match[0]);
  const score = Number(data.score);
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    throw new Error(`judge score out of range: ${data.score}`);
  }
  return { score, reason: String(data.reason ?? "") };
}

async function oneRun(prompt: string, runIdx: number, ctx: JudgeContext): Promise<Judgment> {
  const key = cacheKey({ kind: "judge", model: ctx.model, temperature: ctx.temperature, run: runIdx, prompt });
  const hit = ctx.cache ? await ctx.cache.get(key) : null;
  if (hit) return hit as Judgment;

  const comp = await ctx.provider.complete(prompt, {
    model: ctx.model,
    temperature: ctx.temperature,
    maxTokens: ctx.maxTokens ?? 1024,
  });
  const judgment = parseJudgment(comp.text);
  if (ctx.cache) await ctx.cache.set(key, judgment);
  return judgment;
}

/** Runs the judge `ctx.runs` times. Verdict is the majority, score is the median, detail reports agreement. */
export async function judgeScore(
  output: string,
  params: Record<string, any>,
  caseInput: string,
  ctx: JudgeContext,
): Promise<ScoreResult> {
  const minScore = Number(params.min_score ?? 4);
  // Function replacers keep `$` sequences in model output from being treated as replacement patterns.
  const prompt = JUDGE_TEMPLATE.replace("{rubric}", () => String(params.rubric))
    .replace("{input}", () => caseInput)
    .replace("{output}", () => output);

  const runs = await Promise.all(Array.from({ length: ctx.runs }, (_, i) => oneRun(prompt, i, ctx)));
  const scores = runs.map((r) => r.score);
  const verdicts = scores.map((s) => s >= minScore);
  const yes = verdicts.filter(Boolean).length;
  const majority = yes > verdicts.length / 2;
  const agreement = verdicts.filter((v) => v === majority).length / verdicts.length;

  const sorted = [...scores].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];

  return {
    scorer: "judge",
    passed: majority,
    score: median,
    detail: `scores=[${scores.join(",")}] agreement=${agreement.toFixed(2)} reason=${JSON.stringify(runs[0].reason)}`,
  };
}
