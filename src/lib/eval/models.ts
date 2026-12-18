export interface Expectation {
  type: string;
  [param: string]: any;
}

export interface Case {
  id: string;
  vars: Record<string, string>;
  expect: Expectation[];
  tags: string[];
}

export interface Suite {
  name: string;
  promptPath: string;
  promptText: string;
  cases: Case[];
}

export interface ScoreResult {
  scorer: string;
  passed: boolean;
  score?: number;
  detail: string;
}

export interface CaseResult {
  caseId: string;
  output: string;
  scores: ScoreResult[];
  latencyMs: number;
  cached: boolean;
}

export interface RunResult {
  suite: string;
  model: string;
  promptHash: string;
  cases: CaseResult[];
}

export const casePassed = (c: CaseResult): boolean => c.scores.every((s) => s.passed);

export const passRate = (run: RunResult): number =>
  run.cases.length ? run.cases.filter(casePassed).length / run.cases.length : 0;
