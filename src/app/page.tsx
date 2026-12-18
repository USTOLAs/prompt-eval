import Link from "next/link";
import { prisma } from "@/lib/db";
import { buildDashboard, type CaseChange, type RunSummary } from "@/lib/dashboard";
import { PassRateChart } from "@/components/pass-rate-chart";

export const dynamic = "force-dynamic";

type Search = Promise<{ suite?: string; a?: string; b?: string }>;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const stamp = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");
const signed = (points: number) => (points > 0 ? `+${points}` : points < 0 ? `−${Math.abs(points)}` : "0");

function EmptyState() {
  return (
    <main className="app">
      <div className="main">
        <div className="empty">
          <div className="brand"><span className="brand-mark" />prompt-eval</div>
          <h1>No runs yet.</h1>
          <p>
            Run a suite from the terminal with <code>npm run eval -- run evals/suites/summarize.yaml --save-baseline</code>.
            Results appear here as soon as the first run is stored.
          </p>
        </div>
      </div>
    </main>
  );
}

function Changes({ title, items, tone }: { title: string; items: CaseChange[]; tone: "regress" | "improve" }) {
  return (
    <div className="column">
      <h3>
        {title} <span className="count">{items.length}</span>
      </h3>
      {items.length === 0 && <p className="empty-col">None in this comparison.</p>}
      {items.map((c) => (
        <article key={c.caseId} className={`case ${tone}`}>
          <p className="id">{c.caseId}</p>
          <p className="reason">{c.reason}</p>
          <div className="io">
            <div className="io-row">
              <span className="k">Before</span>
              <p>{c.before}</p>
            </div>
            <div className="io-row">
              <span className="k">After</span>
              <p>{c.after}</p>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const runs = await prisma.run.findMany({ orderBy: { createdAt: "asc" } });
  if (runs.length === 0) return <EmptyState />;

  const suites = [...new Set(runs.map((r) => r.suite))];
  const suite = sp.suite && suites.includes(sp.suite) ? sp.suite : suites[0];
  const history = runs.filter((r) => r.suite === suite);
  const latest = history[history.length - 1];
  const baseline = [...history].reverse().find((r) => r.isBaseline) ?? history[0];
  const a = history.find((r) => String(r.id) === sp.a) ?? baseline;
  const b = history.find((r) => String(r.id) === sp.b) ?? latest;

  const [rowsA, rowsB] = await Promise.all([
    prisma.caseRow.findMany({ where: { runId: a.id } }),
    prisma.caseRow.findMany({ where: { runId: b.id } }),
  ]);

  const view = buildDashboard(a as RunSummary, b as RunSummary, rowsA, rowsB);
  const hasBaseline = history.some((r) => r.isBaseline);

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand"><span className="brand-mark" />prompt-eval</div>

        <h2>Suites</h2>
        <nav>
          {suites.map((s) => (
            <Link key={s} href={`/?suite=${encodeURIComponent(s)}`} className="suite-link" aria-current={s === suite}>
              {s}
            </Link>
          ))}
        </nav>

        <h2>Runs</h2>
        <ol className="run-list">
          {[...history].reverse().map((r) => (
            <li key={r.id}>
              <Link
                href={`/?suite=${encodeURIComponent(suite)}&a=${a.id}&b=${r.id}`}
                className="run-link"
                aria-current={r.id === b.id}
              >
                <div className="run-top">
                  <span className="num">
                    #{r.id}
                    {r.isBaseline && <span className="tag">baseline</span>}
                  </span>
                  <span className="num">{pct(r.passRate)}</span>
                </div>
                <div className="run-meta">
                  <span className="mono">{stamp(r.createdAt)}</span>
                </div>
                <span className="mini" aria-hidden="true">
                  <i style={{ width: `${r.passRate * 100}%` }} />
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </aside>

      <main className="main">
        <header className="topline">
          <div>
            <h1>{suite}</h1>
            <p className="sub">
              {b.model} · prompt {b.promptHash} · {b.gitSha ?? "no git sha"}
            </p>
          </div>
          <span className={`pill ${view.status.tone}`}>{view.status.label}</span>
        </header>

        <section className="kpis" aria-label="Summary">
          <div className="kpi pass">
            <div className="label">Pass rate</div>
            <div className="value">{pct(b.passRate)}</div>
            <div className="note">{view.passedNow} of {view.total} cases · run #{b.id}</div>
          </div>
          <div className={`kpi ${view.deltaPoints < 0 ? "regress" : view.deltaPoints > 0 ? "improve" : ""}`}>
            <div className="label">Change</div>
            <div className="value">
              {view.sameRun ? "—" : `${signed(view.deltaPoints)}`}
            </div>
            <div className="note">{view.sameRun ? "pick a second run to compare" : `points vs run #${a.id}`}</div>
          </div>
          <div className={`kpi ${view.regressions.length ? "regress" : ""}`}>
            <div className="label">Regressed</div>
            <div className="value">{view.regressions.length}</div>
            <div className="note">passed before, fails now</div>
          </div>
          <div className={`kpi ${view.improvements.length ? "improve" : ""}`}>
            <div className="label">Improved</div>
            <div className="value">{view.improvements.length}</div>
            <div className="note">failed before, passes now</div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Pass rate over time</h2>
            <p>{history.length} runs{hasBaseline ? " · dashed line is the baseline" : " · no baseline set"}</p>
          </div>
          <div className="chart-wrap">
            <PassRateChart
              points={history.map((r) => ({ id: r.id, value: r.passRate, label: stamp(r.createdAt) }))}
              selectedId={b.id}
              compareId={a.id}
              baseline={hasBaseline ? baseline.passRate : null}
            />
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>What changed</h2>
            <form method="get" className="compare">
              <input type="hidden" name="suite" value={suite} />
              <label>
                Before
                <select name="a" defaultValue={String(a.id)}>
                  {history.map((r) => (
                    <option key={r.id} value={r.id}>#{r.id} · {stamp(r.createdAt)}</option>
                  ))}
                </select>
              </label>
              <label>
                After
                <select name="b" defaultValue={String(b.id)}>
                  {history.map((r) => (
                    <option key={r.id} value={r.id}>#{r.id} · {stamp(r.createdAt)}</option>
                  ))}
                </select>
              </label>
              <button type="submit">Compare</button>
            </form>
          </div>

          <div className="changes">
            <Changes title="Regressed" items={view.regressions} tone="regress" />
            <Changes title="Improved" items={view.improvements} tone="improve" />
          </div>
        </section>
      </main>
    </div>
  );
}
