import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import YAML from "yaml";

interface ProductionRecord {
  vars: Record<string, string>;
  output?: string;
  note?: string;
}

/**
 * Turns production records (JSONL) into pending cases for review.
 * Pending suites are not run by CI until a reviewer writes real expectations and moves them into a suite.
 */
export function captureFailures(logPath: string, suitePath: string, outDir = "evals/pending"): string {
  const raw = YAML.parse(readFileSync(suitePath, "utf8"));
  const records: ProductionRecord[] = readFileSync(logPath, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));

  const cases = records.map((rec) => ({
    id: `prod-${createHash("sha1").update(JSON.stringify(rec.vars)).digest("hex").slice(0, 8)}`,
    tags: ["from-production", "needs-review"],
    vars: rec.vars,
    observed_output: rec.output ?? "",
    note: rec.note ?? "",
    expect: [{ type: "judge", rubric: "TODO: describe the correct behaviour", min_score: 4 }],
  }));

  const out = join(outDir, basename(suitePath));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(
    out,
    YAML.stringify({ name: `${raw.name}-pending`, prompt: raw.prompt, cases }),
  );
  return out;
}
