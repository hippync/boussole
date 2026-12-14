import { ChunkType, type Chunk } from "./chunk.ts";
import type { z } from "zod";

/** What the proposer needs from the notion map and exercises.json. Notion N of the chapter is `notions[N - 1]`. */
export interface PackOutline {
  notions: { id: string; source: Chunk["source"] }[];
  exercises: { id: string; notion: string }[];
}

type Block = { kind: "paragraph" | "list" | "code" | "table"; text: string; mark?: string };

const NOTION_HEADING = /^Notion (\d+) : /;
const MISCONCEPTIONS_HEADING = "Idées fausses fréquentes";
const EXERCISES_HEADING = "Exercices";
const EXERCISE_START = /^\*\*(\w+) \(notion \d+\)\.\*\*/;
/** An author mark, invisible once rendered: `<!-- type: contrast -->` sets the type of the next paragraph. */
const MARK = /^<!-- type: (\S+) -->$/;
/** Types an author may mark in a notion section. Pitfalls and exercises have their own sections. */
const MARKABLE = ChunkType.options.filter((t) => t !== "pitfall" && t !== "exercise");

/**
 * Proposes chunks for a chapter, by code (docs/ARCHITECTURE.md, chunking rules). A person reviews the result.
 * - `## Notion N : ...`: one chunk per paragraph; a list or code block stays with the paragraph before it.
 *   Its type comes from an author mark above it, else from its content or opening words (`notionChunkType`).
 * - `## Idées fausses fréquentes`: one pitfall per table row, with the table header.
 * - `## Exercices`: one exercise chunk per exercise, with its list.
 * - Every other section, and the paragraphs before the first exercise or the table, is left out.
 */
export function proposeChunks(markdown: string, pack: PackOutline): Chunk[] {
  const chunks: Chunk[] = [];
  const counters = new Map<string, number>();
  const add = (
    notionId: string,
    type: z.infer<typeof ChunkType>,
    section: string,
    text: string,
    misconception?: string,
  ) => {
    const notion = pack.notions.find((n) => n.id === notionId);
    if (!notion) throw new Error(`Unknown notion ${notionId} in section "${section}"`);
    const key = `${notionId}/${type}`;
    const n = (counters.get(key) ?? 0) + 1;
    counters.set(key, n);
    chunks.push({
      id: `${key}-${n}`,
      notion: notionId,
      type,
      source: notion.source,
      section,
      ...(misconception ? { misconception } : {}),
      text,
    });
  };

  for (const { heading, blocks } of sections(markdown)) {
    const notionNumber = NOTION_HEADING.exec(heading)?.[1];
    if (notionNumber) {
      const notionId = notionAt(pack, Number(notionNumber), heading);
      for (const group of groupWithLeadParagraph(blocks)) {
        const text = group.map((b) => b.text).join("\n\n");
        add(notionId, markedType(group[0]?.mark, heading) ?? notionChunkType(group, text), heading, text);
      }
    } else if (heading === MISCONCEPTIONS_HEADING) {
      for (const table of blocks.filter((b) => b.kind === "table")) {
        const [head, rule, ...rows] = table.text.split("\n");
        for (const row of rows) {
          const cells = row.split("|").map((c) => c.trim());
          const misconception = (cells[1] ?? "").replaceAll("`", "");
          const notionId = notionAt(pack, Number(cells[4]), heading);
          add(notionId, "pitfall", heading, [head, rule, row].join("\n"), misconception);
        }
      }
    } else if (heading === EXERCISES_HEADING) {
      for (const group of groupWithLeadParagraph(blocks)) {
        const exerciseId = EXERCISE_START.exec(group[0]?.text ?? "")?.[1];
        if (!exerciseId) continue;
        const exercise = pack.exercises.find((e) => e.id === exerciseId);
        if (!exercise) throw new Error(`Unknown exercise ${exerciseId}`);
        add(exercise.notion, "exercise", heading, group.map((b) => b.text).join("\n\n"));
      }
    }
  }
  return chunks;
}

function markedType(mark: string | undefined, heading: string): z.infer<typeof ChunkType> | undefined {
  if (mark === undefined) return undefined;
  const type = MARKABLE.find((t) => t === mark);
  if (!type) throw new Error(`Mark "type: ${mark}" in "${heading}" is not one of ${MARKABLE.join(", ")}`);
  return type;
}

/** The type of an unmarked chunk in a notion section. The first rule that matches wins. */
function notionChunkType(group: Block[], text: string): z.infer<typeof ChunkType> {
  if (group.some((b) => b.kind === "code") || /^(\*\*)?Exemple/.test(text)) return "example";
  if (/^\*\*À retenir/.test(text)) return "summary";
  if (/^\*\*(Pourquoi|Conséquence)/.test(text)) return "rationale";
  if (group.some((b) => /^\d+\. /.test(b.text)) || /^\*\*(Règle|Bien )/.test(text)) return "procedure";
  return "definition";
}

function notionAt(pack: PackOutline, n: number, heading: string): string {
  const notion = pack.notions[n - 1];
  if (!notion) throw new Error(`No notion ${n} in the notion map, for section "${heading}"`);
  return notion.id;
}

/** `## ` sections, each split into blocks at blank lines. A code block is one block, blank lines included. */
function sections(markdown: string): { heading: string; blocks: Block[] }[] {
  const result: { heading: string; blocks: Block[] }[] = [];
  let lines: string[] = [];
  let inCode = false;
  let mark: string | undefined;
  const flush = () => {
    const current = result.at(-1);
    if (current && lines.length > 0) {
      current.blocks.push({ ...block(lines.join("\n")), ...(mark ? { mark } : {}) });
      mark = undefined;
    }
    lines = [];
  };
  for (const line of markdown.split("\n")) {
    if (line.startsWith("```")) inCode = !inCode;
    const marked = inCode ? undefined : MARK.exec(line.trim())?.[1];
    if (marked) {
      flush();
      mark = marked;
    } else if (!inCode && line.startsWith("## ")) {
      flush();
      result.push({ heading: line.slice(3).trim(), blocks: [] });
    } else if (!inCode && line.trim() === "") {
      flush();
    } else if (result.length > 0 && !(line.startsWith("# ") && !inCode)) {
      lines.push(line);
    }
  }
  flush();
  return result;
}

function block(text: string): Block {
  if (text.startsWith("```")) return { kind: "code", text };
  if (text.startsWith("|")) return { kind: "table", text };
  if (/^([-*] |\d+\. )/.test(text)) return { kind: "list", text };
  return { kind: "paragraph", text };
}

/** Each paragraph starts a group; lists, code and tables join the group before them. */
function groupWithLeadParagraph(blocks: Block[]): Block[][] {
  const groups: Block[][] = [];
  for (const b of blocks) {
    const last = groups.at(-1);
    if (b.kind === "paragraph" || !last) groups.push([b]);
    else last.push(b);
  }
  return groups;
}
