import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { generateDbName, isValidWorktreeDbName, isWorktreeGitPath, rewriteUrls } from "../worktree-db.ts";

// --- generateDbName ---

describe("generateDbName", () => {
  it("starts with boussole_wt_", () => {
    expect(generateDbName("/path/to/feat-42-add-login")).toMatch(/^boussole_wt_/);
  });

  it("is at most 63 characters", () => {
    const longPath = "/very/long/path/".repeat(10) + "x".repeat(100);
    expect(generateDbName(longPath).length).toBeLessThanOrEqual(63);
  });

  it("contains only lowercase letters, digits, and underscores", () => {
    expect(generateDbName("/path/to/feat-42-add/login")).toMatch(/^[a-z0-9_]+$/);
    expect(generateDbName("/path/to/My-Branch.Name")).toMatch(/^[a-z0-9_]+$/);
  });

  it("produces different names for different paths", () => {
    const a = generateDbName("/workspaces/boussole/feat-42");
    const b = generateDbName("/workspaces/boussole/feat-43");
    expect(a).not.toBe(b);
  });

  it("produces the same name for the same path (stable)", () => {
    const path = "/workspaces/boussole/feat-42-some-slug";
    expect(generateDbName(path)).toBe(generateDbName(path));
  });
});

// --- rewriteUrls ---

const EXAMPLE_ENV = `# Owner role: runs migrations and loads course packs. Never used by routes.
DATABASE_URL=postgres://boussole:boussole@localhost:5433/boussole
# Student-facing API role: public schema only.
APP_DB_PASSWORD=app-dev
APP_DATABASE_URL=postgres://boussole_app:app-dev@localhost:5433/boussole
# Harness role: public schema plus read access to the solutions schema.
HARNESS_DB_PASSWORD=harness-dev
HARNESS_DATABASE_URL=postgres://boussole_harness:harness-dev@localhost:5433/boussole
`;

describe("rewriteUrls", () => {
  const dbName = "boussole_wt_feat_42_ab12";

  it("rewrites DATABASE_URL to the new database name", () => {
    const result = rewriteUrls(EXAMPLE_ENV, dbName);
    expect(result).toContain(`DATABASE_URL=postgres://boussole:boussole@localhost:5433/${dbName}`);
  });

  it("rewrites APP_DATABASE_URL to the new database name", () => {
    const result = rewriteUrls(EXAMPLE_ENV, dbName);
    expect(result).toContain(`APP_DATABASE_URL=postgres://boussole_app:app-dev@localhost:5433/${dbName}`);
  });

  it("rewrites HARNESS_DATABASE_URL to the new database name", () => {
    const result = rewriteUrls(EXAMPLE_ENV, dbName);
    expect(result).toContain(
      `HARNESS_DATABASE_URL=postgres://boussole_harness:harness-dev@localhost:5433/${dbName}`,
    );
  });

  it("leaves roles and passwords unchanged", () => {
    const result = rewriteUrls(EXAMPLE_ENV, dbName);
    expect(result).toContain("boussole:boussole@");
    expect(result).toContain("boussole_app:app-dev@");
    expect(result).toContain("boussole_harness:harness-dev@");
  });

  it("is idempotent: rewriting twice gives the same result", () => {
    const once = rewriteUrls(EXAMPLE_ENV, dbName);
    const twice = rewriteUrls(once, dbName);
    expect(twice).toBe(once);
  });
});

// --- isWorktreeGitPath ---

const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function tmpDir(): string {
  const d = mkdtempSync(join(tmpdir(), "wt-test-"));
  tmpDirs.push(d);
  return d;
}

describe("isWorktreeGitPath", () => {
  it("returns false when .git does not exist", () => {
    expect(isWorktreeGitPath(tmpDir())).toBe(false);
  });

  it("returns false when .git is a directory (primary checkout)", () => {
    const dir = tmpDir();
    mkdirSync(join(dir, ".git"));
    expect(isWorktreeGitPath(dir)).toBe(false);
  });

  it("returns true when .git is a file (worktree)", () => {
    const dir = tmpDir();
    writeFileSync(join(dir, ".git"), "gitdir: /some/path/.git/worktrees/feat-42");
    expect(isWorktreeGitPath(dir)).toBe(true);
  });
});

// --- isValidWorktreeDbName ---

describe("isValidWorktreeDbName", () => {
  it("returns true for names with boussole_wt_ prefix and safe chars", () => {
    expect(isValidWorktreeDbName("boussole_wt_feat_42_ab12")).toBe(true);
    expect(isValidWorktreeDbName("boussole_wt_x_0000")).toBe(true);
  });

  it("returns false for the main database", () => {
    expect(isValidWorktreeDbName("boussole")).toBe(false);
  });

  it("returns false for names with wrong or no prefix", () => {
    expect(isValidWorktreeDbName("boussole_other")).toBe(false);
    expect(isValidWorktreeDbName("wt_feat_42")).toBe(false);
    expect(isValidWorktreeDbName("")).toBe(false);
  });

  it("returns false for names with unsafe characters", () => {
    expect(isValidWorktreeDbName("boussole_wt_feat-42")).toBe(false);
    expect(isValidWorktreeDbName("boussole_wt_feat 42")).toBe(false);
    expect(isValidWorktreeDbName("boussole_wt_'drop")).toBe(false);
  });
});
