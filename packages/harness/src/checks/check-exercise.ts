// The answer check of the student turn (docs/ARCHITECTURE.md, step 4), against the database.
import type { AnswerKey, AnswerVsExpected } from "@boussole/course-pack";
import type { Sql } from "@boussole/db";
import { answerKeyFor } from "../solutions/answer-key.ts";
import type { RubricPart } from "../validator/judge-prompts.ts";
import { type Judge, type JudgeUsage, NO_JUDGE_CALL, judgeAttempt } from "../validator/judge.ts";
import { type AnswerCheck, type ItemResult, checkAnswer } from "./answer-check.ts";
import type { AttemptQuality } from "./attempt-quality.ts";
import { buildAnswerVsExpected } from "./answer-vs-expected.ts";

/** `courseId` and `userId` come from the session, never from the request body. */
export interface ExerciseRef {
  courseId: string;
  exerciseId: string;
  userId: string;
}

/** The judge for rubrics and borderline attempts, and the exercise text students already see. */
export interface Judging {
  judge: Judge;
  statement: string;
}

/** `unreadable`: a letter order the checker cannot read; the student is asked to rewrite it (#73). */
type NotCheckedReason = "not_real" | "no_checks_left" | "judge_failed" | "unreadable";

/**
 * `check` and `quality` are what the effort gate takes: `quality` is never borderline once the judge has decided.
 * Never the key: see `AnswerCheck` for who may show `items`. `judge` counts the judge's model calls.
 */
export type ExerciseCheck = (
  | { check: "correct" | "wrong"; items?: ItemResult[] }
  | { check: "not_checked"; reason: NotCheckedReason; items?: ItemResult[] }
) & { quality: AttemptQuality; judge: JudgeUsage };

/**
 * Grades an attempt with the exercise's key (docs/SECURITY.md: checker as oracle). Not real, or no check left: the
 * key is not read and the judge is not called. A borderline attempt, and a rubric the code cannot grade, go to the
 * judge in one call; a judge failure checks nothing. An unreadable letter order checks nothing either, and never goes
 * to the judge. Reads `checks_used` but does not count the check: the effort gate does. `sql` uses the harness role.
 */
export async function checkExerciseAttempt(
  sql: Sql,
  { courseId, exerciseId, userId }: ExerciseRef,
  attempt: string,
  quality: AttemptQuality,
  { judge, statement }: Judging,
): Promise<ExerciseCheck> {
  const notChecked = (reason: NotCheckedReason, q = quality, usage = NO_JUDGE_CALL) =>
    ({ check: "not_checked", reason, quality: q, judge: usage }) as const;
  if (quality.outcome === "not_real") return notChecked("not_real");

  const [exercise] = await sql<{ max_checks: number; checks_used: number }[]>`
    SELECT e.max_checks, COALESCE(h.checks_used, 0) AS checks_used
    FROM exercises e LEFT JOIN hint_state h
      ON h.course_id = e.course_id AND h.exercise_id = e.id AND h.user_id = ${userId}
    WHERE e.course_id = ${courseId} AND e.id = ${exerciseId}`;
  if (!exercise) throw new Error(`No exercise ${exerciseId} in this course`);
  if (exercise.checks_used >= exercise.max_checks) return notChecked("no_checks_left");

  const key = await answerKeyFor(sql, courseId, exerciseId);
  const result = checkAnswer(key, attempt);
  if (result.outcome === "unreadable") return notChecked("unreadable");
  const needsCriteria = result.outcome === "needs_judge";
  if (quality.outcome === "real" && !needsCriteria)
    return { ...graded(result), quality, judge: NO_JUDGE_CALL };

  const rubric = needsCriteria ? rubricParts(key, result) : undefined;
  const judged = await judgeAttempt(judge, { statement, attempt, ...(rubric ? { rubric } : {}) });
  // No item outcomes either: with no check counted, they would be a free verdict.
  if (!judged.ok) return notChecked("judge_failed", quality, judged.usage);

  const resolved: AttemptQuality =
    quality.outcome === "real" || judged.verdict.tentative
      ? { outcome: "real" }
      : { outcome: "not_real", reason: "judge" };
  if (resolved.outcome === "not_real") return notChecked("not_real", resolved, judged.usage);
  const final = rubric ? withCriteria(result, rubric, judged.verdict.criteres ?? []) : result;
  return { ...graded(final), quality: resolved, judge: judged.usage };
}

function graded(result: AnswerCheck): { check: "correct" | "wrong"; items?: ItemResult[] } {
  if (result.outcome === "needs_judge" || result.outcome === "unreadable")
    throw new Error("An attempt was left ungraded");
  return { check: result.outcome, ...itemsOf(result) };
}

function itemsOf(result: AnswerCheck): { items?: ItemResult[] } {
  return result.items ? { items: result.items } : {};
}

/** The criteria the judge grades: the rubric, or each rubric item left once every code item is right. */
function rubricParts(key: AnswerKey, result: AnswerCheck): RubricPart[] {
  if (key.check_type === "rubric") return [{ criteria: key.rubric }];
  if (key.check_type !== "per_item") throw new Error("Only a rubric needs the judge");
  return (result.items ?? []).flatMap(({ id, outcome }) => {
    const item = key.items[id];
    return outcome === "needs_judge" && item?.type === "rubric" ? [{ part: id, criteria: item.rubric }] : [];
  });
}

/** A rubric is met only if every one of its criteria is, with or without `pass: "both"`. */
function withCriteria(result: AnswerCheck, rubric: RubricPart[], criteres: boolean[]): AnswerCheck {
  let next = 0;
  const met = rubric.map((p) => {
    const own = criteres.slice(next, (next += p.criteria.length));
    return own.length === p.criteria.length && own.every(Boolean);
  });
  if (!result.items) return { outcome: met[0] ? "correct" : "wrong" };
  const byPart = new Map(rubric.map((p, i) => [p.part, met[i]]));
  const items = result.items.map((item) =>
    item.outcome === "needs_judge"
      ? { id: item.id, outcome: byPart.get(item.id) ? ("correct" as const) : ("wrong" as const) }
      : item,
  );
  return { outcome: items.every((i) => i.outcome === "correct") ? "correct" : "wrong", items };
}

/** "Answer vs expected" once the effort gate allows hint level 2 (ADR 0023). Below it, the key is not read. */
export async function answerVsExpectedFor(
  sql: Sql,
  { courseId, exerciseId }: Omit<ExerciseRef, "userId">,
  attempt: string,
  allowedHintLevel: number,
): Promise<AnswerVsExpected | null> {
  if (allowedHintLevel < 2) return null;
  return buildAnswerVsExpected(await answerKeyFor(sql, courseId, exerciseId), attempt, allowedHintLevel);
}
