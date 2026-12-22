// The network barrier: every socket to a host other than this machine throws before it opens. It sits on
// net.Socket.prototype.connect, a Node built-in shared by every copy of the AWS SDK, which TLS and HTTP/2 use too.
// On for every test (test/setup.ts) and for the eval run with the fake model, so neither can reach AWS even when
// the machine has AWS credentials.
// Not covered: child processes (they load their own Node), UDP sockets, and DNS lookups, which still leave the machine.
import net from "node:net";

const LOCAL = new Set(["127.0.0.1", "localhost", "::1"]);
type Connect = (this: net.Socket, ...args: unknown[]) => net.Socket;

/** The host of a connect call, in any of Node's forms; undefined for a local IPC path. */
function hostOf(args: unknown[]): string | undefined {
  const first: unknown = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
  if (typeof first === "object" && first !== null) {
    const o = first as { host?: string; path?: string };
    return o.path ? undefined : (o.host ?? "localhost");
  }
  if (typeof first === "number" || (typeof first === "string" && /^\d+$/.test(first)))
    return typeof args[1] === "string" ? args[1] : "localhost";
  return undefined;
}

/** `blocked` lists the hosts refused so far; `restore` puts the previous `connect` back. */
export function blockNetwork(): { blocked: string[]; restore: () => void } {
  const proto = net.Socket.prototype as unknown as { connect: Connect };
  const previous = proto.connect;
  const blocked: string[] = [];
  proto.connect = function (...args) {
    const host = hostOf(args);
    if (host !== undefined && !LOCAL.has(host)) {
      blocked.push(host);
      throw new Error(`Network blocked: ${host}`);
    }
    return previous.apply(this, args);
  };
  return { blocked, restore: () => void (proto.connect = previous) };
}
