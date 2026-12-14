import { z } from "zod";
import { NonEmpty } from "./ids.ts";

/** Fields of each check, by check type (ADR 0009). `per_item` combines them. */
const checks = {
  exact: { expected: NonEmpty },
  set: {
    expected: z
      .array(NonEmpty)
      .min(1)
      .refine((xs) => new Set(xs).size === xs.length, "Set has a duplicate"),
  },
  ordered_list: { expected: z.array(NonEmpty).min(1), normalize: NonEmpty.optional() },
  numeric: { expected: z.number(), tolerance: z.number().nonnegative(), unit: NonEmpty.optional() },
  /** `schema` names the JSON schema the attempt must match, like `get_weather`. */
  json_schema: { expected: z.record(z.string(), z.unknown()), schema: NonEmpty },
  rubric: { rubric: z.array(NonEmpty).min(1), pass: z.literal("both").optional() },
};

/** One item of a `per_item` exercise, keyed by `type`. */
export const ItemCheck = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("exact"), ...checks.exact }),
  z.strictObject({ type: z.literal("set"), ...checks.set }),
  z.strictObject({ type: z.literal("ordered_list"), ...checks.ordered_list }),
  z.strictObject({ type: z.literal("numeric"), ...checks.numeric }),
  z.strictObject({ type: z.literal("json_schema"), ...checks.json_schema }),
  z.strictObject({ type: z.literal("rubric"), ...checks.rubric }),
]);
export type ItemCheck = z.infer<typeof ItemCheck>;

/** The hidden answer of one exercise. Read only by the answer checker and the validator. */
export const AnswerKey = z.discriminatedUnion("check_type", [
  z.strictObject({ check_type: z.literal("exact"), ...checks.exact }),
  z.strictObject({ check_type: z.literal("set"), ...checks.set }),
  z.strictObject({ check_type: z.literal("ordered_list"), ...checks.ordered_list }),
  z.strictObject({ check_type: z.literal("numeric"), ...checks.numeric }),
  z.strictObject({ check_type: z.literal("json_schema"), ...checks.json_schema }),
  z.strictObject({ check_type: z.literal("rubric"), ...checks.rubric }),
  z.strictObject({
    check_type: z.literal("per_item"),
    items: z
      .record(z.string().regex(/^[A-Za-z0-9_]+$/), ItemCheck)
      .refine((items) => Object.keys(items).length > 0, "per_item needs at least one item"),
  }),
]);
export type AnswerKey = z.infer<typeof AnswerKey>;
