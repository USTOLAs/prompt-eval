import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { prisma } from "@/lib/db";
import { listUploadsForUser } from "@/lib/jobs/prisma-store";
import { SiteHeader } from "@/components/site-header";
import { AutoRefresh } from "@/components/auto-refresh";
import { PassRateChart } from "@/components/pass-rate-chart";

export const dynamic = "force-dynamic";

const pct = (x: number) => `${Math.round(x * 100)}%`;
const stamp = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");

const STATUS_LABEL: Record<string, string> = {
  queued: "Queued",
  running: "Running",
  done: "Done",
  failed: "Failed",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ submitted?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { submitted } = await searchParams;

  const [uploads, latest] = await Promise.all([
    listUploadsForUser(user.id),
    prisma.run.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
  ]);

  const latestCases = latest
    ? await prisma.caseRow.findMany({ where: { runId: latest.id }, orderBy: { caseId: "asc" } })
    : [];
  const sameSuiteRuns = latest
    ? await prisma.run.findMany({
        where: { userId: user.id, suite: latest.suite },
        orderBy: { createdAt: "asc" },
        take: 30,
      })
    : [];
  const pending = uploads.some((u) => u.status === "queued" || u.status === "running");
  const passed = latestCases.filter((c) => c.passed).length;

  return (
    <>
      <SiteHeader name={user.name} email={user.email} />
      {pending && <AutoRefresh seconds={5} />}
      <main className="page">
        {submitted && (
          <p className="banner" role="status">
            Upload #{submitted} is in the queue. It starts automatically, and this page updates when it finishes.
          </p>
        )}

        <section className="panel">
          <div className="panel-head">
            <h2>Latest result</h2>
            {latest && <span className="muted small">{latest.suite} · {stamp(latest.createdAt)}</span>}
          </div>

          {!latest ? (
            <div className="empty-state">
              <p>No results yet.</p>
              <Link href="/upload" className="btn btn-primary">Upload your first suite</Link>
            </div>
          ) : (
            <>
              <div className="kpis">
                <div className="kpi pass">
                  <div className="label">Pass rate</div>
                  <div className="value">{pct(latest.passRate)}</div>
                  <div className="note">{passed} of {latestCases.length} cases</div>
                </div>
                <div className="kpi">
                  <div className="label">Model</div>
                  <div className="value value-small">{latest.model}</div>
                  <div className="note">judged by the server&apos;s judge model</div>
                </div>
              </div>

              {sameSuiteRuns.length > 1 && (
                <div className="chart-wrap">
                  <PassRateChart
                    points={sameSuiteRuns.map((r) => ({ id: r.id, value: r.passRate, label: stamp(r.createdAt) }))}
                    selectedId={latest.id}
                    compareId={latest.id}
                    baseline={null}
                  />
                </div>
              )}

              <table className="table">
                <thead>
                  <tr>
                    <th>Case</th>
                    <th>Result</th>
                    <th>Output</th>
                  </tr>
                </thead>
                <tbody>
                  {latestCases.map((c) => (
                    <tr key={c.id}>
                      <td className="mono">{c.caseId}</td>
                      <td><span className={`chip ${c.passed ? "chip-pass" : "chip-fail"}`}>{c.passed ? "Pass" : "Fail"}</span></td>
                      <td className="output-cell">{c.output.length > 160 ? `${c.output.slice(0, 160)}…` : c.output}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p><Link href={`/runs/${latest.id}`}>Open the full result →</Link></p>
            </>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Your uploads</h2>
            <Link href="/upload" className="btn">New upload</Link>
          </div>

          {uploads.length === 0 ? (
            <p className="muted">Nothing uploaded yet.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Suite</th>
                  <th>Submitted</th>
                  <th>Status</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {uploads.map((u) => (
                  <tr key={u.id}>
                    <td className="mono">{u.filename}</td>
                    <td>{u.suiteName}</td>
                    <td className="muted small">{stamp(u.createdAt)}</td>
                    <td>
                      <span className={`chip chip-${u.status}`}>{STATUS_LABEL[u.status] ?? u.status}</span>
                    </td>
                    <td>
                      {u.status === "done" && u.runId && <Link href={`/runs/${u.runId}`}>View</Link>}
                      {u.status === "failed" && <span className="error-text">{u.error}</span>}
                      {(u.status === "queued" || u.status === "running") && <span className="muted small">Working…</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </>
  );
}
