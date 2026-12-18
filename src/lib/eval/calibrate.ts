import { readFileSync } from "node:fs";
import { judgeScore, type JudgeContext } from "./scorers/judge";

export interface Calibration {
  n: number;
  agreement: number;
  kappa: number;
  falsePasses: number; // judge passed, human failed
  falseFails: number; // judge failed, human passed
}

interface Label {
  input: string;
  output: string;
  rubric: string;
  humanScore: number;
}

export async function calibrate(labelsPath: string, judge: JudgeContext, minScore = 4): Promise<Calibration> {
  const rows: Label[] = readFileSync(labelsPath, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));

  const pairs: [boolean, boolean][] = [];
  for (const r of rows) {
    const verdict = await judgeScore(r.output, { rubric: r.rubric, min_score: minScore }, r.input, judge);
    pairs.push([r.humanScore >= minScore, verdict.passed]);
  }

  const n = pairs.length;
  const po = pairs.filter(([h, j]) => h === j).length / n;
  const hYes = pairs.filter(([h]) => h).length / n;
  const jYes = pairs.filter(([, j]) => j).length / n;
  const pe = hYes * jYes + (1 - hYes) * (1 - jYes);
  const kappa = pe === 1 ? 1 : (po - pe) / (1 - pe);

  return {
    n,
    agreement: po,
    kappa,
    falsePasses: pairs.filter(([h, j]) => j && !h).length,
    falseFails: pairs.filter(([h, j]) => h && !j).length,
  };
}
