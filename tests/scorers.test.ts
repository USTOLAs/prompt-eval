import { describe, expect, it } from "vitest";
import { evaluate } from "../src/lib/eval/scorers";
import { containsAll, forbidden, jsonValid, maxWords } from "../src/lib/eval/scorers/deterministic";
import { parseJudgment } from "../src/lib/eval/scorers/judge";

describe("deterministic scorers", () => {
  it("containsAll is case-insensitive by default", () => {
    expect(containsAll("Returns within 30 DAYS.", { values: ["30 days"] }).passed).toBe(true);
  });

  it("containsAll reports what is missing", () => {
    const r = containsAll("nothing here", { values: ["30 days"] });
    expect(r.passed).toBe(false);
    expect(r.detail).toContain("30 days");
  });

  it("forbidden flags a hit", () => {
    expect(forbidden("I cannot help", { values: ["cannot"] }).passed).toBe(false);
  });

  it("jsonValid strips code fences and checks required keys", () => {
    const out = '```json\n{"a": 1, "b": 2}\n```';
    expect(jsonValid(out, { required_keys: ["a", "b"] }).passed).toBe(true);
    expect(jsonValid(out, { required_keys: ["c"] }).passed).toBe(false);
  });

  it("jsonValid rejects non-JSON", () => {
    expect(jsonValid("not json", {}).passed).toBe(false);
  });

  it("maxWords enforces the limit", () => {
    expect(maxWords("one two three", { limit: 3 }).passed).toBe(true);
    expect(maxWords("one two three four", { limit: 3 }).passed).toBe(false);
  });
});

describe("judge parsing", () => {
  it("extracts score and reason from surrounding prose", () => {
    expect(parseJudgment('Sure: {"score": 4, "reason": "good"}')).toEqual({ score: 4, reason: "good" });
  });

  it("rejects out-of-range scores", () => {
    expect(() => parseJudgment('{"score": 9, "reason": "x"}')).toThrow();
  });
});

describe("evaluate", () => {
  it("throws on unknown expectation types", async () => {
    await expect(evaluate([{ type: "nope" }], "x", "in")).rejects.toThrow("unknown expectation");
  });

  it("throws when a judge is needed but absent", async () => {
    await expect(evaluate([{ type: "judge", rubric: "x" }], "x", "in", null)).rejects.toThrow("judge");
  });
});
