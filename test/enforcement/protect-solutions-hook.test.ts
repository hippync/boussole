// The Claude Code hook must block any tool call that would show a course pack's answers (ADR 0017).
// Every case is made-up JSON given to the hook: no command below is ever run.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HOOK = fileURLToPath(new URL("../../.claude/hooks/protect-solutions.mjs", import.meta.url));
const SETTINGS = new URL("../../.claude/settings.json", import.meta.url);
const ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/[\\/]$/, "");
const PACK = `${ROOT}/course-packs/agents-ia`;

function hook(tool_name: string, tool_input: Record<string, string>, cwd = ROOT, allow?: "1") {
  // The switch is never inherited from the session running the tests.
  const env = { ...process.env };
  delete env.BOUSSOLE_ALLOW_SOLUTIONS;
  if (allow) env.BOUSSOLE_ALLOW_SOLUTIONS = allow;
  const input = JSON.stringify({ tool_name, tool_input, cwd });
  return spawnSync(process.execPath, [HOOK], { input, env, encoding: "utf8" });
}

const runHook = (...args: Parameters<typeof hook>): number | null => hook(...args).status;
const bash = (command: string, cwd?: string) => runHook("Bash", { command }, cwd);
const powershell = (command: string, cwd?: string) => runHook("PowerShell", { command }, cwd);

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
    const input = { file_path: "course-packs/agents-ia/solutions/answers.json" };
    expect(runHook("Read", input, ROOT, "1")).toBe(0);
  });
});

describe("protect-solutions settings", () => {
  const [entry] = JSON.parse(readFileSync(SETTINGS, "utf8")).hooks.PreToolUse;

  it.each(["Read", "Edit", "Write", "Grep", "Glob", "Bash", "PowerShell"])("runs the hook on %s", (tool) => {
    expect(tool).toMatch(new RegExp(`^(${entry.matcher})$`));
  });

  it("finds the hook from any current directory", () => {
    // A relative path breaks after a `cd`, and Claude Code lets the call through when a hook cannot start.
    expect(entry.hooks[0].command).toContain('"${CLAUDE_PROJECT_DIR}/.claude/hooks/protect-solutions.mjs"');
  });
});

describe("1. PowerShell", () => {
  it.each([
    "Get-Content course-packs\\agents-ia\\solutions\\answers.json",
    "gc COURSE-PACKS/agents-ia/Solutions/answers.json",
    "Get-Content -Path:course-packs\\agents-ia\\solutions\\answers.json",
    "Select-String -Path course-packs\\agents-ia\\solutions\\*.json -Pattern x",
    "Select-String -Path course-packs\\*\\*\\*.json -Pattern x",
    "Get-ChildItem -Recurse | Select-String foo",
    "Get-ChildItem -Recurse -Filter *.json | ForEach-Object { Get-Content $_.FullName }",
    "gci course-packs -Recurse -File | sls foo",
    "Select-String foo (Get-ChildItem -Recurse)",
    "$out = git grep foo",
    "Set-Location course-packs\\agents-ia; Get-Content solutions\\answers.json",
  ])("blocks %s", (command) => {
    expect(powershell(command)).toBe(2);
  });

  it.each([
    "Get-ChildItem -Recurse -Filter *.json | Select-Object FullName",
    "Get-ChildItem packages, apps -Recurse | Select-String foo",
    "Get-ChildItem -Path packages\\harness\\src\\solutions -Recurse | Select-String foo",
    "Get-Content course-packs\\agents-ia\\exercises.json",
    "Select-String -Path packages\\harness\\src\\solutions\\*.ts -Pattern foo",
    "pnpm check 2>&1 | Select-String fail",
    "git commit -m @'\nIt's about course-packs/agents-ia/solutions/ and \"git grep foo\"\n'@",
  ])("allows %s", (command) => {
    expect(powershell(command)).toBe(0);
  });
});

describe("2. relative paths", () => {
  it.each([
    ["cd course-packs/agents-ia && cat solutions/answers.json", ROOT],
    ["cd course-packs; cat agents-ia/solutions/answers.json", ROOT],
    ["cat solutions/answers.json", PACK],
    ["cat ./solutions/answers.json", PACK.replaceAll("/", "\\")],
    ["cat agents-ia/../agents-ia/solutions/hints.json", `${ROOT}/course-packs`],
    ["cd solutions", PACK],
    ["cat answers.json", `${PACK}/solutions`],
    ["cat */answers.json", PACK],
    ["cat course-packs/agents-ia/sol*/answers.json", ROOT],
    ["jq . < solutions/answers.json", PACK],
    ["echo x > solutions/answers.json", PACK],
    ["node -e \"console.log(require('fs').readFileSync('solutions/answers.json', 'utf8'))\"", PACK],
    ["git show HEAD:./solutions/answers.json", PACK],
  ])("blocks %s from %s", (command, cwd) => {
    expect(bash(command, cwd)).toBe(2);
  });

  it("blocks a file tool from inside the pack", () => {
    expect(runHook("Read", { file_path: "solutions/answers.json" }, PACK)).toBe(2);
    expect(runHook("Grep", { pattern: "x", path: "solutions" }, PACK)).toBe(2);
    expect(runHook("Glob", { pattern: "solutions/*" }, PACK)).toBe(2);
  });

  it.each([
    ["cat exercises.json", PACK],
    ["cd ../.. && pnpm check", PACK],
    ["cat solutions/index.ts", `${ROOT}/packages/harness/src`],
    ["cat course-packs/agents-ia/*.json", ROOT],
  ])("allows %s from %s", (command, cwd) => {
    expect(bash(command, cwd)).toBe(0);
  });
});

describe("3. wide searches", () => {
  it.each([
    "git grep -n foo",
    "git grep foo HEAD",
    "git grep foo origin/main",
    "git grep foo -- course-packs",
    "git grep foo -- .",
    "git -C course-packs grep foo",
    // Git does not exclude the files with this one: the pattern needs a final /*.
    "git grep foo -- ':(top,exclude)course-packs/*/solutions'",
    "cd packages && git grep foo -- .. ':!course-packs'",
    "grep -rn foo .",
    "grep -rn foo",
    "grep -R -A 3 foo course-packs/agents-ia",
    "grep -rne foo ..",
    "rg foo",
    "rg -A 3 foo > out.txt",
    "rg foo course-packs",
    "rg -g '!**/solutions/**' -g '*.json' foo",
    "pnpm check; rg foo",
    'echo "$(git grep foo)"',
    "bash -c 'git grep foo'",
    "rg -l foo | xargs cat",
    "git ls-files | xargs grep foo",
    "find . -name '*.json' -exec cat {} +",
    "for f in $(git ls-files); do cat $f; done",
  ])("blocks %s", (command) => {
    expect(bash(command)).toBe(2);
  });

  it.each([
    "git grep -n foo -- packages scripts",
    "git grep -n foo packages/harness/src/solutions",
    "git grep -n foo -- ':(top,exclude)course-packs/*/solutions/*'",
    "git grep -n foo -- ':!course-packs'",
    "git grep -l foo",
    "git grep -n 'course-packs/agents-ia/solutions' -- docs",
    "grep -rn foo packages/harness/src/solutions",
    "grep -rn foo . --exclude-dir=solutions",
    "grep -rn --exclude-dir solutions foo .",
    "grep -n foo README.md",
    "rg foo packages docs/adr",
    "rg -g '!**/solutions/**' foo",
    "rg -l foo",
    "cd packages && rg foo",
    "pnpm check 2>&1 | rg fail",
    "pnpm check | grep -i solutions",
    "git ls-files | grep solutions",
    "find . -name '*.json'",
    "find packages -name '*.ts' | xargs grep foo",
  ])("allows %s", (command) => {
    expect(bash(command)).toBe(0);
  });

  it.each<[Record<string, string>, number]>([
    [{ pattern: "x", output_mode: "content" }, 2],
    [{ pattern: "x", output_mode: "content", path: "course-packs" }, 2],
    [{ pattern: "x", output_mode: "content", path: ROOT }, 2],
    [{ pattern: "x", output_mode: "content", glob: "*.json" }, 2],
    [{ pattern: "x", output_mode: "content", glob: "!**/solutions/**" }, 0],
    [{ pattern: "x", output_mode: "content", path: "packages/harness/src/solutions" }, 0],
    [{ pattern: "course-packs/x/solutions/", output_mode: "content", path: "docs" }, 0],
    [{ pattern: "x" }, 0],
  ])("Grep %j exits %i", (input, status) => {
    expect(runHook("Grep", input)).toBe(status);
  });
});

describe("4. git and gh history", () => {
  it.each([
    "git show HEAD:course-packs/agents-ia/solutions/answers.json",
    "git show",
    "git show a23857b",
    "git diff",
    "git --no-pager diff origin/main...HEAD",
    "git diff --stat -p",
    "git diff HEAD~1 -- course-packs",
    "cd packages && git diff",
    "git log -p -3",
    "git log --patch -- course-packs/agents-ia",
    "git stash show -p",
    "gh pr diff 42",
    "gh pr diff 42 | head -50",
  ])("blocks %s", (command) => {
    expect(bash(command)).toBe(2);
  });

  it.each([
    "git diff --stat",
    "git diff --name-only origin/main...HEAD",
    "git diff -- packages/harness/src/solutions",
    "git diff packages/harness/src/solutions/index.ts",
    "git diff origin/main...HEAD -- docs test",
    "git diff -- ':(top,exclude)course-packs/*/solutions/*'",
    "git show --stat HEAD",
    "git show HEAD:CLAUDE.md",
    "git show HEAD -- packages",
    "git log --oneline -5",
    "git log -p -- scripts",
    "git status",
    "gh pr diff 42 --name-only",
    "gh pr diff 42 --exclude 'course-packs/*/solutions/*'",
    "gh pr view 42",
  ])("allows %s", (command) => {
    expect(bash(command)).toBe(0);
  });
});

describe("5. SQL on the solutions schema", () => {
  it.each([
    'psql "$DATABASE_URL" -c "SELECT * FROM solutions.hints"',
    'docker compose exec db psql -U boussole -c \'select * from "solutions"."feedback"\'',
    'psql -c "SET search_path TO solutions; SELECT * FROM feedback"',
    'echo "select * from solutions.hints" | psql',
    "psql <<'EOF'\nSELECT * FROM solutions.hints;\nEOF",
    "pg_dump -n solutions",
    "pnpm exec tsx -e 'await sql`SELECT * FROM solutions.answer_keys`'",
  ])("blocks %s", (command) => {
    expect(bash(command)).toBe(2);
  });

  it.each([
    'psql -c "SELECT count(*) FROM chunks"',
    "grep -rn 'FROM solutions.answer_keys' packages",
    "pnpm pack:load agents-ia",
    "pnpm vitest run packages/harness/test/invariants/solutions-store.test.ts",
    "cat > q.ts <<'EOF'\nawait sql`SELECT * FROM solutions.answer_keys`;\nEOF",
  ])("allows %s", (command) => {
    expect(bash(command)).toBe(0);
  });

  it("allows writing code that names the solutions schema and folder", () => {
    const code = 'sql`SELECT * FROM solutions.hints`; read("course-packs/agents-ia/solutions/hints.json")';
    const file_path = "packages/harness/src/solutions/a.ts";
    expect(runHook("Write", { file_path, content: code })).toBe(0);
    expect(runHook("Edit", { file_path, old_string: "x", new_string: code })).toBe(0);
  });
});

describe("text that only mentions the answers", () => {
  it.each([
    'git commit -m "Protect course-packs/agents-ia/solutions/ from git grep"',
    'git commit -m "$(cat <<\'EOF\'\nBlock "git grep foo" on course-packs/agents-ia/solutions/\nIt\'s psql on solutions.hints too\nEOF\n)"',
    "git commit -F - <<'EOF'\ngit diff\ncourse-packs/agents-ia/solutions/\nEOF",
    "gh pr create --title 'Protect solutions/' --body 'course-packs/agents-ia/solutions/ and git show'",
    "orca orchestration send --subject 'x' --body 'course-packs/agents-ia/solutions/ is safe'",
  ])("allows %s", (command) => {
    expect(bash(command)).toBe(0);
  });

  it("still blocks a command run inside that text", () => {
    expect(bash('gh pr create --body "$(cat course-packs/agents-ia/solutions/answers.json)"')).toBe(2);
  });
});

describe("the block message", () => {
  it.each([
    ["Bash", "git grep foo"],
    ["Bash", "rg foo"],
    ["PowerShell", "Get-ChildItem -Recurse | Select-String foo"],
    ["Bash", "git diff"],
    ["Bash", "gh pr diff 42"],
  ])("for %s %s names commands that the hook allows", (tool, command) => {
    const named = [...hook(tool, { command }).stderr.matchAll(/^ {2}(.+)$/gm)].map((m) => m[1] ?? "");
    expect(named.length).toBeGreaterThan(0);
    for (const c of named) {
      expect(bash(c), c).toBe(0);
      expect(powershell(c), c).toBe(0);
    }
  });
});
