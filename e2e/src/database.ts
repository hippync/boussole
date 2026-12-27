// The database of the browser test: its own, on the server of .env, made at the start and dropped at the end.
import { createHash } from "node:crypto";
import { connect, type Sql } from "@boussole/db";

const PREFIX = "boussole_e2e_";
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];

/** One per worktree, so a run replaces what a killed one left behind. */
export function e2eDbName(worktree: string): string {
  return PREFIX + createHash("sha1").update(worktree).digest("hex").slice(0, 8);
}

export function refuseWrongName(name: string): void {
  if (!/^boussole_e2e_[0-9a-f]{8}$/.test(name))
    throw new Error(`Refusing to create or drop a database that is not named ${PREFIX}<hash>.`);
}

/** Never quotes the address: it holds a password. */
export function refuseRemote(url: string): void {
  // The hosts the client would really use, `?host=` included. Opens no connection.
  const hosts: string[] = connect(url).options.host;
  if (!hosts.every((host) => LOCAL_HOSTS.includes(host)))
    throw new Error("The browser test needs a database on this machine: check .env.");
}

/**
 * The same address with another database. Cut by hand, as the client does: `new URL` refuses a password with a "#", and
 * its error quotes the whole address.
 */
export function withDatabase(url: string, name: string): string {
  const address = url.replace(/^([^:]*:\/\/[^/?]*)(?:\/[^?]*)?/, `$1/${name}`);
  // What the client would really use: a `?dbname=` wins over the path. Opens no connection.
  if (connect(address).options.database !== name)
    throw new Error("A database address of .env names its database in an option: remove dbname from it.");
  return address;
}

/** Makes `name` afresh. `drop` removes it. `admin` writes nothing to its own database; it only holds the lock. */
export async function createDatabase(admin: Sql, name: string): Promise<{ drop: () => Promise<void> }> {
  refuseWrongName(name);
  // Held by this connection until it closes: two runs in one worktree would drop each other's database.
  const connection = await admin.reserve();
  const [lock] = await connection<
    { free: boolean }[]
  >`SELECT pg_try_advisory_lock(hashtext(${name})) AS free`;
  if (!lock?.free) {
    connection.release();
    throw new Error("Another pnpm e2e is running in this worktree: wait for it to end.");
  }
  // CREATE and DROP DATABASE take no bind parameter; the name was checked above.
  try {
    await connection.unsafe(`DROP DATABASE IF EXISTS "${name}"`);
    await connection.unsafe(`CREATE DATABASE "${name}"`);
  } catch (e) {
    // A connection that is kept would hold up the clean-up for ever, and the error with it.
    connection.release();
    throw e;
  }
  return {
    drop: async () => {
      try {
        await connection.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      } finally {
        connection.release();
      }
    },
  };
}
