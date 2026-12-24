import { isDeepStrictEqual } from "node:util";
import { type AnswerKey, AnswerVsExpected, type ItemCheck } from "@boussole/course-pack";
import {
  asItem,
  checkExact,
  checkNumeric,
  firstJsonObject,
  itemTexts,
  listElements,
  sameElement,
  setElements,
} from "./answer-check.ts";

type Row = AnswerVsExpected["rows"][number];

/** From hint level 2 (ADR 0023, design/DESIGN-SPEC.md). */
const MIN_HINT_LEVEL = 2;
const TITLE = "TA RÉPONSE VS L'ATTENDU";

/**
 * "Answer vs expected" for one attempt, built by code (ADR 0023). `answer` is what the student wrote;
 * `expected` describes the expected form (type, count, unit) and never shows a key value. Null below hint
 * level 2, and for a key with nothing to compare (a rubric).
 */
export function buildAnswerVsExpected(
  key: AnswerKey,
  attempt: string,
  allowedHintLevel: number,
): AnswerVsExpected | null {
  if (allowedHintLevel < MIN_HINT_LEVEL) return null;
  let rows: Row[];
  if (key.check_type === "per_item") {
    const texts = itemTexts(key.items, attempt);
    rows = Object.entries(key.items).flatMap(([id, item]) => rowsOf(item, texts[id] ?? "", id));
  } else {
    rows = rowsOf(asItem(key), attempt);
  }
  if (rows.length === 0) return null;
  return AnswerVsExpected.parse({ template: "answer_vs_expected", title: TITLE, rows });
}

function rowsOf(check: ItemCheck, text: string, item?: string): Row[] {
  const field = (name: string) => (item === undefined ? name : name === ANSWER ? item : `${item} · ${name}`);
  switch (check.type) {
    case "rubric":
      return [];
    case "exact":
      return [
        {
          field: field(ANSWER),
          answer: text.trim(),
          expected: "texte",
          ok: checkExact(check.expected, text),
        },
      ];
    case "numeric": {
      const expected = check.unit === undefined ? "nombre" : `nombre en ${check.unit}`;
      return [{ field: field(ANSWER), answer: text.trim(), expected, ok: checkNumeric(check, text) }];
    }
    case "set": {
      const n = check.expected.length;
      const expected = `${n} élément${n > 1 ? "s" : ""}`;
      const elements = setElements(text);
      if (elements.length === 0) return [{ field: field("élément 1"), answer: "", expected, ok: false }];
      const seen = new Set<number>();
      return elements.map((answer, i) => {
        const match = check.expected.findIndex((e, j) => !seen.has(j) && sameElement(e, answer));
        if (match !== -1) seen.add(match);
        return { field: field(`élément ${i + 1}`), answer, expected, ok: match !== -1 };
      });
    }
    case "ordered_list": {
      const elements = listElements(text, check.expected);
      const length = Math.max(elements.length, check.expected.length);
      return Array.from({ length }, (_, i) => {
        const answer = elements[i] ?? "";
        const key = check.expected[i];
        return {
          field: field(`position ${i + 1}`),
          answer,
          expected: key === undefined ? "absent" : "un élément",
          ok: key !== undefined && sameElement(key, answer),
        };
      });
    }
    case "json_schema": {
      const found = firstJsonObject(text)?.value;
      if (!found)
        return [{ field: field("JSON"), answer: text.trim(), expected: "un objet JSON", ok: false }];
      const fields = [...new Set([...Object.keys(check.expected), ...Object.keys(found)])];
      return fields.map((name) => ({
        field: field(VISIBLE.test(name) ? name : UNNAMED_FIELD),
        answer: Object.hasOwn(found, name) ? JSON.stringify(found[name]) : "",
        expected: Object.hasOwn(check.expected, name) ? typeOf(check.expected[name]) : "absent",
        ok:
          Object.hasOwn(check.expected, name) &&
          Object.hasOwn(found, name) &&
          isDeepStrictEqual(found[name], check.expected[name]),
      }));
    }
  }
}

const ANSWER = "réponse";
/** Shown for a field the student gave a blank or invisible name (#99). */
const UNNAMED_FIELD = "(champ sans nom)";
/** At least one character that is not a space, a control, half of a pair, or one Unicode says to show as nothing. */
const VISIBLE = /[^\p{Cc}\p{Cs}\p{Z}\p{Default_Ignorable_Code_Point}]/u;

function typeOf(value: unknown): string {
  if (typeof value === "string") return "texte";
  if (typeof value === "number") return "nombre";
  if (typeof value === "boolean") return "booléen";
  if (Array.isArray(value)) return "liste";
  return value === null ? "null" : "objet";
}
