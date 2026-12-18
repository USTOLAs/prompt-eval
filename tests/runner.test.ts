import { describe, expect, it } from "vitest";
import { MemoryCache } from "../src/lib/eval/cache";
import type { EvalConfig } from "../src/lib/eval/config";
import { loadSuite, renderPrompt } from "../src/lib/eval/loader";
import { MockProvider } from "../src/lib/eval/providers/mock";
import { Runner } from "../src/lib/eval/runner";

const cfg: EvalConfig = {
  provider:"gemini",
  judgeProvider:"gemini",
  model: "gemini-3.5-flash",
  judgeModel: "j",
  temperature: 0,
  judgeTemperature: 0.5,
  judgeRuns: 1,
  maxTokens: 100,
  maxConcurrency: 4,
  useCache: true,
  baselineDir: "baselines",
  thresholds: { passRate: 0.9, alpha: 0.05 },
};

// The judge template contains "grading"; the generation prompt does not.
const responder = (prompt: string) =>
  prompt.includes("grading")
    ? '{"score": 5, "reason": "ok"}'
    : "Returns are accepted within 30 days. Express shipping arrives next day.";

describe("Runner", () => {
  it("scores every case and serves the second run from cache", async () => {
    const suite = loadSuite("evals/suites/summarize.yaml");
    const runner = new Runner(new MockProvider(responder), cfg, new MemoryCache());

    const first = await runner.runSuite(suite);
    expect(first.cases).toHaveLength(suite.cases.length);
    expect(first.cases.some((c) => c.cached)).toBe(false);

    const second = await runner.runSuite(suite);
    expect(second.cases.every((c) => c.cached)).toBe(true);
  });

  it("changes the prompt hash when the prompt changes", async () => {
    const suite = loadSuite("evals/suites/summarize.yaml");
    const runner = new Runner(new MockProvider(responder), { ...cfg, useCache: false });
    const a = await runner.runSuite(suite);
    const b = await runner.runSuite({ ...suite, promptText: suite.promptText + "\n" });
    expect(a.promptHash).not.toBe(b.promptHash);
  });
});

describe("renderPrompt", () => {
  it("does not interpret $ sequences in values", () => {
    expect(renderPrompt("cost: {{x}}", { x: "$& $1" })).toBe("cost: $& $1");
  });
});
