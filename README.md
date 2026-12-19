# prompt-eval
 
Regression testing for LLM prompts and models. Write test cases once, run them on every prompt or model change, and see what got better and what broke. The project works two ways:
 
- **On the website.** People sign up, upload a YAML test suite, and get results on their home page. No repository access or command line is needed.
- **From the command line.** Suites stored in the repository run locally or in CI, and a gate blocks a merge when quality drops.
 
Built with Next.js 15, TypeScript, Prisma, and PostgreSQL. Supports Google Gemini and Anthropic Claude as the model under test and as the judge.
 
---
 
## Contents
 
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Using the website](#using-the-website)
- [Writing a test suite](#writing-a-test-suite)
- [Command line](#command-line)
- [Configuration](#configuration)
- [Choosing providers and models](#choosing-providers-and-models)
- [Continuous integration](#continuous-integration)
- [Project structure](#project-structure)
- [Development](#development)
- [Limitations](#limitations)
 
---
 
## How it works
 
```
 prompt + cases ──► runner ──► model under test ──► outputs
                       │                              │
                       │                              ▼
                       │                    rule checks  ◄── deterministic (free, instant)
                       │                    judge model  ◄── LLM grades against a rubric
                       │                              │
                       ▼                              ▼
                 database (PostgreSQL) ◄──── run + case results
                       │
          ┌────────────┴─────────────┐
          ▼                          ▼
   website results            compare with baseline
   (per user)                 (paired test, gate)
```
 
1. A **suite** lists cases. Each case has input variables and expectations.
2. The **runner** fills the prompt with each case's variables and asks the model under test for an answer. Up to `EVAL_MAX_CONCURRENCY` cases run at once.
3. Each answer is checked by **rule checks** (for example, "must contain 30 days") and by a **judge** model for qualities rules can't capture (for example, "faithful to the document"). The judge runs `EVAL_JUDGE_RUNS` times and the majority decides, so one unlucky sample doesn't flip a result.
4. The run is saved to the database. Responses are cached, so re-running an unchanged prompt is free.
5. The run is compared with a **baseline**. A regression counts only when it is statistically significant (exact McNemar test, `EVAL_ALPHA`), so random noise on a small suite doesn't fail the gate.
6. The **gate** fails when the pass rate is below `EVAL_PASS_RATE_THRESHOLD` or there is a significant regression. The CLI exits with an error, and CI blocks the merge.
 
---
 
## Quick start
 
### Requirements
 
- Node.js 20 or later
- PostgreSQL 14 or later (a local install or Docker)
- An API key for Gemini and/or Anthropic and what you want just change the .env according you 
 
### Setup
 
```bash
git clone https://github.com/USTOLAs/prompt-eval.git
cd prompt-eval
 
cp .env.example .env        # then edit .env (see Configuration)
npm install                 # installs packages and generates the Prisma client
npm run setup               # creates the database tables
npm run doctor              # checks settings, database and both providers
npm run dev                 # open http://localhost:3000
```
 
`npm run doctor` makes one short request to each model. Every line should show `[ok]` before you run a suite. If a line fails, its message names the setting to fix.
 
### Local PostgreSQL with Docker
 
```bash
docker run -d --name prompt-eval-db -p 5432:5432 \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=prompt_eval \
  postgres:16
```
 
Then set `DATABASE_URL="postgresql://postgres:postgres@localhost:5432/prompt_eval"` in `.env`.
 
---
 
## Using the website
 
| Page | Who | What it does |
|---|---|---|
| `/signup` | anyone (or invited people, see `SIGNUP_INVITE_CODE`) | Create an account |
| `/login` | anyone | Sign in |
| `/` | signed-in users | Latest result, pass-rate chart, and the list of your uploads with their status |
| `/upload` | signed-in users | Upload a YAML suite and run it |
| `/runs/<id>` | the owner of the run | Full results for one run, with changes since the previous run of the same suite |
 
Every page except `/login`, `/signup`, and `/api/health` requires sign-in. Visiting a protected page sends you to `/login`. API calls return `401`.
 
### Running a suite from the browser
 
1. Sign up or sign in.
2. Open **Upload a suite** and choose a `.yaml` or `.yml` file.
3. If the file has problems, the page lists them. Fix the file and upload again.
4. A valid file is queued and runs automatically. The home page refreshes while it runs.
5. When it finishes, the result appears under **Latest result**. Click through for case-by-case output and scores.
 
Uploads run with the server's API keys, so each run costs the server owner money. Two settings limit this: `EVAL_DAILY_UPLOAD_LIMIT` (runs per user per 24 hours) and `EVAL_MAX_UPLOAD_CASES` (cases per upload).
 
### API
 
These routes use the session cookie set at sign-in. Requests without it receive `401`.
 
| Method and path | Returns |
|---|---|
| `GET /api/runs` | Your 100 most recent runs (id, suite, model, pass rate, time) |
| `GET /api/runs/<id>` | One of your runs, with all cases and their scores |
| `GET /api/health` | `{"ok": true, "database": "ok"}`, or `503` if the database is unreachable. Public. |
 
Starting runs over the API is not supported. Use the upload page or the command line.
 
---
 
## Writing a test suite
 
A suite is a YAML file. Here is a complete example:
 
```yaml
name: refund-policy
prompt_text: |
  Summarize the document below in at most 50 words.
  Use only facts stated in the document.
 
  Document:
  {{document}}
 
cases:
  - id: refund-window
    tags: [faithfulness, policy]
    vars:
      document: "Returns are accepted within 30 days of purchase. Refunds take 5-7 business days."
    expect:
      - {type: contains_all, values: ["30 days"]}
      - {type: forbidden, values: ["60 days"]}
      - {type: max_words, limit: 50}
      - {type: judge, rubric: "States only facts from the document and mentions the return window.", min_score: 4}
```
 
### Fields
 
| Field | Required | Meaning |
|---|---|---|
| `name` | no | Suite name. Letters, digits, `-` and `_`. Defaults to `upload`. |
| `prompt_text` | yes | The prompt. Write `{{name}}` wherever a case's variable should go. |
| `cases` | yes | A list of at most `EVAL_MAX_UPLOAD_CASES` cases (uploads). |
| `cases[].id` | yes | Unique within the suite. Letters, digits, `_`, `.`, `-`. |
| `cases[].vars` | no | Values for the placeholders in `prompt_text`. Every placeholder must have a value. |
| `cases[].expect` | no | The checks the answer must pass. A case passes only if every check passes. |
| `cases[].tags` | no | Labels for your own organisation. |
 
Uploads must put the prompt in `prompt_text`. A `prompt:` file path is refused, so an uploaded file cannot make the server read files from disk. The prompt can be at most 20,000 characters, and the file at most 100 KB.
 
### Expectation types
 
| Type | Parameters | Passes when |
|---|---|---|
| `contains_all` | `values`, `case_sensitive` (default false) | every value appears |
| `contains_any` | `values`, `case_sensitive` | at least one value appears |
| `forbidden` | `values`, `case_sensitive` | no value appears |
| `regex` | `pattern`, `case_sensitive` (default true) | the pattern matches |
| `json_valid` | `required_keys` (optional list) | the answer is JSON (a ```` ```json ```` fence is allowed) containing those keys |
| `max_words` | `limit` | the answer has at most `limit` words |
| `exact` | `expected` | the answer equals `expected` after trimming spaces |
| `judge` | `rubric`, `min_score` (default 4) | the judge scores the answer `min_score` or higher on a 1–5 scale |
 
Use rule checks wherever you can. They are instant, free, and never disagree with themselves. Reserve `judge` for qualities that need reading comprehension.
 
### Writing a good rubric
 
The judge sees the input, the answer, and your rubric. Make rubrics specific and checkable:
 
- Weak: "The answer is good."
- Strong: "The summary states only facts present in the document and mentions the 30-day return window."
 
---
 
## Command line
 
Run these from the project root. Suites in `evals/suites/` are the repository's own suites. Uploaded suites live in the database and are not files.
 
| Command | What it does |
|---|---|
| `npm run setup` | Generates the Prisma client and creates the database tables |
| `npm run doctor` | Checks settings, keys, model names, the database, and runs one short request to each model |
| `npm run eval -- run <suite.yaml>` | Runs one suite and compares it with the saved baseline |
| `npm run eval -- run <suite.yaml> --save-baseline` | Runs a suite and saves the result as the new baseline (`baselines/<name>.json`) |
| `npm run eval -- run <suite.yaml> --model <name>` | Overrides the model for one run |
| `npm run eval -- run <suite.yaml> --no-cache` | Ignores cached responses |
| `npm run gate` | Runs every suite in `evals/suites/` and exits with `1` if any fails the gate |
| `npm run gate -- --report <file>` | Also writes a Markdown report (CI uses `$GITHUB_STEP_SUMMARY`) |
| `npm run eval -- calibrate <labels.jsonl> [--min-score 4]` | Measures how often the judge agrees with human labels, as agreement rate and Cohen's kappa |
| `npm run eval -- capture-failures --log <logs.jsonl> --suite <suite.yaml>` | Turns production records into pending cases in `evals/pending/` for review |
| `npm run dev` / `npm run build` / `npm run start` | Development server, production build, production server |
| `npm test` | Runs the unit tests (no network or database needed) |
| `npm run typecheck` | Type-checks the whole project |
 
### Reading a result
 
```
refund-policy: 75.0% pass
  PASS  refund-window          1243ms  
  FAIL  shipping-002            980ms  judge: scores=[3,4,3] agreement=0.67 ...
```
 
- **Pass rate**: passing cases divided by all cases.
- **Agreement** (judge): how many of the three samples agreed with the majority. Low agreement means the rubric is ambiguous.
- **Gate**: pass or fail, with the reason. A significant regression is shown with its p-value.
 
### Baselines
 
`--save-baseline` writes `baselines/<suite>.json`. Commit the file with the prompt change, so reviewers see the quality impact in the pull request. The gate compares each new run with this file.
 
---
 
## Configuration
 
Settings come from environment variables, then `config/default.yaml`, then built-in defaults. Each variable is documented in `.env.example`.
 
### Required
 
| Variable | Purpose |
|---|---|
| `AUTH_SECRET` | Signs login sessions. At least 32 random characters: `openssl rand -base64 32`. The site refuses sign-in without it. |
| `DATABASE_URL` | PostgreSQL connection string |
| `GEMINI_API_KEY` | Needed when Gemini is the model under test or the judge (`GOOGLE_API_KEY` also works) |
| `ANTHROPIC_API_KEY` | Needed when Anthropic is the model under test or the judge |
 
### Accounts and uploads
 
| Variable | Default | Purpose |
|---|---|---|
| `SIGNUP_INVITE_CODE` | unset | If set, sign-up requires this code |
| `EVAL_DAILY_UPLOAD_LIMIT` | `5` | Runs per user in any 24-hour period |
| `EVAL_MAX_UPLOAD_CASES` | `25` | Maximum cases in one uploaded suite |
 
### Models
 
| Variable | Default | Purpose |
|---|---|---|
| `EVAL_PROVIDER` | `anthropic` | Provider for the model under test: `anthropic` or `gemini` |
| `EVAL_MODEL` | per provider | Model name, for example `gemini-3.5-flash-lite` or `claude-haiku-5-5` |
| `EVAL_JUDGE_PROVIDER` | same as `EVAL_PROVIDER` | Provider for the judge |
| `EVAL_JUDGE_MODEL` | per provider | Judge model name (`JUDGE_MODEL` is accepted as an alias) |
 
### Generation and judging
 
| Variable | Default | Purpose |
|---|---|---|
| `EVAL_TEMPERATURE` | `0` | Temperature for answers |
| `EVAL_MAX_TOKENS` | `2048` | Output budget for each answer and each judge call. Thinking models use part of it, so keep it generous. |
| `EVAL_JUDGE_TEMPERATURE` | `0.5` | Temperature for judge samples. Above 0 so samples can disagree and be measured. |
| `EVAL_JUDGE_RUNS` | `3` | Judge samples per judgment |
| `EVAL_MAX_CONCURRENCY` | `4` | Parallel model calls per suite. Lower it if you hit rate limits. |
| `EVAL_USE_CACHE` | `true` | Reuse cached answers and verdicts when the prompt and model are unchanged |
 
### Gate
 
| Variable | Default | Purpose |
|---|---|---|
| `EVAL_BASELINE_DIR` | `baselines` | Folder of baseline JSON files |
| `EVAL_PASS_RATE_THRESHOLD` | `0.9` | Minimum pass rate |
| `EVAL_ALPHA` | `0.05` | Significance level. A regression fails the gate when p is below this. |
 
### Defaults for each provider
 
| Provider | Default model under test | Default judge model |
|---|---|---|
| `anthropic` | `claude-haiku-5-5` | `claude-sonnet-5-5` |
| `gemini` | `gemini-3.5-flash` | `gemini-3.5-flash` |
 
The judge follows the model's provider unless `EVAL_JUDGE_PROVIDER` is set. Setting only `EVAL_PROVIDER=gemini` makes Gemini the judge too.
 
---
 
## Choosing providers and models
 
- **Keys belong to the server.** Users never enter keys. Set the key for each provider you use.
- **Names must match the provider.** A `gemini-…` model with the Anthropic provider is rejected before any request is sent. `npm run doctor` reports this.
- **Gemini thinking models** use part of `EVAL_MAX_TOKENS` for reasoning. If a run fails with `finishReason=MAX_TOKENS`, increase the value.
- **Temperature** is ignored by some Gemini models. Watch the judge agreement figures if you rely on temperature.
 
---
 
## Continuous integration
 
The workflow in `.github/workflows/prompt-eval.yml` runs when a pull request changes prompts, suites, configuration, source, or the schema. It:
 
1. starts a PostgreSQL 16 service,
2. runs `npm ci`, the unit tests, and the type check,
3. creates the database tables,
4. restores the response cache,
5. runs `npm run gate` on every suite and writes the report to the job summary.
 
Add these repository secrets under **Settings → Secrets and variables → Actions**:
 
- `GEMINI_API_KEY`
- `ANTHROPIC_API_KEY` (only if you use Anthropic)
 
To keep baselines current, run `--save-baseline` locally and commit the updated JSON with the prompt change.
 
---
 
## Project structure
 
```
prompt-eval/
├── .env.example                 settings template (copy to .env)
├── config/default.yaml          optional file defaults
├── prompts/                     prompt templates used by repository suites
├── evals/
│   ├── suites/                  repository test suites (YAML)
│   ├── labels/                  human labels for judge calibration
│   └── pending/                 captured production failures awaiting review
├── baselines/                   saved baseline results (JSON, committed)
├── prisma/schema.prisma         database tables
├── src/
│   ├── app/                     website (Next.js App Router)
│   │   ├── page.tsx             home: latest result and your uploads
│   │   ├── login/, signup/      sign-in and sign-up pages
│   │   ├── upload/              upload page and its server action
│   │   ├── runs/[id]/           result detail page
│   │   ├── actions/auth.ts      sign-up, sign-in and sign-out actions
│   │   └── api/                 health check and run listing (JSON)
│   ├── components/              shared UI pieces
│   ├── lib/
│   │   ├── auth/                passwords, signed sessions, validation
│   │   ├── eval/                evaluation engine
│   │   │   ├── config.ts        settings loader
│   │   │   ├── preflight.ts     checks run before any model call
│   │   │   ├── loader.ts        reads repository suites
│   │   │   ├── suite-yaml.ts    validates uploaded suites
│   │   │   ├── runner.ts        runs cases in parallel
│   │   │   ├── scorers/         rule checks and the judge
│   │   │   ├── providers/       Gemini and Anthropic clients
│   │   │   ├── stats.ts         comparison, significance, gate, report
│   │   │   ├── service.ts       run a suite and save it
│   │   │   └── store.ts         database writes and response cache
│   │   ├── jobs/                upload queue, quota and recovery
│   │   ├── dashboard.ts         compares two runs
│   │   └── db.ts                database client
│   ├── cli/index.ts             command line
│   ├── middleware.ts            requires sign-in for protected pages
│   └── instrumentation*.ts      startup: resumes unfinished uploads
└── tests/                       unit tests
```
 
### How the pieces connect
 
- The **CLI** and the **website** both call `runSuiteAndStore` in `service.ts`, so a run behaves the same however it starts.
- **Uploads** are checked by `suite-yaml.ts` when submitted, stored with their owner, and run one at a time by `jobs/`.
- **Results** are stored in the same tables for both entry points. Website results have an owner, and CLI results do not, so users only see their own.
 
---
 
## Development
 
```bash
npm test              # unit tests
npm run typecheck     # type check
npm run build         # production build
```
 
The unit tests cover configuration, the rule checks, the judge's parsing, statistics, password hashing, sessions, validation, the upload parser, and the job queue and quota. They use an in-memory store and a mock model, so they need no network access or database.
 
### Adding a scorer
 
1. Add a function to `src/lib/eval/scorers/deterministic.ts` that returns a `ScoreResult`.
2. Register it in the `DETERMINISTIC` table in the same file. The loader and the upload validator read the table, so no other change is needed.
3. Add a parameter check for it in `checkParams` in `src/lib/eval/suite-yaml.ts`, so uploads are validated.
4. Add tests in `tests/scorers.test.ts`.
 
### Adding a provider
 
1. Create a class in `src/lib/eval/providers/` that implements `complete(prompt, options)`.
2. Add a case for it in `providers/factory.ts`.
3. Add its name to `ProviderName` and its default models in `src/lib/eval/config.ts`, and its key to `KEY_NAMES` in `preflight.ts`.
 
---
 
## Deployment
 
The app runs on any host that supports Node.js and PostgreSQL. Set the required variables from the Configuration section in the host's settings, not in a committed file.
 
- Run `npm run build` and `npm run start` (or `next start -p $PORT`).
- Run `npx prisma db push` once per deployment to create or update the tables.
- Point your health check at `/api/health`.
- Use a host that allows long requests, or run large suites from the command line instead. Runs happen inside the web server process.
- Keep `AUTH_SECRET` stable across deployments. Changing it signs everyone out.
 
---
 
## Limitations
 
- **Runs use the server's API keys.** The server owner pays for every model call. The daily upload limit and the case limit reduce the risk; a spending cap with your provider is still advisable.
- **Sign-in has no rate limiting** yet. Use strong passwords and `SIGNUP_INVITE_CODE` while testing.
- **Uploads run inside the web server process**, one at a time. A restart during a run marks that run failed. Queued uploads run again after a restart.
- **Large suites** can take a long time, and a long run occupies the queue. Use the command line for very large suites.
- **Responses are cached across users.** Two users who send identical prompts receive the same cached answer.
- **Embedding-based similarity** scoring is not included.
- **Temperature** has no effect on some Gemini models.
 
---
 
## Licence
 
No licence has been chosen yet. Add one before publishing the repository.
 
