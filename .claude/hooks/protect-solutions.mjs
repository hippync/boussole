// PreToolUse hook: blocks Claude Code from reading or editing course answers.
// Claude Code may still write code that loads these files at run time.
// Limit: a repo-wide search with no path can still match inside solutions/.
// Exit code 2 blocks the tool call and shows stderr to Claude.
// Temporary opt-out while the project is being built: BOUSSOLE_ALLOW_SOLUTIONS=1, set only in the
// uncommitted .claude/settings.local.json, lets every call through (docs/DEVELOPMENT.md).
import { readFileSync } from "node:fs";

if (process.env.BOUSSOLE_ALLOW_SOLUTIONS === "1") process.exit(0);

const PROTECTED = /course-packs[\\/][^\\/]+[\\/]solutions([\\/]|$)/i;

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}

const t = input.tool_input ?? {};
const targets = [t.file_path, t.path, t.notebook_path, t.pattern, t.command].filter(
  (v) => typeof v === "string",
);

if (targets.some((v) => PROTECTED.test(v))) {
  process.stderr.write(
    "Blocked: course-packs/*/solutions/ holds hidden answers, hints and feedback. " +
      "Write loader code that reads it at run time, but do not open, print or edit its content. " +
      "Ask Hansy if you need a change there (see docs/adr/0010 and 0017).",
  );
  process.exit(2);
}
process.exit(0);
