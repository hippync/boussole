// The Claude Code hook must block any tool call that names a course pack's solutions folder (ADR 0017).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HOOK = fileURLToPath(new URL("../../.claude/hooks/protect-solutions.mjs", import.meta.url));

function runHook(tool_name: string, tool_input: Record<string, string>): number | null {
  return spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ tool_name, tool_input }) }).status;
}

describe("protect-solutions hook", () => {
  it.each([
    ["Read", { file_path: "/repo/course-packs/agents-ia/solutions/answers.json" }],
    ["Edit", { file_path: "course-packs/agents-ia/solutions/hints.json" }],
    ["Grep", { pattern: "x", path: "course-packs/agents-ia/solutions" }],
    ["Glob", { pattern: "course-packs/*/solutions/**" }],
    ["Bash", { command: "cat course-packs/agents-ia/solutions/feedback.json" }],
    ["Read", { file_path: "C:\\repo\\course-packs\\agents-ia\\solutions\\answers.json" }],
  ])("blocks %s on %j", (tool, input) => {
    expect(runHook(tool, input)).toBe(2);
  });

  it.each([
    ["Read", { file_path: "course-packs/agents-ia/exercises.json" }],
    ["Bash", { command: "pnpm check" }],
  ])("allows %s on %j", (tool, input) => {
    expect(runHook(tool, input)).toBe(0);
  });
});
