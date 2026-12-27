# Development with Claude Code

Boussole is built solo in Claude Code. (ADR 0018)

## Two layers

- **Behaviour:** the Karpathy-inspired CLAUDE.md (think before coding, simplicity first, surgical changes, goal-driven execution), with Boussole's invariants on top. See [CLAUDE.md](../CLAUDE.md).
- **Workflow:** a subset of [Matt Pocock's skills](https://github.com/mattpocock/skills).

| Skill | Used for |
| --- | --- |
| grill-with-docs | Being questioned on a phase before any code |
| to-prd, to-issues | Turning a grilled phase into a spec, then issues |
| domain-modeling | Keeping `CONTEXT.md` up to date |
| tdd | Effort gate, answer checker, validator |
| diagnosing-bugs | Failing golden cases |
| code-review | Before each merge |
| git-guardrails-claude-code | Blocks force pushes and hard resets |

Install only these: every skill description takes context in every session.

## Enforce rules in code, not prose

A rule that code enforces doesn't need to be repeated in CLAUDE.md, and can't be forgotten. (ADR 0017)

| Rule | Enforced by | File |
| --- | --- | --- |
| Claude Code never reads or edits the answers | `PreToolUse` hook | `.claude/hooks/protect-solutions.mjs`, `.claude/settings.json` |
| Only the checker, gate, diagnosis, validator and harness tests import the answers (solutions module or a course pack's `solutions/` files) | Dependency rules | `.dependency-cruiser.cjs` |
| The pack loader (`scripts/pack/load.ts`, owner role, run by hand) is the one other reader of `solutions/` files: it writes them to the `solutions` schema and refuses a chunk that repeats a hint or feedback | Loader tests | `scripts/test` |
| Student routes never return solutions; new tables are closed to the app role until granted | Database role plus invariant tests | `db/migrations`, `packages/harness/test/invariants` |
| The web app imports no server code and no Node built-in, and the API never reaches the fakes in `evals/` | Dependency rules | `.dependency-cruiser.cjs` |
| Hint state survives sessions and modes | Invariant test | `packages/harness/test/invariants` |
| Course content is valid | Zod schemas in the loader | `packages/course-pack` |
| No regression | `pnpm check` in CI | `.github/workflows` |
| The browser never receives a locked hint, an answer key or a quiz answer before submission; no serious accessibility finding | `pnpm e2e` in CI | `e2e` |

The hook lets Claude Code write *code* that loads the solutions folder at run time. It blocks Claude Code from opening the content itself, and commands that could show it: a search or diff that covers the folder, or SQL on the `solutions` schema. The block message names a form that works; the known limits are in the header of the hook. This keeps answers from ending up in prompts, tests or examples by accident.

**Temporary opt-out (while the shed is built).** With `BOUSSOLE_ALLOW_SOLUTIONS=1` set in `.claude/settings.local.json` (`"env": { "BOUSSOLE_ALLOW_SOLUTIONS": "1" }`), the hook lets Claude Code read and edit the solutions folder. That file is not committed, so each session stays protected unless its owner opts out. This only concerns Claude Code during development: the database roles, dependency rules and invariant tests that keep answers from the tutor model and from students are unchanged. Remove the opt-out before the pilot (ADR 0024).

## Working rhythm

1. `grill-with-docs` on the phase, against `docs/`.
2. `to-issues`, one issue per step.
3. `tdd` for harness modules.
4. `pnpm check` green, `code-review`, merge.
5. A decision that differs from `docs/adr/`: write a new ADR first.

## Local setup

Needs Node 24, pnpm and Docker.

```bash
cp .env.example .env
pnpm install
pnpm db:up
pnpm check
```

`pnpm check` applies the migrations before the tests, so the database only has to be running. `pnpm db:migrate` applies them by hand; `pnpm pack:load agents-ia` loads the pilot course (fake embeddings unless `--embedder titan`); `pnpm invite --email <email> --course <course_id>` prints a one-time invitation token and its link.

`pnpm dev` starts the web app, and the API on the real model: it refuses to start without `BEDROCK_MODEL_ID` and `BEDROCK_JUDGE_MODEL_ID`, or when a course was loaded with fake embeddings. It never falls back to a fake.

## Web app without AWS

```bash
pnpm invite --email lea@example.com --course agents-ia-pilote   # prints a link
pnpm dev:fake                                                   # http://localhost:5173
```

`pnpm dev:fake` runs the API with a fake model, judge and embedder, and says so in the console. The model always gives the same sentence, marked "[Réponse factice]"; the judge is the crude one of the eval run, so its verdicts mean little. It refuses to start when `NODE_ENV` is anything but `development` or `test`, or on a database that is not on this machine, and it cannot reach AWS. It works on a course loaded with either kind of embeddings and only reads the course; attempts, hint state and traces are saved as usual.

The browser only talks to Vite, which forwards `/api/*` to the API without the prefix. Set `PORT` in the shell, not in `.env`, to move the API (default 3000): Vite does not read `.env`. Cookies ignore ports: two worktrees open in the same browser share one session cookie.

On a new database, run `pnpm db:migrate` and `pnpm pack:load agents-ia` first. The link creates one account and works once; choose any password of 10 characters or more, then sign in again with the email of the invitation.

To add a page, put it in `apps/web/src/pages/` and add one line to `apps/web/src/routes.tsx`; on a page that holds what the student typed or chose, the optional third argument of `route()` is the sentence of the expired-session dialog that says so. Its styles go in a `.css` file next to it, not in `styles.css`. A page starts with `AppHeader`, then `PageTitle`, calls the API only with `useLoad()` or the function in `ApiContext`, and links with `Link`. Signing in, an expired session and another account opened in another tab are handled around it.

## A forgotten password

```bash
pnpm reset-password --email lea@example.com   # prints a link
```

Apply migration `0011_password_resets.sql` with `pnpm db:migrate` before the new API starts: without its table, the command and the links fail.

The link lets the student choose a new password and signs them in to the same account, with the same progress. It works once, for 24 hours, and replaces any earlier link of that account. Every other session of the account is closed.

- Whoever holds the link can take the account: be sure who is asking, and send it through a private channel.
- The output names the account: check it before you send the link.
- The link is shown once and only its hash is stored. Do not run the command in CI, and do not send its output to a file.
- The address printed is the local one, as for `pnpm invite`. On another site, replace what comes before `/#`.
- An invitation never accepted has no account: send its link again, or make a new one with `pnpm invite`.

## Browser test

```bash
pnpm --filter @boussole/e2e exec playwright install --only-shell chromium   # once, and after an update of Playwright
pnpm e2e
```

On Linux, add `--with-deps` to the install line if the browser misses system libraries.

It plays the student path (#87) and a password reset (#93) in Chromium, three times each: by touch at 390 px, by mouse at 1280 px and by keyboard alone at 1280 px. It has its own CI job, `pnpm e2e`, and is not part of `pnpm check`, so that nobody needs a browser for `pnpm check`.

- **What runs:** the built site, and the API of `pnpm dev:fake`, on free ports. Never a real model.
- **Data:** an invented course (`e2e/src/course.ts`) in a database named `boussole_e2e_<hash>`, on the server of `.env`. It is made at the start and dropped at the end. After a killed run, it and a temporary folder stay, and the next run in the same worktree removes them. One run at a time per worktree.
- **Leaks:** the test reads every response before the page gets it, and at each step the page, its storage, cookies and console. Every sentence of the hidden texts of the course holds a mark; the test itself unlocks each one when the course allows it. An API reply may hold only the fields listed in `e2e/src/leaks.ts`: a new route or field must be added there, and so must a new response header or cookie.
- **What fails it:** a leak, a finding of axe that is serious or critical, a target under 44 px or under something else, a key that does not work, a focus that cannot be seen, a field whose border is under 3:1, a header of more than one line, a sideways scroll, a console error. Other findings of axe are only printed.
- **No fixed wait, no second try.** Where the site ignores a press for 1 s on purpose, the control says so with `aria-disabled`, and the test waits for the end of it. A press that is ignored without a sign is a bug. `e2e/pause-check.e2e.ts` stops the clock of the page during these pauses: the look, the focus, and the keys that work at once.
- **Options** go to Playwright: `pnpm e2e --project keyboard`.

**When it fails**, `e2e/test-results/` holds a screenshot, a text report and a trace: `pnpm --filter @boussole/e2e exec playwright show-trace <trace.zip>`. This viewer needs a full browser: Chrome, Edge, or Chromium installed without `--only-shell`. In CI, they are the `e2e-failure` file of the run, kept 7 days. Anyone can download it, so the test must only ever hold invented data.

**Not covered:** Safari and a real iPhone. 390 px is Chromium with touch.

**Several worktrees at once:** runs started at the same moment can fail with "tuple concurrently updated". Run it again.

The job is not a required check. If it is ever made one, remove it from the "Protect main" ruleset before a revert of this test: otherwise every PR waits for a job that no longer exists.

## Eval run on a real model

By hand only (#49), never by `pnpm check` nor in CI. It calls Bedrock in `ca-central-1` and is paid. `pnpm evals` without the option always uses the fake model, whatever `.env` or `AWS_PROFILE` say.

1. In `.env`, set the two model IDs. Base IDs and `ca.` profiles only.

   ```bash
   BEDROCK_MODEL_ID=ca.<vendor>.<model>
   BEDROCK_JUDGE_MODEL_ID=ca.<vendor>.<model>
   ```

2. In the shell, name the AWS profile, then load the course with real embeddings and run the cases:

   ```bash
   export AWS_PROFILE=<profile>          # PowerShell: $env:AWS_PROFILE = "<profile>"
   pnpm db:migrate
   pnpm pack:load agents-ia --embedder titan
   pnpm evals --model bedrock
   ```

3. Read `evals/reports/<run>.json`: the model, judge and embedder, every metric, and for each turn its calls, tokens, time and why a model reply was not shown ([how to read it](EVALS.md#why-a-reply-was-not-shown)). The terminal also says how many replies the validator replaced and how many turns the model did not answer in time.
4. To compare two models, change the IDs in `.env` and run `pnpm evals --model bedrock` again.
5. Before the next `pnpm check`, nothing to undo. `pnpm pack:load agents-ia` puts the fake embeddings back if you want them.

## Orca worktrees

Each Orca worker works in its own git worktree with an isolated Postgres database. The `orca.yaml` at the repo root automates the lifecycle via `scripts/worktree-db.ts`, but only if the project is set in Orca to use the repo's `orca.yaml` (see `docs/agents/orca.md`). Before the first `pnpm check`, check that `.env` names a `boussole_wt_` database.

**Start a new worktree manually:**

```bash
# From the primary checkout — run once to start the shared Postgres server
pnpm db:up

# In each new worktree
pnpm install --frozen-lockfile
pnpm exec tsx scripts/worktree-db.ts setup   # creates boussole_wt_<name> and runs migrations

pnpm check   # all tests use the worktree's own database
```

**Tear down when done:**

```bash
pnpm exec tsx scripts/worktree-db.ts archive  # drops the worktree's database
```

Both commands refuse to run in the primary checkout and the archive command refuses to drop any database without the `boussole_wt_` prefix. See `docs/agents/orca.md` for the full multi-agent workflow rules.
