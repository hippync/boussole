import type { Sql } from "@boussole/db";
import { describe, expect, it, vi } from "vitest";
import { createDatabase, e2eDbName, refuseRemote, refuseWrongName, withDatabase } from "../src/database.ts";

describe("the database of the browser test", () => {
  it("has a name of its own for each worktree", () => {
    expect(e2eDbName("/repos/boussole")).toMatch(/^boussole_e2e_[0-9a-f]{8}$/);
    expect(e2eDbName("/repos/boussole")).toBe(e2eDbName("/repos/boussole"));
    expect(e2eDbName("/repos/boussole")).not.toBe(e2eDbName("/repos/boussole-2"));
  });

  it.each(["boussole", "boussole_wt_p5_1a2b", "postgres", "boussole_e2e_", 'boussole_e2e_1234abcd"; DROP'])(
    "never creates nor drops %s",
    (name) => expect(() => refuseWrongName(name)).toThrow(/Refusing/),
  );

  it("changes the database of an address and nothing else", () => {
    expect(
      withDatabase("postgres://me:p%40ss@localhost:5433/boussole?sslmode=disable", "boussole_e2e_1"),
    ).toBe("postgres://me:p%40ss@localhost:5433/boussole_e2e_1?sslmode=disable");
  });

  it("works with a password the client reads and `new URL` does not", () => {
    expect(withDatabase("postgres://me:se#cret@localhost:5433/boussole", "boussole_e2e_1")).toBe(
      "postgres://me:se#cret@localhost:5433/boussole_e2e_1",
    );
  });

  // The client would use this database, whatever the path says.
  it.each(["?dbname=boussole", "/x?sslmode=disable&dbname=boussole", "/x?dbname=boussole_e2e_2"])(
    "refuses an address that names its database in %s, without quoting it",
    (end) => {
      const change = () => withDatabase(`postgres://me:se#cret@localhost:5433${end}`, "boussole_e2e_1");
      expect(change).toThrow(/dbname/);
      expect(change).not.toThrow(/cret/);
    },
  );

  it.each(["DROP", "CREATE"])("gives its connection back and says why when %s fails", async (failing) => {
    const release = vi.fn();
    const connection = Object.assign(async () => [{ free: true }], {
      release,
      unsafe: async (query: string) => {
        if (query.startsWith(failing)) throw new Error("being accessed by other users");
      },
    });
    const admin = { reserve: async () => connection } as unknown as Sql;
    await expect(createDatabase(admin, "boussole_e2e_1234abcd")).rejects.toThrow(/other users/);
    expect(release).toHaveBeenCalledOnce();
  });

  it("gives its connection back when the last DROP fails", async () => {
    const release = vi.fn();
    const connection = Object.assign(async () => [{ free: true }], {
      release,
      unsafe: async (query: string) => {
        if (query.includes("FORCE")) throw new Error("server closed");
      },
    });
    const admin = { reserve: async () => connection } as unknown as Sql;
    const { drop } = await createDatabase(admin, "boussole_e2e_1234abcd");
    await expect(drop()).rejects.toThrow(/server closed/);
    expect(release).toHaveBeenCalledOnce();
  });

  it.each([
    "postgres://me:secret@db.exemple.invalid/x",
    "postgres://me:secret@localhost/x?host=db.exemple.invalid",
  ])("refuses a server that is not this machine, without quoting its address", (url) => {
    expect(() => refuseRemote(url)).toThrow(/on this machine/);
    expect(() => refuseRemote(url)).not.toThrow(/secret/);
  });

  it("accepts this machine", () => {
    for (const host of ["localhost", "127.0.0.1"])
      expect(() => refuseRemote(`postgres://me:secret@${host}:5433/x`)).not.toThrow();
  });
});
