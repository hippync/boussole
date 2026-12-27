import { describe, expect, it } from "vitest";
import { e2eDbName, refuseRemote, refuseWrongName, withDatabase } from "../src/database.ts";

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
