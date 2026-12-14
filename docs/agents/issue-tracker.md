# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues on `hippync/boussole`. Use the `gh` CLI for all operations.

## How work is organized

- One milestone per phase of [docs/ROADMAP.md](../ROADMAP.md) ("Phase 2: course pack", ...). Its description is the phase's "Done when".
- One issue per step of a phase, in that phase's milestone. Each issue ends with a **Done when:** line.
- A pull request closes its issues with `Closes #<n>` in its body.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..." --milestone "Phase 2: course pack"`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label`, `--milestone` and `--state` filters.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (database id, as in **Blocking** below). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.

## In Claude Code cloud sessions

Only `gh api` (REST) works there; `gh issue`, `gh pr` and GraphQL are refused. Use these instead:

- **Create**: `gh api repos/hippync/boussole/issues -f title="..." -F body=@body.md -F milestone=<milestone-number>`
- **Read**: `gh api repos/hippync/boussole/issues/<n> --jq '{number, title, body, labels: [.labels[].name]}'` and `gh api repos/hippync/boussole/issues/<n>/comments --jq '.[].body'`
- **List**: `gh api 'repos/hippync/boussole/issues?state=open&milestone=<milestone-number>&per_page=100'` (the result also holds pull requests: drop items with a `pull_request` key)
- **Comment**: `gh api repos/hippync/boussole/issues/<n>/comments -F body=@comment.md`
- **Labels**: `gh api repos/hippync/boussole/issues/<n>/labels -f 'labels[]=ready-for-agent'`; remove with `gh api -X DELETE repos/hippync/boussole/issues/<n>/labels/<label>`
- **Close**: `gh api -X PATCH repos/hippync/boussole/issues/<n> -f state=closed -f state_reason=completed`
- **Milestones**: `gh api 'repos/hippync/boussole/milestones?state=all' --jq '.[] | "\(.number) \(.title)"'`

The project board can't be changed from a cloud session; closing an issue moves its card through the board's automation.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

## When a skill says "publish to the issue tracker"

Create a GitHub issue in the milestone of the phase it belongs to.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.
