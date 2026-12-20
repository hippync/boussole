import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Orca silently ignores keys it does not know, so a misplaced key means no setup and no error.
// The repo has no YAML parser: this reads only the two-level layout orca.yaml uses.
function readOrcaYaml(): Record<string, string[]> {
  const keys: Record<string, string[]> = {};
  let parent = "";
  let current = "";
  for (const line of readFileSync(new URL("../../orca.yaml", import.meta.url), "utf8").split(/\r?\n/)) {
    const key = /^( {2})?(\w+):\s*(.*)$/.exec(line);
    if (key) {
      const [, indent, name = "", value = ""] = key;
      if (!indent) parent = name;
      current = indent ? `${parent}.${name}` : name;
      keys[current] = value && value !== "|" ? [value] : [];
    } else if (line.trim() && !line.startsWith("#")) {
      keys[current]?.push(line.trim());
    }
  }
  return keys;
}

it("orca.yaml has setup and archive under scripts, and the startup policy at the top level", () => {
  expect(readOrcaYaml()).toEqual({
    setupAgentStartupPolicy: ["wait-for-setup"],
    scripts: [],
    // One command per line: Orca stops at the first line that fails.
    "scripts.setup": ["pnpm install --frozen-lockfile", "pnpm exec tsx scripts/worktree-db.ts setup"],
    "scripts.archive": ["pnpm exec tsx scripts/worktree-db.ts archive"],
  });
});
