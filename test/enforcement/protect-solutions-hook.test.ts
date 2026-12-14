// The Claude Code hook must block any tool call that names a course pack's solutions folder (ADR 0017).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HOOK = fileURLToPath(new URL("../../.claude/hooks/protect-solutions.mjs", import.meta.url));

function runHook(tool_name: string, tool_input: Record<string, string>, allow?: "1"): number | null {
  // The switch is never inherited from the session running the tests.
  const env = { ...process.env };
  delete env.BOUSSOLE_ALLOW_SOLUTIONS;
  if (allow) env.BOUSSOLE_ALLOW_SOLUTIONS = allow;
  return spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ tool_name, tool_input }), env })
    .status;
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

  it("lets everything through when BOUSSOLE_ALLOW_SOLUTIONS=1", () => {
    expect(runHook("Read", { file_path: "course-packs/agents-ia/solutions/answers.json" }, "1")).toBe(0);
  });
});
