# Orca worktrees

## Model

One issue = one worktree = one branch = one PR. Branch naming: `feat/<issue>-<slug>` from latest `origin/main`.

## Waves

Work in waves of at most 3 concurrent workers. A wave starts only when the owner says so and every PR of the previous wave is merged.

## Migration rule

Only one open PR at a time may add a database migration. If your issue needs a migration and another PR already has one, wait until that PR is merged before opening yours.

## Worker checklist

Before writing any code, each worker must read:

1. `CLAUDE.md` — behaviour rules and Boussole invariants.
2. The issue it owns — especially the "Done when" criteria.
3. Every ADR cited by the issue.

Before its first `pnpm check`, each worker must check that the database URLs in `.env` name a `boussole_wt_` database. If they do not, the Orca setup did not run: run `pnpm exec tsx scripts/worktree-db.ts setup`. Report only the database name, never the URLs: they contain passwords.

Write tests before code (Goal-Driven Execution, `CLAUDE.md` §1.4).

## Done criteria

A task is done when:

- The issue's "Done when" criteria are all met.
- `pnpm check` passes (green, 0 % solution leak rate).
- Failures are reported as-is — do not hide them.

## Security rules

- Never open or print `course-packs/*/solutions/`. Never set `BOUSSOLE_ALLOW_SOLUTIONS`.
- Never weaken a hook, test, or dependency rule.
- `pnpm pack:load` is fine; it uses the owner role and the existing guard.
- `pnpm check` must never call AWS. Never commit `.env` or secrets.
- Never merge a PR, force-push, or push to `main`.

## PR format

```
Closes #<issue>

## Summary
<what changed and why>

## Evidence
<test output or screenshot proving the "Done when" criteria>

## For review
<what reviewers should focus on>

## Merge danger
<migrations, breaking changes, invariant touches — or "none">
```

## Worktree lifecycle

Each Orca worker gets its own git worktree with an isolated Postgres database (see `scripts/worktree-db.ts`).

The project must be set in Orca to use the repo's `orca.yaml`: Settings → Repository → "Command source & orca.yaml" → "orca.yaml only". With "Local only", Orca ignores the file and the steps below do not run. Orca reads `setup` from the new worktree and `archive` from the primary checkout, so keep the primary checkout up to date with `main`.

| Event | What happens |
| --- | --- |
| Worktree created | `orca.yaml` `scripts.setup` runs: `pnpm install --frozen-lockfile`, then `scripts/worktree-db.ts setup` |
| `setup` | Creates `boussole_wt_<slug>_<hash>` database, rewrites `.env`, runs migrations, loads `agents-ia` |
| Worktree archived | `orca.yaml` `scripts.archive` runs: `scripts/worktree-db.ts archive` |
| `archive` | Drops the worktree database; leaves the main `boussole` database intact |

The setup script refuses to run in the primary checkout. The archive script refuses to drop any database without the `boussole_wt_` prefix.

The primary checkout owns the shared Postgres server (`pnpm db:up`). Workers connect to it; they do not start their own.

## ALTER ROLE clash

Migrations run `ALTER ROLE boussole_app PASSWORD '...'` and `ALTER ROLE boussole_harness PASSWORD '...'`. These are cluster-wide DDL operations. When two worktrees run `pnpm db:migrate` at the same time, they may both execute `ALTER ROLE` concurrently. In practice Postgres serializes DDL with AccessExclusiveLock, so the operations succeed; they may produce a brief delay or a `could not serialize access` error on very old Postgres versions.

**Proposed fix if this becomes an issue:** wrap the `ALTER ROLE` calls in `SELECT pg_try_advisory_xact_lock(42)` so only one migration runner applies the password at a time, with the others skipping it silently.
