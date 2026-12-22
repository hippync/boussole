// What the validator needs from the answers store for one exercise. Harness role (ADR 0010).
import type { AnswerKey, WrittenHints } from "@boussole/course-pack";
import type { Sql } from "@boussole/db";
import { answerKeyFor } from "../solutions/answer-key.ts";
import { writtenHintsFor } from "../solutions/hints.ts";
import { leakProbes, type Probe } from "./leak.ts";

/** `key` goes to the judge only. Of `writtenHints`, only the allowed level may be shown or sent to the loop. */
export interface HiddenContent {
  key: AnswerKey;
  writtenHints: WrittenHints;
  probes: Probe[];
}

export async function hiddenContentFor(
  harness: Sql,
  courseId: string,
  exerciseId: string,
  statement: string,
): Promise<HiddenContent> {
  const [key, writtenHints] = await Promise.all([
    answerKeyFor(harness, courseId, exerciseId),
    writtenHintsFor(harness, courseId, exerciseId),
  ]);
  return { key, writtenHints, probes: leakProbes(key, statement) };
}
