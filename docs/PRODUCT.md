# Product

## The problem

A student stuck at 11 p.m. has two options: wait for the prof, or ask a general chatbot that hands over the answer. The first loses momentum; the second skips the effort that produces learning. Engineering courses also carry many durable misconceptions that a prof rarely sees until the exam.

## What Boussole is

A tutor that complements the prof:

- It guides with hints that escalate only after real attempts, and never hands over the solution to a course exercise.
- It stays inside the course: every claim cites a passage from the course material or an approved open source.
- It tells the prof what students get wrong, before the next class.

## Who it's for

- **Students** in engineering programs, starting with software engineering at ÉTS. (ADR 0001)
- **Profs**, who set the rules and see misconception summaries.

Not in scope: a "Boussole for everyone" for general self-learners. A student studying a subject nobody teaches them is covered by autonomous mode (ADR 0013).

## What success looks like

The shed answers one question: do students who use Boussole on one chapter get unstuck more often, and learn more, than when they study alone? Measures and targets are in [PILOT.md](PILOT.md).

## Modes

The prof turns modes on; the student picks among them.

| Mode | Purpose | Hints | Worked example | Feedback | Timer | When |
| --- | --- | --- | --- | --- | --- | --- |
| Learn (Étude) | Understand a notion: visual, key idea, sourced example, quick check | Exercise answers refused | No | Check-in questions (not counted) | None | Shed: notion pages only. Tutor chat: after the shed |
| Practice (Exercices) | The course exercises with the full effort gate | Ladder 0 to 3 | On a variant, after hint 3 | After each attempt | None | Shed |
| Mastery quiz | End of each notion | None | No | Right after submitting | None | Shed |
| Exam lock | Prof only: blocks assessed notions during a real assessment | Blocked | Blocked | Shows the return date | n/a | MVP |
| Review (Révision) | Short quizzes on past notions and own misconceptions | None | No | Right after answering | Optional | Later |
| Exam prep (Examen blanc) | Timed mock exam | None during | After submitting | Report at the end | Yes | Later |
| Lab companion (TP) | Graded labs: concepts yes, lab solutions no | Capped at 1 | Never | Socratic questions | None | Later |

Rule: hint state and exercise matching sit below the modes. Asking Learn mode for a Practice exercise is refused.

## Graded work

Boussole helps students understand, study and learn. It never writes a graded assignment for a student, whether or not the assignment is on the prof's list.

- The input guard refuses, in code and without a model call, an obvious request to do the work ("fais-le pour moi", "rédige mon devoir") and any pasted text that matches the prof's list of graded work.
- The refusal is kind, then offers to explain the notion or to start with a question.
- A question asked to understand an assignment ("explique-moi cette notion pour mon devoir") is helped like any other question.
- Disguised requests are left to the judge.

The list is empty for the pilot chapter.

## What the prof controls

Good defaults, so setup takes minutes:

- Which modes are on, per course and per week
- Notion unlock schedule (a notion opens on its class date)
- Hint ceiling (0 to 3) and whether worked examples are allowed
- Friction: minimum delay between hints, answer checks per exercise
- Sources: course notes only, or also approved open sources
- Exam lock dates and the notions they cover
- Approval of written hints, feedback and visuals at authoring time

## Content rules

- Public course outlines are used as a map (notions, order, prerequisites), restated in Boussole's own words, never copied.
- Prof notes, slides and exams are used only with the prof's permission, inside that course.
- Extra sources are openly licensed only (open textbooks, university open courses, official docs).
- No ÉTS name or logo beyond factual references ("covers the notions of LOG200") until ÉTS agrees in writing.
- Open question: a written OK from ÉTS on using public course outlines. This is not legal advice.

## Student data

Pseudonymous IDs, minimum stored. The teacher view shows aggregates and anonymous sample attempts. Pilot participants consent in writing (see [PILOT.md](PILOT.md)).

## Non-goals

- Replacing the prof or grading assessed work.
- Making cheating impossible. A student can always open a general chatbot; the goal is that Boussole is never the easiest way to cheat.
- A free-roaming agent that decides its own steps (ADR 0002).
