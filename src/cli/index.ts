import "dotenv/config";
import { appendFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "../lib/db";
import { calibrate } from "../lib/eval/calibrate";
import { captureFailures } from "../lib/eval/capture";
import { loadConfig } from "../lib/eval/config";
import { createProvider } from "../lib/eval/providers/factory";
import { buildReport, type GateResult } from "../lib/eval/stats";
import { runAndStore, type RunOutcome } from "../lib/eval/service";
import { casePassed, passRate, type RunResult } from "../lib/eval/models";
import type { JudgeContext } from "../lib/eval/scorers/judge";
import { PrismaCache } from "../lib/eval/store";
import { preflight } from "../lib/eval/preflight";

const VALUE_OPTIONS = new Set(["--model", "--judge-model", "--report", "--log", "--suite", "--min-score"]);

const [command, ...rest] = process.argv.slice(2);

function option(name: string): string | undefined {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
}
const flag = (name: string) => rest.includes(name);
const positionals = rest.filter((arg, i) => !arg.startsWith("--") && !VALUE_OPTIONS.has(rest[i - 1] ?? ""));

function printResults(result: RunResult) {
  console.log(`\n${result.suite}: ${(passRate(result) * 100).toFixed(1)}% pass`);
  for (const c of result.cases) {
    const status = casePassed(c) ? "PASS" : "FAIL";
    const fails = c.scores.filter((s) => !s.passed).map((s) => `${s.scorer}: ${s.detail}`).join("; ");
    const timing = c.cached ? "cached" : `${Math.round(c.latencyMs)}ms`;
    console.log(`  ${status}  ${c.caseId.padEnd(28)} ${timing.padStart(8)}  ${fails}`);
  }
  console.log("");
}

async function runOne(suitePath: string, saveBaseline: boolean): Promise<{ outcome: RunOutcome }> {
  const model = option("--model");
  const judgeModel = option("--judge-model");
  const useCache = !flag("--no-cache");
  console.log(`Running ${suitePath}`);
  const outcome = await runAndStore({
    suitePath,
    model,
    judgeModel,
    useCache,
    saveBaseline,
    onProgress: (done, total) => process.stdout.write(`\r  ${done}/${total} cases`),
  });
  process.stdout.write("\n");
  printResults(outcome.result);
  if (saveBaseline) console.log("Saved new baseline.");
  else if (!outcome.comparison) console.log("No baseline found. Run with --save-baseline to create one.");
  return { outcome };
}

async function cmdRun() {
  const suite = positionals[0];
  if (!suite) throw new Error("usage: run <suite.yaml> [--save-baseline]");
  const { outcome } = await runOne(suite, flag("--save-baseline"));
  console.log(buildReport(outcome.result, outcome.comparison));
}

async function cmdGate() {
  const suites = flag("--all")
    ? readdirSync("evals/suites").filter((f) => f.endsWith(".yaml")).map((f) => join("evals/suites", f))
    : positionals;
  if (suites.length === 0) throw new Error("usage: gate <suite.yaml...> | gate --all");

  let failed = false;
  const reportPath = option("--report");
  for (const suite of suites) {
    const { outcome } = await runOne(suite, false);
    const text = buildReport(outcome.result, outcome.comparison, outcome.gate as GateResult);
    console.log(text);
    if (reportPath) appendFileSync(reportPath, text + "\n\n");
    if (!outcome.gate.ok) failed = true;
  }
  process.exitCode = failed ? 1 : 0;
}

async function cmdCalibrate() {
  const labels = positionals[0];
  if (!labels) throw new Error("usage: calibrate <labels.jsonl> [--min-score 4]");
  const cfg = loadConfig();
  const judge: JudgeContext = {
    provider: createProvider(cfg.judgeProvider),
    model: cfg.judgeModel,
    temperature: cfg.judgeTemperature,
    runs: cfg.judgeRuns,
    cache: cfg.useCache ? new PrismaCache() : null,
  };
  const cal = await calibrate(labels, judge, Number(option("--min-score") ?? 4));
  console.log(`n=${cal.n}  agreement=${(cal.agreement * 100).toFixed(1)}%  kappa=${cal.kappa.toFixed(3)}`);
  console.log(`judge false passes=${cal.falsePasses}  false fails=${cal.falseFails}`);
}

function cmdCapture() {
  const log = option("--log");
  const suite = option("--suite");
  if (!log || !suite) throw new Error("usage: capture-failures --log logs.jsonl --suite evals/suites/x.yaml");
  const out = captureFailures(log, suite);
  console.log(`Wrote pending cases to ${out}. Review them, then move them into the suite.`);
}

async function cmdDoctor() {
  const cfg = loadConfig();
  console.log("Effective configuration");
  console.log(`  model under test : ${cfg.provider} / ${cfg.model}`);
  console.log(`  judge            : ${cfg.judgeProvider} / ${cfg.judgeModel}\n`);

  let failures = 0;
  const problems = preflight(cfg);
  for (const p of problems) {
    console.log(`  [${p.level === "error" ? "fail" : "warn"}] ${p.message}`);
    if (p.level === "error") failures++;
  }
  if (problems.length === 0) console.log("  [ok]   API keys present and model names match their providers");

  try {
    await prisma.run.count();
    console.log("  [ok]   database reachable");
  } catch (err) {
    failures++;
    const msg = err instanceof Error ? err.message.split("\n")[0] : String(err);
    console.log(`  [fail] database check failed: ${msg}. Run \`npm run setup\`.`);
  }

  if (failures > 0) {
    console.log("\nFix the failures above, then run doctor again. Live checks are skipped until then.");
    process.exitCode = 1;
    return;
  }

  console.log("\nLive checks (one short request per role):");
  const roles = [
    { role: "model", provider: cfg.provider, model: cfg.model },
    { role: "judge", provider: cfg.judgeProvider, model: cfg.judgeModel },
  ];
  for (const r of roles) {
    try {
      const reply = await createProvider(r.provider).complete("Reply with the single word OK.", {
        model: r.model,
        temperature: 0,
        maxTokens: cfg.maxTokens,
      });
      if (!reply.text.trim()) throw new Error("the model returned an empty reply");
      console.log(`  [ok]   ${r.role}: ${r.provider}/${r.model} answered`);
    } catch (err) {
      failures++;
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`  [fail] ${r.role}: ${r.provider}/${r.model}: ${msg}`);
    }
  }
  console.log(failures === 0 ? "\nAll checks passed." : "\nSome checks failed. See the messages above.");
  process.exitCode = failures === 0 ? 0 : 1;
}

async function main() {
  switch (command) {
    case "doctor":
      return cmdDoctor();
    case "run":
      return cmdRun();
    case "gate":
      return cmdGate();
    case "calibrate":
      return cmdCalibrate();
    case "capture-failures":
      return cmdCapture();
    default:
      console.log(
        "prompt-eval\n\n" +
          "  run <suite.yaml> [--model m] [--save-baseline] [--no-cache]\n" +
          "  gate <suite.yaml...> | --all [--report file] [--no-cache]\n" +
          "  calibrate <labels.jsonl> [--min-score 4]\n" +
          "  capture-failures --log logs.jsonl --suite evals/suites/x.yaml",
      );
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
