# Decisions

Every decision taken for Boussole, with its main reason. Each links to an ADR with the context, the alternatives and the consequences. To change one, write a new ADR that supersedes it.

| # | Decision | Main reason |
| --- | --- | --- |
| 0001 | [Boussole is for students, engineering first](adr/0001-students-engineering-first.md) | Engineering is the author's domain, so content and pedagogy can be judged with confidence. |
| 0002 | [A workflow, not a free-roaming agent](adr/0002-workflow-not-agent.md) | Each turn is predictable, so it can be tested and audited. |
| 0003 | [Pi runs the loop; the pedagogy lives in our harness](adr/0003-pi-runs-the-loop.md) | Pi is small and readable, and `pi-ai` gives provider choice (Bedrock now, a local model later). |
| 0004 | [TypeScript app and harness; Python worker later](adr/0004-typescript-and-python-worker.md) | One language for the whole request path. |
| 0005 | [The effort gate is code](adr/0005-effort-gate-is-code.md) | Prompt pressure can't move it. |
| 0006 | [The validator runs after generation, as code](adr/0006-validator-outside-the-loop.md) | Leaks become measurable and blocking in CI. |
| 0007 | [The LLM writes content when the course pack is built; code serves it at run time](adr/0007-authoring-time-llm-runtime-code.md) | Safety: approved content can't leak. |
| 0008 | [Hybrid hints: written content, LLM phrasing](adr/0008-hybrid-hints.md) | Keeps the safety of written hints. |
| 0009 | [Attempts are graded by code according to a check type](adr/0009-answer-check-by-type.md) | Fast, consistent and testable. |
| 0010 | [Answers live in a separate store, reachable only by the harness](adr/0010-solutions-store.md) | The guarantee is enforced by the database, not by discipline. |
| 0011 | [Visuals come from data-filled templates](adr/0011-visual-templates.md) | Portable across courses: only the JSON changes. |
| 0012 | [The mastery quiz measures; exercises teach](adr/0012-quiz-measures.md) | Zero tokens. |
| 0013 | [Every notion carries a source label; autonomous mode first](adr/0013-source-labels-autonomous.md) | The shed can run without a prof. |
| 0014 | [Two deployment modes behind one interface; the shed on AWS](adr/0014-deployment-modes.md) | Hosted is fastest to build. |
| 0015 | [Postgres with pgvector is the only datastore](adr/0015-postgres-pgvector.md) | One system to run and back up. |
| 0016 | [Build the shed first](adr/0016-build-the-shed-first.md) | Real evidence before more design. |
| 0017 | [Rules are enforced by code, not repeated in prose](adr/0017-enforce-in-code.md) | A violation becomes a failing build, not a hope. |
| 0018 | [Claude Code workflow: Pocock subset plus Karpathy CLAUDE.md](adr/0018-claude-code-workflow.md) | Grilling against docs catches design gaps before code. |
| 0019 | [Evals block release; leak rate must be 0 %](adr/0019-evals-block-release.md) | Safe to change prompts, models and code. |
| 0020 | [French for students and prompts; English for code and docs](adr/0020-languages.md) | Students learn in their language. |
| 0021 | [Visual templates grow by form, carry a gate level and get their data from code](adr/0021-visual-forms-and-contract.md) | The "only from hint 2" rule becomes a check, and computed visuals are correct by construction. |
| 0022 | [Chunks are embedded with Titan Text Embeddings V2, 1024 dimensions](adr/0022-embedding-model.md) | Multilingual and available in `ca-central-1`; a fake embedder keeps CI offline. |
| 0023 | ["Answer vs expected" is built by code at run time](adr/0023-answer-vs-expected-at-run-time.md) | Its data exists only once the student answers; the answer checker already reads the key. |
| 0024 | [Claude Code may read the solutions folder while the shed is built](adr/0024-solutions-hook-dev-opt-out.md) | Temporary, local opt-out; protections against the model and students are unchanged. |
| 0025 | [Chunk types are chosen by what the harness does with them](adr/0025-chunk-types-by-use.md) | Ten types, each meant for a step of the turn; set by an author mark, else by rules. |
| 0026 | [In the pilot, code builds the reply when it knows what to say](adr/0026-code-built-replies-in-the-pilot.md) | Approved text cannot leak and costs no call; narrows 0008. |
| 0027 | [A failed quiz sends the student back to the notion, and locks nothing](adr/0027-failed-quiz-locks-nothing.md) | Three questions are too coarse to close a door; softens 0012. |

## Open questions

- Hybrid vs fully written hints: decided hybrid, revisit with pilot data (ADR 0008).
- Which Bedrock model: chosen in Phase 4 by running the golden set on two or three candidates.
- Linking visuals to chunk types: a visual's cited chunks (`chunk_ids`) could tell when it helps (definition or summary: notion page; mechanism or procedure: hints 1–2; contrast or pitfall: feedback; never an exercise chunk). Revisit in #18 or Phase 4 if it proves useful (ADRs 0021, 0025).
- Written OK from ÉTS on using public course outlines.
- Research ethics review if pilot results are published.
