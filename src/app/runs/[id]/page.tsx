import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { buildDashboard, type RunSummary } from "@/lib/dashboard";
import { prisma } from "@/lib/db";
import { SiteHeader } from "@/components/site-header";

export const dynamic = "force-dynamic";

const pct = (x: number) => `${Math.round(x * 100)}%`;
const stamp = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");

interface Score {
  scorer: string;
  passed: boolean;
  score?: number;
  detail: string;
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const runId = Number(id);
  if (!Number.isInteger(runId)) notFound();

  // Only the owner can see a run.
  const run = await prisma.run.findFirst({ where: { id: runId, userId: user.id } });
  if (!run) notFound();

  const rows = await prisma.caseRow.findMany({ where: { runId }, orderBy: { caseId: "asc" } });
  const previous = await prisma.run.findFirst({
    where: { userId: user.id, suite: run.suite, id: { lt: run.id } },
    orderBy: { id: "desc" },
  });
  const previousRows = previous ? await prisma.caseRow.findMany({ where: { runId: previous.id } }) : [];
  const change = previous ? buildDashboard(previous as RunSummary, run as RunSummary, previousRows, rows) : null;
  const passed = rows.filter((r) => r.passed).length;

  return (
    <>
      <SiteHeader name={user.name} email={user.email} />
      <main className="page">
        <p><Link href="/">← Back to your results</Link></p>
        <header className="topline">
          <div>
            <h1>{run.suite}</h1>
            <p className="sub">run #{run.id} · {stamp(run.createdAt)} · {run.model}</p>
          </div>
          {change && <span className={`pill ${change.status.tone}`}>{change.status.label}</span>}
        </header>

        <div className="kpis">
          <div className="kpi pass">
            <div className="label">Pass rate</div>
            <div className="value">{pct(run.passRate)}</div>
            <div className="note">{passed} of {rows.length} cases</div>
          </div>
          {change && (
            <>
              <div className={`kpi ${change.regressions.length ? "regress" : ""}`}>
                <div className="label">Regressed</div>
                <div className="value">{change.regressions.length}</div>
                <div className="note">compared with run #{previous?.id}</div>
              </div>
              <div className={`kpi ${change.improvements.length ? "improve" : ""}`}>
                <div className="label">Improved</div>
                <div className="value">{change.improvements.length}</div>
                <div className="note">compared with run #{previous?.id}</div>
              </div>
            </>
          )}
        </div>

        {change && (change.regressions.length > 0 || change.improvements.length > 0) && (
          <section className="panel">
            <h2>Changes since run #{previous?.id}</h2>
            <ul className="change-list">
              {change.regressions.map((c) => (
                <li key={`r-${c.caseId}`}><span className="chip chip-fail">Regressed</span> <span className="mono">{c.caseId}</span> <span className="muted small">{c.reason}</span></li>
              ))}
              {change.improvements.map((c) => (
                <li key={`i-${c.caseId}`}><span className="chip chip-pass">Improved</span> <span className="mono">{c.caseId}</span></li>
              ))}
            </ul>
          </section>
        )}

        <section className="panel">
          <h2>Cases</h2>
          {rows.map((r) => {
            const scores = JSON.parse(r.scores) as Score[];
            return (
              <article key={r.id} className={`case ${r.passed ? "improve" : "regress"}`}>
                <div className="case-head">
                  <span className="mono">{r.caseId}</span>
                  <span className={`chip ${r.passed ? "chip-pass" : "chip-fail"}`}>{r.passed ? "Pass" : "Fail"}</span>
                </div>
                <pre className="output-pre">{r.output}</pre>
                <ul className="score-list">
                  {scores.map((s, i) => (
                    <li key={i} className={s.passed ? "" : "error-text"}>
                      <strong>{s.scorer}</strong>: {s.passed ? "passed" : "failed"}
                      {s.detail ? <span className="muted small"> · {s.detail}</span> : null}
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </section>
      </main>
    </>
  );
}
