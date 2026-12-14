# 0024. Claude Code may read the solutions folder while the shed is built

Status: accepted (December 2026), temporary

## Context

ADR 0017 has a Claude Code hook block every read or edit of `course-packs/*/solutions/`. Phase 2 writes loaders and Zod schemas for those files, and a quiz answer file inside that folder. Writing them blind slows the build, and during the build the answers are test data the author wrote.

## Decision

The hook lets every call through when `BOUSSOLE_ALLOW_SOLUTIONS=1` is set. The variable is set only in `.claude/settings.local.json`, which is not committed, so a session is protected unless its owner opts out. Tests run the hook without the variable. The opt-out is removed before the pilot.

## Why

- Unblocks Phase 2 without deleting the hook or its test.
- The default stays protected; opting out is a local, visible choice.

## Alternatives considered

- Remove the hook: loses the protection for later sessions.
- Describe the files' shape by hand: slow, and easy to get wrong.
- Allow reads only: the quiz answer file (Phase 2) must also be written.

## Consequences

This only concerns Claude Code during development. Database roles, dependency rules and invariant tests that keep answers from the tutor model and from students are unchanged (ADR 0010). Before the pilot: remove the opt-out from the hook and from `docs/DEVELOPMENT.md`, and mark this ADR superseded.
