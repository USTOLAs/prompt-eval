import type { ScoreResult } from "../models";

type Params = Record<string, any>;

const prep = (s: string, caseSensitive: boolean) => (caseSensitive ? s : s.toLowerCase());

function stripFence(text: string): string {
  const t = text.trim();
  return t.startsWith("```") ? t.replace(/^```(?:json)?\s*|\s*```$/g, "") : t;
}

export function containsAll(output: string, p: Params): ScoreResult {
  const cs = Boolean(p.case_sensitive);
  const hay = prep(output, cs);
  const missing = (p.values as string[]).filter((v) => !hay.includes(prep(v, cs)));
  return {
    scorer: "contains_all",
    passed: missing.length === 0,
    detail: missing.length ? `missing=${JSON.stringify(missing)}` : "ok",
  };
}

export function containsAny(output: string, p: Params): ScoreResult {
  const cs = Boolean(p.case_sensitive);
  const hay = prep(output, cs);
  const found = (p.values as string[]).some((v) => hay.includes(prep(v, cs)));
  return {
    scorer: "contains_any",
    passed: found,
    detail: found ? "ok" : `none of ${JSON.stringify(p.values)}`,
  };
}

export function forbidden(output: string, p: Params): ScoreResult {
  const cs = Boolean(p.case_sensitive);
  const hay = prep(output, cs);
  const hits = (p.values as string[]).filter((v) => hay.includes(prep(v, cs)));
  return {
    scorer: "forbidden",
    passed: hits.length === 0,
    detail: hits.length ? `found=${JSON.stringify(hits)}` : "ok",
  };
}

export function regex(output: string, p: Params): ScoreResult {
  const re = new RegExp(p.pattern, p.case_sensitive === false ? "i" : "");
  return { scorer: "regex", passed: re.test(output), detail: String(p.pattern) };
}

export function jsonValid(output: string, p: Params): ScoreResult {
  let data: unknown;
  try {
    data = JSON.parse(stripFence(output));
  } catch (e) {
    return { scorer: "json_valid", passed: false, detail: `invalid JSON: ${(e as Error).message}` };
  }
  const required: string[] = p.required_keys ?? [];
  const isObject = typeof data === "object" && data !== null && !Array.isArray(data);
  const missing = required.filter((k) => !isObject || !(k in (data as object)));
  return {
    scorer: "json_valid",
    passed: missing.length === 0,
    detail: missing.length ? `missing keys=${JSON.stringify(missing)}` : "ok",
  };
}

export function maxWords(output: string, p: Params): ScoreResult {
  const n = output.trim().split(/\s+/).filter(Boolean).length;
  return { scorer: "max_words", passed: n <= Number(p.limit), score: n, detail: `${n} words` };
}

export function exact(output: string, p: Params): ScoreResult {
  const ok = output.trim() === String(p.expected).trim();
  return { scorer: "exact", passed: ok, detail: ok ? "ok" : "output differs from expected" };
}

export const DETERMINISTIC: Record<string, (output: string, params: Params) => ScoreResult> = {
  contains_all: containsAll,
  contains_any: containsAny,
  forbidden,
  regex,
  json_valid: jsonValid,
  max_words: maxWords,
  exact,
};
