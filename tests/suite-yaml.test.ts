import { describe, expect, it } from "vitest";
import { SuiteValidationError, parseUploadedSuite } from "../src/lib/eval/suite-yaml";

const LIMITS = { maxBytes: 100_000, maxCases: 5 };

const VALID = `
name: Refund Policy Check
prompt_text: |
  Summarize the document in at most 50 words.
  Document: {{document}}
cases:
  - id: refund-001
    vars:
      document: "Returns within 30 days."
    expect:
      - {type: contains_all, values: ["30 days"]}
      - {type: judge, rubric: "Only facts from the document.", min_score: 4}
`;

function problemsOf(text: string, limits = LIMITS): string[] {
  try {
    parseUploadedSuite(text, limits);
    return [];
  } catch (err) {
    if (err instanceof SuiteValidationError) return err.problems;
    throw err;
  }
}

describe("parseUploadedSuite", () => {
  it("accepts a valid suite and slugs its name", () => {
    const suite = parseUploadedSuite(VALID, LIMITS);
    expect(suite.name).toBe("refund-policy-check");
    expect(suite.promptText).toContain("{{document}}");
    expect(suite.cases[0].vars.document).toBe("Returns within 30 days.");
    expect(suite.cases[0].expect.map((e) => e.type)).toEqual(["contains_all", "judge"]);
  });

  it("refuses prompt file paths, which would let users read server files", () => {
    const text = `name: x\nprompt: prompts/summarize.txt\ncases:\n  - id: a\n    vars: {document: "d"}\n`;
    expect(problemsOf(text).join(" ")).toContain("prompt_text");
  });

  it("requires a non-empty prompt_text", () => {
    expect(problemsOf("name: x\nprompt_text: '   '\ncases:\n  - id: a\n").join(" ")).toContain("prompt_text is required");
  });

  it("reports a placeholder with no matching variable", () => {
    const text = VALID.replace("vars:\n      document: \"Returns within 30 days.\"", "vars: {}");
    expect(problemsOf(text).join(" ")).toContain("{{document}}");
  });

  it("reports unknown expectation types and missing judge rubrics", () => {
    const text = VALID.replace("type: judge, rubric: \"Only facts from the document.\", min_score: 4", "type: vibes");
    expect(problemsOf(text).join(" ")).toContain('unknown type "vibes"');
    const noRubric = VALID.replace("rubric: \"Only facts from the document.\", ", "");
    expect(problemsOf(noRubric).join(" ")).toContain("rubric");
  });

  it("enforces the case limit", () => {
    const cases = Array.from({ length: 6 }, (_, i) => `  - id: c${i}\n    vars: {document: "x"}`).join("\n");
    const text = `name: big\nprompt_text: "{{document}}"\ncases:\n${cases}\n`;
    expect(problemsOf(text).join(" ")).toContain("at most 5 cases");
  });

  it("rejects duplicate ids and unsafe ids", () => {
    const text = `name: x\nprompt_text: "hi"\ncases:\n  - id: a\n  - id: a\n  - id: "../etc"\n`;
    const message = problemsOf(text).join(" ");
    expect(message).toContain('"a" is listed twice');
    expect(message).toContain("letters, digits");
  });

  it("rejects invalid YAML with a readable message", () => {
    expect(problemsOf("name: [unclosed").join(" ")).toContain("not valid YAML");
  });

  it("rejects files over the size limit", () => {
    expect(problemsOf(VALID, { maxBytes: 20, maxCases: 5 }).join(" ")).toContain("larger than");
  });

  it("rejects a bad regular expression", () => {
    const text = `name: x\nprompt_text: "hi"\ncases:\n  - id: a\n    expect:\n      - {type: regex, pattern: "(["}\n`;
    expect(problemsOf(text).join(" ")).toContain("not a valid regular expression");
  });
});
