# Boussole

Boussole is a study tutor for engineering students that guides them to the answer instead of giving it. The prof sets the rules; Boussole steps in when the prof isn't available, or when a student needs another way to see a notion.

An AI tutor is a model plus a harness. Pi runs the agent loop; the teaching lives in the layer we build around it, the **pedagogical harness**:

- **Protects the effort loop:** no worked answer until the student has really tried.
- **Checks every reply:** grounded in the course, at the allowed hint level, never leaking a solution.
- **Shows the prof what students get wrong:** misconceptions tagged on each attempt.
- **Turns every bad reply into a test:** failures become golden cases that block regressions.

Guiding principle: **the LLM writes content once, when the course pack is built; code serves it at run time.** The model is only called for what nothing cheaper can handle.

## Status

Empty repo, docs first. The first build is **the shed**: one chapter, 5 to 10 real classmates, 6 weeks, to prove that someone learns with Boussole before building the rest. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Read in this order

| File | What it answers |
| --- | --- |
| [docs/PRODUCT.md](docs/PRODUCT.md) | What Boussole is, for whom, what's in and out of scope |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Every decision taken, in one line each, with links to the ADRs |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How a student turn runs, the cost funnel, course pack, visuals, sources, stack |
| [docs/SECURITY.md](docs/SECURITY.md) | Anti-cheat: the holes a student could use and how each is closed |
| [docs/EVALS.md](docs/EVALS.md) | Golden set, metrics, release rules |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Build order from an empty repo, with acceptance criteria per phase |
| [docs/PILOT.md](docs/PILOT.md) | How the shed is tested with real students |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | How to build it with Claude Code: skills, hooks, lint rules |
| [docs/adr/](docs/adr/) | One file per decision: context, decision, why, alternatives, consequences |
| [CONTEXT.md](CONTEXT.md) | Glossary: the words used everywhere in code and docs |
| [CLAUDE.md](CLAUDE.md) | Rules Claude Code follows in this repo |
| [design/DESIGN-SPEC.md](design/DESIGN-SPEC.md) | Student screens, tokens, components, visual templates |
| [course-packs/agents-ia/](course-packs/agents-ia/) | The pilot chapter (French), its notion map, hints and hidden answers |
| [evals/golden/](evals/golden/) | Golden case format and first cases |

## Languages

Code, docs and ADRs are in English. Everything a student reads (screens, course content, hints, feedback) and the agent prompts are in French, with technical terms kept in English.

## Starting with Claude Code

1. Paste the Karpathy-inspired CLAUDE.md where [CLAUDE.md](CLAUDE.md) says so.
2. Install the Matt Pocock skills listed in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and run `/setup-matt-pocock-skills`.
3. In plan mode, ask Claude Code to read this README and `docs/ROADMAP.md`, then to start Phase 1 only.
