import { z } from "zod";
import { ChunkId } from "./chunk.ts";
import { NonEmpty, NotionId } from "./ids.ts";

/** Templates a course pack writes a visual for. `answer_vs_expected` is built by code (ADR 0023). */
export const AUTHORED_TEMPLATES = ["step_stack", "gauge"] as const;

/** What every authored visual declares (ADR 0021). */
const contract = {
  notion: NotionId,
  title: NonEmpty,
  /** 0: shown on the notion page. Higher: only once the effort gate has unlocked that hint level. */
  min_hint_level: z.int().min(0).max(3),
  /** The chunks its labels come from. */
  chunk_ids: z.array(ChunkId).min(1),
};

/** Each step gives the whole stack, so it can grow and unwind (design/DESIGN-SPEC.md). */
const StepStack = z.strictObject({
  template: z.literal("step_stack"),
  ...contract,
  steps: z
    .array(
      z.strictObject({
        stack: z
          .array(z.strictObject({ tag: NonEmpty, text: NonEmpty, tone: z.enum(["neutral", "accent"]) }))
          .refine(
            (items) => items.filter((i) => i.tone === "accent").length <= 1,
            "One accent per step at most",
          ),
        caption: NonEmpty,
      }),
    )
    .min(1),
});

/** A quantity against a limit. Colours come from the app, not the data. */
const Gauge = z.strictObject({
  template: z.literal("gauge"),
  ...contract,
  limit: z.number().positive(),
  unit: NonEmpty,
  segments: z
    .array(
      z.strictObject({
        id: NonEmpty,
        label: NonEmpty,
        value: z.number().nonnegative(),
        removable: z.boolean(),
      }),
    )
    .min(1)
    .refine((xs) => new Set(xs.map((s) => s.id)).size === xs.length, "Segment IDs must differ"),
});

/** A visual written when the course pack is built. */
export const NotionVisual = z.discriminatedUnion("template", [StepStack, Gauge]);
export type NotionVisual = z.infer<typeof NotionVisual>;

/** Built by the answer checker for one attempt; shown from hint level 2 (ADR 0023). */
export const AnswerVsExpected = z.strictObject({
  template: z.literal("answer_vs_expected"),
  title: NonEmpty,
  rows: z
    .array(z.strictObject({ field: NonEmpty, answer: z.string(), expected: NonEmpty, ok: z.boolean() }))
    .min(1),
});
export type AnswerVsExpected = z.infer<typeof AnswerVsExpected>;
