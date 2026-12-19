import type { Cache } from "./cache";
import { cacheKey } from "./cache";
import { mapLimit } from "./concurrency";
import type { EvalConfig } from "./config";
import { renderPrompt } from "./loader";
import { evaluate } from "./scorers";
import type { JudgeContext } from "./scorers/judge";
import type { CaseResult, RunResult, Suite } from "./models";
import type { Provider } from "./providers/types";
import { createHash } from "node:crypto";

export interface RunOptions {
  model?: string;
  judgeModel?: string;
  onProgress?: (done: number, total: number) => void;
}

/** Runs every case in a suite with bounded parallelism and response caching. */
export class Runner {
  private cache: Cache | null;
  private judgeProvider: Provider;

  constructor(
    private provider: Provider,
    private cfg: EvalConfig,
    cache: Cache | null = null,
    judgeProvider?: Provider,
  ) {
    this.cache = cfg.useCache ? cache : null;
    this.judgeProvider = judgeProvider ?? provider;
  }

  async runSuite(suite: Suite, opts: RunOptions = {}): Promise<RunResult> {
    const model = opts.model ?? this.cfg.model;
    const judge: JudgeContext = {
      provider: this.judgeProvider,
      model: opts.judgeModel ?? this.cfg.judgeModel,
      temperature: this.cfg.judgeTemperature,
      runs: this.cfg.judgeRuns,
      maxTokens: this.cfg.maxTokens,
      cache: this.cache,
    };

    let done = 0;
    const cases: CaseResult[] = await mapLimit(suite.cases, this.cfg.maxConcurrency, async (c) => {
      const prompt = renderPrompt(suite.promptText, c.vars);
      const { output, latencyMs, cached } = await this.generate(prompt, model);
      const scores = await evaluate(c.expect, output, Object.values(c.vars).join("\n"), judge);
      done++;
      opts.onProgress?.(done, suite.cases.length);
      return { caseId: c.id, output, scores, latencyMs, cached };
    });

    return {
      suite: suite.name,
      model,
      promptHash: createHash("sha256").update(suite.promptText).digest("hex").slice(0, 12),
      cases,
    };
  }

  private async generate(prompt: string, model: string) {
    const key = cacheKey({
      kind: "gen",
      model,
      temperature: this.cfg.temperature,
      maxTokens: this.cfg.maxTokens,
      prompt,
    });

    if (this.cache) {
      const hit = (await this.cache.get(key)) as { text: string } | null;
      if (hit) return { output: hit.text, latencyMs: 0, cached: true };
    }

    const t0 = performance.now();
    const comp = await this.provider.complete(prompt, {
      model,
      temperature: this.cfg.temperature,
      maxTokens: this.cfg.maxTokens,
    });
    const latencyMs = performance.now() - t0;
    if (this.cache) await this.cache.set(key, { text: comp.text });
    return { output: comp.text, latencyMs, cached: false };
  }
}
