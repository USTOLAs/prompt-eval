import YAML from "yaml";
import type { Case, Expectation, Suite } from "./models";
import { SCORER_TYPES } from "./scorers";

export interface UploadLimits {
  maxBytes: number;
  maxCases: number;
}

/** Raised when an uploaded suite is invalid. `problems` lists every issue found, in plain language. */
export class SuiteValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(problems.join("; "));
    this.name = "SuiteValidationError";
  }
}

const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/**
 * Parses and checks a suite uploaded from the website. Unlike the CLI loader, uploads must put the
 * prompt inline (`prompt_text`). File paths are refused, so a user cannot make the server read
 * arbitrary files.
 */
export function parseUploadedSuite(text: string, limits: UploadLimits): Suite {
  if (Buffer.byteLength(text, "utf8") > limits.maxBytes) {
    throw new SuiteValidationError([`the file is larger than ${Math.round(limits.maxBytes / 1024)} KB`]);
  }

  let raw: unknown;
  try {
    raw = YAML.parse(text);
  } catch (err) {
    const first = err instanceof Error ? err.message.split("\n")[0] : "unknown error";
    throw new SuiteValidationError([`the file is not valid YAML (${first})`]);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SuiteValidationError(["the file must contain a mapping with name, prompt_text and cases"]);
  }
  const doc = raw as Record<string, unknown>;
  const problems: string[] = [];

  if ("prompt" in doc && !("prompt_text" in doc)) {
    problems.push("write the prompt under prompt_text. File paths are not accepted in uploads");
  }

  const promptText = typeof doc.prompt_text === "string" ? doc.prompt_text : "";
  if (!promptText.trim()) {
    problems.push("prompt_text is required and must not be empty");
  } else if (promptText.length > 20_000) {
    problems.push("prompt_text is longer than 20,000 characters");
  }

  const rawCases = Array.isArray(doc.cases) ? doc.cases : null;
  if (!rawCases || rawCases.length === 0) {
    problems.push("cases must be a non-empty list");
  } else if (rawCases.length > limits.maxCases) {
    problems.push(`at most ${limits.maxCases} cases are allowed in one upload (found ${rawCases.length})`);
  }

  const seen = new Set<string>();
  const cases: Case[] = [];
  (rawCases ?? []).forEach((item, index) => {
    const where = `cases[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      problems.push(`${where} must be a mapping`);
      return;
    }
    const entry = item as Record<string, unknown>;
    const id = entry.id === undefined || entry.id === null ? "" : String(entry.id).trim();
    if (!id) {
      problems.push(`${where} needs an id`);
      return;
    }
    if (!/^[A-Za-z0-9_.-]{1,80}$/.test(id)) {
      problems.push(`case "${id}": the id may only use letters, digits, and _ . -`);
    }
    if (seen.has(id)) problems.push(`case "${id}" is listed twice`);
    seen.add(id);

    const varsRaw = entry.vars ?? {};
    if (typeof varsRaw !== "object" || Array.isArray(varsRaw)) {
      problems.push(`case "${id}": vars must be a mapping of name to text`);
    }
    const vars: Record<string, string> = Object.fromEntries(
      Object.entries(typeof varsRaw === "object" && varsRaw ? varsRaw : {}).map(([k, v]) => [k, String(v)]),
    );

    for (const match of promptText.matchAll(PLACEHOLDER)) {
      if (!(match[1] in vars)) {
        problems.push(`case "${id}": the prompt uses {{${match[1]}}} but vars does not define it`);
      }
    }

    const expect: Expectation[] = [];
    const rawExpect = entry.expect ?? [];
    if (!Array.isArray(rawExpect)) {
      problems.push(`case "${id}": expect must be a list`);
    } else {
      rawExpect.forEach((e, j) => {
        const where2 = `case "${id}", expectation ${j + 1}`;
        if (!e || typeof e !== "object" || typeof (e as { type?: unknown }).type !== "string") {
          problems.push(`${where2} needs a type`);
          return;
        }
        const { type, ...params } = e as Record<string, unknown> & { type: string };
        if (!SCORER_TYPES.has(type)) {
          problems.push(`${where2}: unknown type "${type}"`);
          return;
        }
        const issue = checkParams(type, params);
        if (issue) problems.push(`${where2}: ${issue}`);
        expect.push({ type, ...params });
      });
    }

    cases.push({
      id,
      vars,
      expect,
      tags: Array.isArray(entry.tags) ? entry.tags.map(String) : [],
    });
  });

  if (problems.length > 0) throw new SuiteValidationError(problems.slice(0, 25));

  return {
    name: slugify(typeof doc.name === "string" && doc.name.trim() ? doc.name : "upload"),
    promptPath: "(uploaded)",
    promptText,
    cases,
  };
}

function checkParams(type: string, p: Record<string, unknown>): string | null {
  switch (type) {
    case "judge":
      return typeof p.rubric === "string" && p.rubric.trim() ? null : "judge needs a rubric (a sentence describing a good answer)";
    case "contains_all":
    case "contains_any":
    case "forbidden":
      return Array.isArray(p.values) && p.values.length > 0 ? null : `${type} needs a non-empty values list`;
    case "regex":
      if (typeof p.pattern !== "string") return "regex needs a pattern";
      try {
        new RegExp(p.pattern);
        return null;
      } catch {
        return "pattern is not a valid regular expression";
      }
    case "max_words":
      return Number.isFinite(Number(p.limit)) ? null : "max_words needs a numeric limit";
    case "exact":
      return p.expected === undefined ? "exact needs an expected value" : null;
    case "json_valid":
      return p.required_keys === undefined || Array.isArray(p.required_keys) ? null : "required_keys must be a list";
    default:
      return null;
  }
}

export function slugify(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return slug || "upload";
}
