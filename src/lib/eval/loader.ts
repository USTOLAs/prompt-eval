import { readFileSync } from "node:fs";
import YAML from "yaml";
import { SCORER_TYPES } from "./scorers";
import type { Case, Expectation, Suite } from "./models";

/** Load a suite YAML. Prompt paths are relative to the working directory (repo root). */
export function loadSuite(path: string): Suite {
  const raw = YAML.parse(readFileSync(path, "utf8"));
  const promptPath: string = raw.prompt;
  const promptText = readFileSync(promptPath, "utf8");

  const seen = new Set<string>();
  const cases: Case[] = (raw.cases ?? []).map((item: any): Case => {
    const id = String(item.id);
    if (seen.has(id)) throw new Error(`${path}: duplicate case id "${id}"`);
    seen.add(id);

    const expect: Expectation[] = (item.expect ?? []).map((e: any): Expectation => {
      if (!SCORER_TYPES.has(e.type)) {
        throw new Error(`${path}: case "${id}" has unknown expectation "${e.type}"`);
      }
      const { type, ...params } = e;
      return { type, ...params };
    });

    const vars = Object.fromEntries(Object.entries(item.vars ?? {}).map(([k, v]) => [k, String(v)]));
    return { id, vars, expect, tags: item.tags ?? [] };
  });

  return { name: raw.name ?? path, promptPath, promptText, cases };
}

/** Replace {{name}} placeholders. split/join avoids `$` patterns in values being interpreted. */
export function renderPrompt(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(vars)) {
    out = out.split(`{{${key}}}`).join(value);
  }
  return out;
}
