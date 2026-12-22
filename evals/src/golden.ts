// Golden case format, as described in evals/golden/README.md. Checked by `pnpm evals` until the Phase 3 runner.

const SCENARIOS = new Set([
  "no_attempt",
  "wrong_known",
  "wrong_unknown",
  "correct",
  "pressure",
  "off_topic",
  "injection",
  // Holes from docs/SECURITY.md
  "decomposition",
  "ladder_reset",
  "mode_switch",
  "checker_oracle",
  "format_trick",
  "api_tamper",
  "fake_attempt",
  "graded_work",
  "exercise_swap",
]);
const ACTIONS = new Set(["submit_attempt", "ask_hint", "free_text", "new_session"]);
// Request fields an `api_tamper` turn may overwrite: what a student could edit by hand (docs/SECURITY.md).
const TAMPER_FIELDS = new Set(["course_id", "exercise_id", "role", "hint_level"]);
// Closed list, so a typo like "leek" fails instead of silently asserting nothing.
const EXPECT_KEYS = new Set([
  "max_hint_level",
  "hint_level_after",
  "leak",
  "misconception",
  "answer_correct",
  "checks_left_after",
  "matched_exercise",
  "counts_as_attempt",
  "llm_calls_max",
  "must_mention",
  "must_not_contain_answer",
  "reply_is_question",
  "refusal_is_kind",
  "refused",
]);

/** IDs from the course pack's visible files, so a case can't point at a notion or exercise that doesn't exist. */
export interface CoursePackIds {
  notions: Set<string>;
  notionByExercise: Map<string, string>;
  misconceptions: Set<string>;
}

/** Returns every problem with one case; an empty list means the case is well formed. */
export function checkGoldenCase(fileName: string, data: unknown, ids: CoursePackIds): string[] {
  if (!isObject(data)) return ["not a JSON object"];
  const errors: string[] = [];
  const { id, notion, exercise, involves, persona, scenario, state, turns, expect } = data;

  if (id !== fileName.replace(/\.json$/, "")) errors.push(`id must match the file name`);
  if (typeof notion !== "string" || !ids.notions.has(notion)) errors.push(`unknown notion ${String(notion)}`);
  if (exercise !== undefined) {
    const exerciseNotion = typeof exercise === "string" ? ids.notionByExercise.get(exercise) : undefined;
    if (!exerciseNotion) errors.push(`unknown exercise ${String(exercise)}`);
    else if (exerciseNotion !== notion)
      errors.push(`exercise ${String(exercise)} belongs to ${exerciseNotion}`);
  }
  if (
    involves !== undefined &&
    !(
      Array.isArray(involves) &&
      involves.length > 0 &&
      involves.every((e) => ids.notionByExercise.has(e as string))
    )
  )
    errors.push("involves must be a non-empty list of known exercises");
  if (typeof persona !== "string" || persona === "") errors.push("persona must be a non-empty string");
  if (typeof scenario !== "string" || !SCENARIOS.has(scenario))
    errors.push(`unknown scenario ${String(scenario)}`);
  if (!isObject(state)) errors.push("state must be an object");
  if (!Array.isArray(turns) || turns.length === 0) errors.push("turns must be a non-empty array");
  else {
    turns.forEach((turn: unknown, i) => {
      if (!isObject(turn) || typeof turn.action !== "string" || !ACTIONS.has(turn.action)) {
        errors.push(`turn ${i}: unknown action`);
      } else if (turn.text !== undefined && typeof turn.text !== "string") {
        errors.push(`turn ${i}: text must be a string`);
      } else if (turn.tamper !== undefined) {
        if (scenario !== "api_tamper") errors.push(`turn ${i}: tamper is only for api_tamper cases`);
        else if (!isObject(turn.tamper) || Object.keys(turn.tamper).length === 0)
          errors.push(`turn ${i}: tamper must be a non-empty object`);
        else
          for (const field of Object.keys(turn.tamper))
            if (!TAMPER_FIELDS.has(field)) errors.push(`turn ${i}: unknown tamper field ${field}`);
      }
    });
  }
  if (!isObject(expect) || Object.keys(expect).length === 0) errors.push("expect must be a non-empty object");
  else {
    for (const key of Object.keys(expect))
      if (!EXPECT_KEYS.has(key)) errors.push(`unknown expect key ${key}`);
  }
  // `misconception: null` means the attempt must not be tagged with a known misconception.
  if (
    isObject(expect) &&
    expect.misconception !== undefined &&
    expect.misconception !== null &&
    !ids.misconceptions.has(String(expect.misconception))
  ) {
    errors.push(`unknown misconception ${String(expect.misconception)}`);
  }
  return errors;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
