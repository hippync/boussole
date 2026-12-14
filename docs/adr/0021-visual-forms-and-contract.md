# 0021. Visual templates grow by form, carry a gate level and get their data from code

Status: accepted (December 2026)

## Context

ADR 0011 set the rule: visuals are templates filled with JSON, picked by form of knowledge. An outside review proposed about 30 subject components (vector 3D, free-body diagram, Dijkstra, sorting, UML, heatmaps...), visuals made from student uploads, and AI images for concepts. Most of those components are one of our six forms with different data. Three gaps remain: the "only from hint 2" rule lives in prose, nothing guarantees that a computed visual (an algorithm trace, a plotted function) is correct, and nothing says how the library grows.

## Decision

1. **Contract.** Every authored visual declares `min_hint_level` and `chunk_ids`. Level 0 means it may be shown on the notion page. A higher level means the effort gate shows it only once that hint level is unlocked (`answer_vs_expected` is 2). The validator checks every label against the listed chunks, and checks that a notion visual contains no value from that notion's exercises (statement or answer key).
2. **Steps wrap any template.** `steps` is an ordered list of frames, each a complete JSON for one template. Algorithm walk-throughs (graph search, sorting, state machine traces) are a template plus frames, not new components. `step_stack` stays as it is.
3. **Code computes, the LLM labels.** When a visual shows the result of an algorithm, a function or a physical model, code computes the frames or points at authoring time from the inputs. The LLM picks the inputs and writes the labels. The validator reruns the computation.
4. **Choice at run time is a lookup** on notion × misconception × hint level. Feedback for a misconception may name an approved visual. No model call picks a visual.
5. **The library grows from evidence.** A new template is added only when real notions have no fitting form (the 20-notion count in ARCHITECTURE.md, then each new course pack). After the shed: Flow, then `steps`, then what the count shows.

## Why

- `min_hint_level` turns a prose rule into a check the gate and tests enforce (ADR 0017).
- Computed data is correct by construction; checking LLM-filled numbers afterwards is weaker.
- A few forms plus frames cover most of the proposed components and stay portable (ADR 0011).
- A lookup costs zero tokens and is testable (ADR 0007).

## Alternatives considered

- A catalog of about 30 subject components built up front: most are existing forms; builds before evidence (ADR 0016).
- The LLM fills all data and the validator checks the maths afterwards.
- The model picks a visual at run time from the student's difficulty: adds a model call for something a lookup decides.
- Visuals from student uploads at run time: no prof approval, no grounding (ADR 0007).
- Generated images for concepts: can't be checked against the course; the source figure stays the fallback.
- Mastery heatmaps for profs: the teacher view comes after the pilot, and the design avoids a wall of metrics.

## Consequences

The shed takes only point 1: two schema fields in Phase 2, gate tests for `min_hint_level`, and the value check in the validator. Points 2 to 5 come after the shed. Computed maths visuals need the Python worker. Candidates after Flow and `steps`, if the count supports them: grid (comparison matrix, truth table), annotated equation, 2D plane with vectors, then 3D. A prerequisite map can be drawn from `notion-map.json` by code.
