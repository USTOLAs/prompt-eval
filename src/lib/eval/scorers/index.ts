import type { Expectation, ScoreResult } from "../models";
import type { JudgeContext } from "./judge";
import { judgeScore } from "./judge";
import { DETERMINISTIC } from "./deterministic";

export const SCORER_TYPES = new Set([...Object.keys(DETERMINISTIC), "judge"]);

export async function evaluate(
  expectations: Expectation[],
  output: string,
  caseInput: string,
  judge: JudgeContext | null = null,
): Promise<ScoreResult[]> {
  const results: ScoreResult[] = [];
  for (const exp of expectations) {
    if (exp.type === "judge") {
      if (!judge) throw new Error("a judge expectation needs a judge provider");
      results.push(await judgeScore(output, exp, caseInput, judge));
    } else if (exp.type in DETERMINISTIC) {
      results.push(DETERMINISTIC[exp.type](output, exp));
    } else {
      throw new Error(`unknown expectation type: ${exp.type}`);
    }
  }
  return results;
}
