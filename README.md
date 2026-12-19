# prompt-eval

Regression testing for LLM prompts and models, built with Next.js, TypeScript and Prisma.
Define test cases once, run the suite on every prompt or model change, score the outputs, and see what got better and what broke. CI blocks a merge on significant regressions.

## What's inside

- **Runner** (`src/lib/eval/runner.ts`): runs cases with bounded concurrency and caches responses by a hash of the rendered prompt, so unchanged prompts cost nothing.
- **Scorers** (`src/lib/eval/scorers/`): deterministic checks, plus an LLM judge that runs three times and takes the majority verdict and median score.
- **Statistics** (`src/lib/eval/stats.ts`): paired diff, exact McNemar test, bootstrap confidence interval, and the merge gate.
- **Storage** (`prisma/schema.prisma`): run history, case results, and the response cache. SQLite by default.
- **Dashboard** (`src/app/page.tsx`): pass-rate history and a before/after view of regressions and improvements.
- **API** (`src/app/api/runs/`): list runs, fetch a run's cases, trigger a run.
- **CLI** (`src/cli/index.ts`): `run`, `gate`, `calibrate`, `capture-failures`.

## Quick start

```bash
cp .env.example .env            # set ANTHROPIC_API_KEY
npm install                     # also runs prisma generate
npm run db:push                 # creates results/evals.db
npm test

npm run eval -- run evals/suites/summarize.yaml --save-baseline
# edit prompts/summarize.txt, then:
npm run eval -- run evals/suites/summarize.yaml
npm run gate                    # runs every suite and exits 1 on regressions
npm run dev                     # dashboard at http://localhost:3000
```

## Test definition format

```yaml
name: summarize
prompt: prompts/summarize.txt      # relative to the repo root
cases:
  - id: refund-window-001
    tags: [faithfulness]
    vars:
      document: "Returns are accepted within 30 days..."
    expect:
      - {type: contains_all, values: ["30 days"]}
      - {type: forbidden, values: ["60 days"]}
      - {type: max_words, limit: 60}
      - {type: judge, rubric: "Only states facts from the document.", min_score: 4}
```

| Type | Params | Notes |
|---|---|---|
| `contains_all` / `contains_any` | `values`, `case_sensitive` | substring checks |
| `forbidden` | `values` | fails if any value appears |
| `regex` | `pattern`, `case_sensitive` | |
| `json_valid` | `required_keys` | tolerates ```json fences |
| `max_words` | `limit` | length budget |
| `exact` | `expected` | strict equality after trim |
| `judge` | `rubric`, `min_score` | LLM-as-judge, 3 samples, majority vote |

## Handling the known problems

- **Inconsistent judges.** Each judgment runs `judgeRuns` times (default 3). The verdict is the majority, the score is the median, and the detail records the agreement rate. `npm run eval -- calibrate evals/labels/summarize.jsonl` reports agreement and Cohen's kappa against human labels.
- **Flaky tests.** Generation uses temperature 0. Use rubrics and substring checks rather than exact matches.
- **Regressions vs noise.** The gate fails only when the pass rate is below threshold or the drop is statistically significant (`thresholds.alpha`).
- **Costs.** Responses and judge verdicts are cached in the database. CI restores `.cache/` between runs. Use `--no-cache` to force fresh calls.
- **Stale test sets.** `capture-failures` turns production records into pending cases in `evals/pending/`, which CI ignores until a reviewer fills in the expectations.

## Baselines

`--save-baseline` writes `baselines/<suite>.json`. Commit it with the prompt change, so the quality impact appears in the PR diff.

## Using a different database

Change `provider` in `prisma/schema.prisma` to `postgresql`, set `DATABASE_URL`, and run `npm run db:push`. The `Json` columns are stored as strings, so no other code changes are needed.

## Notes

- The POST `/api/runs` route calls the model from the server. It needs `ANTHROPIC_API_KEY` set and a host that allows long requests (the route sets a 300 second limit). On Vercel-style serverless hosts, run suites with the CLI or in CI instead.
- Embedding-based similarity scoring is not included in this port. Add it as a scorer in `scorers/` if you need it.

## Website: accounts and uploads

People sign in on the website, upload a YAML suite, and get their results on the home page. They do not need the repository or the command line.

1. **Sign up** at `/signup` (or sign in at `/login`).
2. **Upload** a `.yaml` file at `/upload`. The file must write its prompt inline under `prompt_text`. File paths are refused, so uploads cannot read files on the server.
3. The suite **runs automatically**, one upload at a time. The home page refreshes until it finishes.
4. **Results** appear under "Latest result", and each run has a detail page at `/runs/<id>`. If a previous run of the same suite exists, the detail page lists what regressed and improved.

Every user sees only their own uploads and runs. Runs use the server's API keys, so the server owner pays for them. Limits protect that budget:

| Setting | Default | Meaning |
|---|---|---|
| `EVAL_DAILY_UPLOAD_LIMIT` | 5 | Runs per user in any 24-hour period |
| `EVAL_MAX_UPLOAD_CASES` | 25 | Cases allowed in one upload |
| `SIGNUP_INVITE_CODE` | (unset) | If set, sign-up requires this code |

### Example upload

```yaml
name: refund-policy
prompt_text: |
  Summarize the document below in at most 50 words.
  Use only facts stated in the document.

  Document:
  {{document}}

cases:
  - id: refund-window
    vars:
      document: "Returns are accepted within 30 days of purchase."
    expect:
      - {type: contains_all, values: ["30 days"]}
      - {type: forbidden, values: ["60 days"]}
      - {type: judge, rubric: "States only facts from the document.", min_score: 4}
```

### Setup for the website

Add these to `.env` (see `.env.example`):

- `AUTH_SECRET`: at least 32 random characters. Generate one with `openssl rand -base64 32`. The site will not accept sign-ins without it.
- `DATABASE_URL`: a PostgreSQL connection string.

Then:

```bash
npm install            # also runs prisma generate
npm run setup          # creates the database tables
npm run doctor         # checks keys, model names, the database and both providers
npm run dev            # open http://localhost:3000
```

### Known limits

- Uploads are run by one server process. If it restarts during a run, that run is marked failed, and queued uploads run again.
- Responses are cached across users, so two users who send identical prompts share a cached answer.
- Sign-in has no rate limiting yet. Use a strong password and an invite code while testing.
- Each upload runs the suite synchronously in the server process. Very large suites will take a long time.
