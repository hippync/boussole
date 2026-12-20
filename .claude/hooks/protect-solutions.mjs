// PreToolUse hook: blocks Claude Code from reading or editing course answers.
// Claude Code may still write code that loads these files at run time.
// Exit code 2 blocks the tool call and shows stderr to Claude.
// Temporary opt-out while the project is being built: BOUSSOLE_ALLOW_SOLUTIONS=1, set only in the
// uncommitted .claude/settings.local.json, lets every call through (ADR 0024).
//
// It blocks: a path in course-packs/*/solutions/ (also relative, after a `cd`), a search that covers that
// folder, a git or gh diff that is not limited to other files, and SQL on the `solutions` schema.
// It reads the command text with simple rules, not a full shell parser. It stops accidents, not someone
// who wants to get around it. Limits, not blocked:
// - scripts and programs that read the files or the schema themselves (`node x.mjs`, `psql -f x.sql`);
// - paths or commands built at run time (variables, aliases, encoded text), symbolic links, a wildcard in
//   place of `course-packs`, and a copy or archive of the folder, read later from elsewhere;
// - other search tools (findstr, ag, python), a full `pg_dump`, `gh api`, and git blobs named by hash;
// - tools that are not in the matcher of .claude/settings.json (Monitor, MCP tools);
// - file names, and which files match a search (`-l`, `--name-only`): they are allowed on purpose.
// Blocked although harmless: an unscoped `git diff` or `git show` that touches no answer, and the full
// folder path in text given to a command other than git commit, gh or orca (`echo`, a script's heredoc).
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { posix } from "node:path";
import { fileURLToPath, URL } from "node:url";

if (process.env.BOUSSOLE_ALLOW_SOLUTIONS === "1") process.exit(0);

const HELP = {
  path:
    "Write loader code that reads it at run time, but do not open, print or edit its content. " +
    "Ask Hansy if you need a change there (see docs/adr/0010 and 0017).",
  search: `This search covers that folder. Name other folders, or exclude it (Bash and PowerShell):
  git grep -n "text" -- packages docs
  git grep -n "text" -- ':(top,exclude)course-packs/*/solutions/*'
  rg -g '!**/solutions/**' "text"
In PowerShell you can also use:
  Get-ChildItem packages -Recurse | Select-String "text"
With the Grep tool, set path, or set glob to "!**/solutions/**".`,
  diff: `This command can show changes in that folder. Use one of these (Bash and PowerShell):
  git diff --stat
  git diff -- packages docs
  git diff -- ':(top,exclude)course-packs/*/solutions/*'
  gh pr diff 1 --name-only
  gh pr diff 1 --exclude 'course-packs/*/solutions/*'
The same options work with git show and git log -p.`,
  sql: "The solutions schema holds the same content. Do not query it: write code or tests that do (see docs/adr/0010).",
};

// --- Paths ---

const slashes = (p) => p.replaceAll("\\", "/").replace(/^\/([a-z])(?=\/|$)/i, "$1:");
const ROOT = slashes(fileURLToPath(new URL("../..", import.meta.url))).replace(/\/$/, "");

function resolve(dir, path) {
  const p = slashes(path).replace(/^~(?=\/|$)/, slashes(homedir()));
  return posix.normalize(/^(\/|[a-z]:)/i.test(p) ? p : `${dir}/${p}`).replace(/(.)\/$/, "$1");
}

/** True if `name`, which may hold wildcards, matches "solutions". */
function matchesSolutions(name) {
  const source = name.replace(/[.+^$()|\\]/g, "\\$&").replace(/[*?]|\[.*?\]|\{.*?\}/g, ".*");
  return new RegExp(`^${source.replace(/[[\]{}]/g, "\\$&")}$`, "i").test("solutions");
}

/** True if a resolved path is in course-packs/<pack>/solutions, or is a wildcard that reaches its files. */
function isProtected(path) {
  const parts = path.split("/");
  return parts.some((part, i) => {
    if (part.toLowerCase() !== "course-packs") return false;
    const [pack, folder, file] = parts.slice(i + 1);
    if (folder?.toLowerCase() === "solutions" || pack === "**" || folder === "**") return true;
    return file !== undefined && matchesSolutions(folder);
  });
}

/** True if a recursive search from this resolved path reaches the answers. */
function covers(path) {
  const base = path.replace(/(^|\/)[^/]*[*?[{].*$/, "") || "/";
  return (
    isProtected(path) ||
    /(^|\/)course-packs(\/[^/]+)?$/i.test(base) ||
    existsSync(`${base}/course-packs`) ||
    `${ROOT}/`.toLowerCase().startsWith(`${base}/`.replace("//", "/").toLowerCase())
  );
}

/** Pathspecs that really exclude the answers: without `top`, they only work from the repository root. */
function isGitExclusion(spec, dir) {
  const m = /^:(?:[!^](\/?)|\((top,)?exclude(,top)?\))(.*)$/.exec(spec);
  if (!m || !/^course-packs(\/?|\/\*\/solutions\/\*\*?)$/.test(m[4])) return false;
  return Boolean(m[1] || m[2] || m[3]) || existsSync(`${dir}/course-packs`);
}

const isGlobExclusion = (glob) => /^!(\*\*\/)?solutions(\/(\*\*)?)?$/.test(glob ?? "");

// --- Commands ---

/** Splits a command into simple commands: `{ op, words, targets }`, where op is the operator before it. */
function split(command, isPowerShell) {
  const double = isPowerShell ? '"(?:`[^]|[^"`])*"' : '"(?:\\\\[^]|[^"\\\\])*"';
  const token = new RegExp(
    `(@'\\r?\\n[^]*?\\n'@|@"\\r?\\n[^]*?\\n"@)|(\\d?>>?&?|<<?-?|&&|\\|\\||[\\n;&|()])|((?:'[^']*'|${double}|[^\\s'"|&;()<>])+)`,
    "g",
  );
  const parts = [{ op: "", words: [], targets: [] }];
  let redirect = false;
  for (const [, hereString, op, raw] of command.matchAll(token)) {
    const word = hereString ?? raw?.replace(new RegExp(`'([^']*)'|${double}`, "g"), (q) => q.slice(1, -1));
    const part = parts.at(-1);
    if (op && /[<>]/.test(op)) redirect = true;
    else if (op || word === "{" || word === "}") parts.push({ op: op ?? word, words: [], targets: [] });
    else {
      (redirect ? part.targets : part.words).push(word);
      redirect = false;
    }
  }
  return parts;
}

const LONG_WITH_VALUE =
  /^--(after-context|before-context|context|max-count|regexp|file|i?glob|type|type-not|include|exclude|exclude-dir|max-depth|threads|replace|encoding|repo|color)$/;

/** Separates options from the other arguments. `withValue` lists the short options that take a value. */
function parse(words, withValue) {
  const out = { options: [], args: [], afterDashes: null };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (out.afterDashes) out.afterDashes.push(w);
    else if (w === "--") out.afterDashes = [];
    else if (w.startsWith("--")) {
      const [, name, value] = /^(--[^=]*)=?([^]*)$/.exec(w);
      out.options.push([name, LONG_WITH_VALUE.test(w) ? words[++i] : value]);
    } else if (/^-./.test(w)) {
      for (let j = 1; j < w.length; j++) {
        const takesValue = withValue.includes(w[j]);
        out.options.push([`-${w[j]}`, takesValue ? w.slice(j + 1) || words[++i] : ""]);
        if (takesValue) break;
      }
    } else out.args.push(w);
  }
  return out;
}

const has = (options, pattern) => options.some(([name]) => pattern.test(name));

/** git arguments that are paths: all those after `--`, otherwise those that start with a real file name. */
function gitPaths({ args, afterDashes }, dir) {
  return (
    afterDashes ??
    args.filter(
      (a) => a.startsWith(":") || /^[^:]{2,}:./.test(a) || existsSync(resolve(dir, a.split(/[\\/]/)[0])),
    )
  );
}

/** True if these git pathspecs leave the answers visible. */
function gitCovers(paths, dir) {
  if (paths.some((p) => isGitExclusion(p, dir))) return false;
  const included = paths.filter((p) => !/^:([!^]|\(.*exclude)/.test(p));
  // `HEAD:path` shows one file; isProtected has already checked it.
  return (
    included.length === 0 ||
    included.some((p) => p[0] === ":" || (!/^[^:]{2,}:/.test(p) && covers(resolve(dir, p))))
  );
}

const LIST_ONLY =
  /^(-[lLcq]|--(files|files-with-matches|files-without-match|name-only|count|count-matches|quiet))$/;
const SUMMARY = /^(-s|--(stat|shortstat|numstat|dirstat|summary|name-only|name-status|no-patch|quiet))$/;
const PATCH = /^(-[pucU]|--(patch.*|unified|cc|word-diff|binary))$/;

function checkGit(words, dir, feedsReader) {
  let i = 1;
  for (; words[i]?.startsWith("-"); i++) {
    if (words[i] === "-C") dir = resolve(dir, words[++i] ?? ".");
    else if (words[i] === "-c") i++;
  }
  const [command, ...rest] = words.slice(i);
  if (command === "grep" || command === "ls-files") {
    const parsed = parse(rest, command === "grep" ? "ABCefm" : "x");
    if (command === "grep" && !has(parsed.options, /^(-[ef]|--and)$/)) parsed.args.shift();
    if (!feedsReader && (command === "ls-files" || has(parsed.options, LIST_ONLY))) return null;
    const paths = gitPaths(parsed, dir);
    return (paths.length ? gitCovers(paths, dir) : covers(dir)) ? "search" : null;
  }
  const parsed = parse(rest, "SGnOl");
  const patch = has(parsed.options, PATCH);
  if (/^(show|diff|range-diff|format-patch)$/.test(command)) {
    if (!patch && !feedsReader && has(parsed.options, SUMMARY)) return null;
  } else if (!patch || !/^(log|stash|whatchanged|reflog|diff-(tree|index|files))$/.test(command)) return null;
  return gitCovers(gitPaths(parsed, dir), dir) ? "diff" : null;
}

/** grep -r and rg. */
function checkSearch(program, words, dir, isPiped, feedsReader) {
  const isRg = program === "rg";
  const { options, args, afterDashes } = parse(words.slice(1), isRg ? "ABCEMTdefgjmrt" : "ABCDdefm");
  if (!isRg && !has(options, /^(-[rR]|--(dereference-)?recursive)$/)) return null;
  if (!feedsReader && has(options, LIST_ONLY)) return null;
  const paths = [...args, ...(afterDashes ?? [])];
  if (!has(options, /^(-[ef]|--(regexp|file|files))$/)) paths.shift();
  if (isRg && isPiped && paths.length === 0) return null; // reads the previous command's output
  const globs = options.filter(([name]) => /^(-g|--i?glob)$/.test(name));
  // In rg the last glob wins.
  if (isRg && isGlobExclusion(globs.at(-1)?.[1])) return null;
  if (!isRg && options.some(([name, v]) => name === "--exclude-dir" && /^(solutions|course-packs)$/.test(v)))
    return null;
  return (paths.length ? paths : ["."]).some((p) => covers(resolve(dir, p))) ? "search" : null;
}

/** Paths listed by find or by Get-ChildItem -Recurse, or null if this command does not list files deeply. */
function listedPaths(program, words) {
  if (program === "find") {
    const end = words.findIndex((w, i) => i > 0 && /^[-!(]/.test(w));
    return words.slice(1, end === -1 ? undefined : end);
  }
  if (!/^(get-childitem|gci|dir|ls)$/.test(program) || !words.some((w) => /^-(r|rec\w*|depth)$/i.test(w)))
    return null;
  const paths = [];
  for (let i = 1; i < words.length; i++) {
    if (/^-(filter|include|exclude|depth|attributes|erroraction|ea)$/i.test(words[i])) i++;
    else if (!words[i].startsWith("-")) paths.push(...words[i].split(",").filter(Boolean));
  }
  return paths;
}

const SHELLS = /^(bash|sh|zsh|pwsh|powershell|cmd)$/;
const SQL_CLIENT = /(^|[\\/])(psql|pgcli|pg_dump|pg_dumpall)(\.exe)?$/i;
const SQL = /\b(from|join|into|update|table|copy)\s+\\?"?solutions\\?"?\s*\.|search_path\b.*\bsolutions\b/i;
// Words before the program itself: `FOO=1`, `$x =`, `timeout 60`, `xargs -n1`, `do`, ...
const PREFIX =
  /^(\$?\w+=.*|\$\w+|=|\d+[smh]?|-.*|sudo|time|timeout|env|command|exec|nohup|xargs|then|do|else|if|while|!)$/;
const TEXT_COMMAND = /^(git (commit|tag|notes|merge)|gh (pr|issue|release)|orca orchestration)\b/;
const TEXT_OPTION = /^(-m|--message|-b|--body|-t|--title|--subject|--notes?|--question|--spec)(=|$)/;

/** Returns why a command is blocked (a key of HELP), or null. */
function checkCommand(command, startDir, isPowerShell) {
  const text = command
    .replace(isPowerShell ? /`\r?\n/g : /\\\r?\n/g, " ")
    // Text written to a file or to a message is not a command.
    .replace(
      /\b(cat|tee|git commit|gh (?:pr|issue))\b([^\n|]*)<<-?\s*(['"]?)(\w+)\3([^\n|]*)\n[^]*?\n\s*\4(?=\s|$)/g,
      "$1$2$5",
    );
  let dir = startDir;
  const parts = split(text, isPowerShell).map((part) => {
    const start = part.words.findIndex((w) => !PREFIX.test(w));
    const words = start === -1 ? [] : part.words.slice(start);
    const program = (words[0] ?? "")
      .replace(/^.*[\\/]/, "")
      .replace(/\.exe$/i, "")
      .toLowerCase();
    return { ...part, words, program, isXargs: part.words.slice(0, start).includes("xargs") };
  });

  // A list of files is harmless unless another command then reads those files.
  const feedsReader = parts.some(
    ({ words, program, isXargs }) =>
      isXargs ||
      words.some((w) => /^-(exec|execdir|ok)$/.test(w)) ||
      (/^(cat|head|tail|sed|awk|jq|less|more|grep|rg|get-content|gc|select-string|sls)$/.test(program) &&
        words.some((w) => w.startsWith("$"))),
  );
  const hasPowerShellReader = parts.some(({ program }) =>
    /^(get-content|gc|cat|type|select-string|sls)$/.test(program),
  );

  const code = []; // what could be run as SQL
  let runsCode = text.includes("<<");
  let hasSqlClient = false;

  for (const { op, words, targets, program } of parts) {
    const isText = TEXT_COMMAND.test(words.slice(0, 2).join(" "));
    const isSearch = /^(e|f)?grep$|^rg$/.test(program);
    const isGitGrep = program === "git" && words.includes("grep");
    const pattern =
      isSearch || isGitGrep
        ? words.slice(isGitGrep ? words.indexOf("grep") + 1 : 1).find((w) => w[0] !== "-")
        : null;

    for (const [i, word] of [...words, ...targets].entries()) {
      const inner = /\$\(([^]*)\)/.exec(word);
      const script =
        SHELLS.test(program) && /^(-\w*c|-command|\/c)$/i.test(words[i - 1] ?? "") ? word : inner?.[1];
      const reason = script && checkCommand(script, dir, isPowerShell);
      if (reason) return reason;
      if (isText && (TEXT_OPTION.test(words[i - 1] ?? "") || TEXT_OPTION.test(word))) continue;
      if (word === pattern || /^(-g)?!|^:([!^]|\(.*exclude)|^--(exclude|i?glob=!)/.test(word)) continue;
      if (words[i - 1] === "--exclude") continue;
      // The word itself, then each path inside it: `--file=path`, `HEAD:path`, or a quoted path in code.
      const pieces = [word, ...word.split(/[\s'"`=,()]+|(?<=[\w~^]{2}):|^-\w+:/)].filter(Boolean);
      if ((i > 0 || /[\\/]/.test(word)) && pieces.some((p) => isProtected(resolve(dir, p)))) return "path";
    }

    if (/^(cd|chdir|pushd|set-location|sl|push-location)$/.test(program)) {
      const target = words.slice(1).find((w) => w[0] !== "-");
      if (target && !target.includes("$")) dir = resolve(dir, target);
      continue;
    }

    let reason = null;
    if (program === "git") reason = checkGit(words, dir, feedsReader);
    else if (isSearch) reason = checkSearch(program, words, dir, op === "|", feedsReader);
    else if (program === "gh" && words[1] === "pr" && words[2] === "diff") {
      const { options } = parse(words.slice(3), "eR");
      const excluded = options.some(
        ([name, v]) => /^(-e|--exclude)$/.test(name) && /^course-packs\/\*\/solutions\/\*$/.test(v),
      );
      if (!excluded && !has(options, /^--name-only$/)) reason = "diff";
    } else {
      const paths = listedPaths(program, words);
      if (paths && (feedsReader || (isPowerShell && hasPowerShellReader)))
        reason = (paths.length ? paths : ["."]).some((p) => covers(resolve(dir, p))) ? "search" : null;
      if (program !== "orca" && program !== "gh") {
        code.push(...words);
        hasSqlClient ||= words.some((w) => SQL_CLIENT.test(w));
        runsCode ||= words.some((w) => /^(-e|-c|-p|--eval|--print|-)$/.test(w));
      }
    }
    if (reason) return reason;
  }

  const sql = code.join(" ");
  if (hasSqlClient ? /\bsolutions\b/i.test(sql) : runsCode && SQL.test(sql)) return "sql";
  return null;
}

// --- The tool call ---

function check({ tool_name, tool_input: t = {}, cwd }) {
  const dir = resolve("", cwd ?? process.cwd());
  if (typeof t.command === "string") return checkCommand(t.command, dir, tool_name === "PowerShell");
  const path = resolve(dir, t.file_path ?? t.notebook_path ?? t.path ?? ".");
  if (isProtected(path)) return "path";
  if (tool_name === "Glob" && /course-packs\/[^/]+\/solutions(\/|$)/i.test(resolve(path, t.pattern ?? ".")))
    return "path";
  if (tool_name === "Grep" && t.output_mode === "content" && !isGlobExclusion(t.glob) && covers(path))
    return "search";
  return null;
}

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}

const reason = check(input);
if (reason) {
  process.stderr.write(
    `Blocked: course-packs/*/solutions/ holds hidden answers, hints and feedback. ${HELP[reason]}`,
  );
  process.exit(2);
}
process.exit(0);
