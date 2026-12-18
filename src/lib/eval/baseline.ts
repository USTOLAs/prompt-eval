import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RunResult } from "./models";

/** Baselines are committed JSON files, so changes to them show up in PR diffs. */
export const baselinePath = (dir: string, suite: string) => join(dir, `${suite}.json`);

export function loadBaseline(dir: string, suite: string): RunResult | null {
  const p = baselinePath(dir, suite);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as RunResult) : null;
}

export function saveBaseline(dir: string, run: RunResult): string {
  const p = baselinePath(dir, run.suite);
  mkdirSync(dir, { recursive: true });
  writeFileSync(p, JSON.stringify(run, null, 2) + "\n");
  return p;
}
