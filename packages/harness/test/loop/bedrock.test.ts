// Offline only (pnpm check never calls AWS). Two barriers:
// - every socket to a host other than 127.0.0.1 or localhost throws before it opens: the guard sits on
//   net.Socket.prototype.connect, a Node built-in shared by every copy of the AWS SDK, which TLS and HTTP/2 use too;
// - the region test sends the client through a local proxy that records the host it asks for and refuses it.
// The credentials are fake. The one-turn script calls Bedrock, by hand (#46).
import { createServer, type Server } from "node:http";
import net, { type AddressInfo } from "node:net";
import { amazonBedrockProvider } from "@earendil-works/pi-ai/providers/amazon-bedrock";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BEDROCK_REGION, bedrockProvider, judgeBedrockProvider } from "../../src/loop/bedrock.ts";
import { type ModelProvider, piProvider } from "../../src/loop/provider.ts";

const LOCAL = new Set(["127.0.0.1", "localhost", "::1"]);
const blocked: string[] = [];
type Connect = (this: net.Socket, ...args: unknown[]) => net.Socket;
const socketProto = net.Socket.prototype as unknown as { connect: Connect };
const realConnect = socketProto.connect;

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

beforeAll(() => {
  socketProto.connect = function (...args) {
    const host = hostOf(args);
    if (host !== undefined && !LOCAL.has(host)) {
      blocked.push(host);
      throw new Error(`Network blocked in this test: ${host}`);
    }
    return realConnect.apply(this, args);
  };
});
afterAll(() => {
  socketProto.connect = realConnect;
});

const ENV = [
  "AWS_REGION",
  "AWS_DEFAULT_REGION",
  "AWS_PROFILE",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AWS_BEARER_TOKEN_BEDROCK",
  "AWS_ENDPOINT_URL",
  "AWS_ENDPOINT_URL_BEDROCK_RUNTIME",
  "AWS_BEDROCK_SKIP_AUTH",
  "AWS_BEDROCK_FORCE_HTTP1",
  "HTTPS_PROXY",
  "https_proxy",
  "HTTP_PROXY",
  "http_proxy",
  "NO_PROXY",
  "no_proxy",
];
let saved: Record<string, string | undefined>;
let proxy: Server;
let localProxy: string;
const asked: string[] = [];
beforeEach(async () => {
  saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  for (const k of ENV) Reflect.deleteProperty(process.env, k);
  Object.assign(process.env, { AWS_ACCESS_KEY_ID: "AKIAOFFLINETEST", AWS_SECRET_ACCESS_KEY: "offline-test" });
  asked.length = 0;
  blocked.length = 0;
  proxy = createServer((_, res) => res.writeHead(403).end());
  proxy.on("connect", (req, socket) => {
    asked.push(req.url ?? "");
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  localProxy = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  process.env.HTTPS_PROXY = localProxy;
});
afterEach(async () => {
  await new Promise((resolve) => proxy.close(resolve));
  for (const k of ENV) {
    if (saved[k] === undefined) Reflect.deleteProperty(process.env, k);
    else process.env[k] = saved[k];
  }
});

const ask = async (provider: ModelProvider) => {
  const context = { messages: [{ role: "user" as const, content: "x", timestamp: 0 }] };
  return (await provider.stream(provider.model, context as never, {})).result();
};

describe("the network barrier of this file", () => {
  it(
    "blocks a direct HTTP/2 connection by the SDK copy pi-ai loads, before it opens",
    { timeout: 30_000 },
    async () => {
      Reflect.deleteProperty(process.env, "HTTPS_PROXY");
      const provider = amazonBedrockProvider();
      const model = provider.getModels().find((m) => m.id === "ca.anthropic.claude-haiku-5-5");
      if (!model) throw new Error("Catalog model missing");
      // A non-AWS endpoint, under the reserved .invalid domain.
      const offline = piProvider(provider, { ...model, baseUrl: "https://bedrock-runtime.invalid" });
      expect((await ask(offline)).stopReason).toBe("error");
      expect(blocked.length).toBeGreaterThan(0);
      expect(new Set(blocked)).toEqual(new Set(["bedrock-runtime.invalid"]));
    },
  );

  it("blocks a proxy that is not local", { timeout: 30_000 }, async () => {
    process.env.HTTPS_PROXY = "http://proxy.invalid:3128";
    expect(
      (await ask(bedrockProvider({ BEDROCK_MODEL_ID: "ca.anthropic.claude-haiku-5-5" }))).stopReason,
    ).toBe("error");
    expect(new Set(blocked)).toEqual(new Set(["proxy.invalid"]));
  });
});

describe("bedrockProvider", () => {
  it("needs BEDROCK_MODEL_ID and has no default model", () => {
    expect(() => bedrockProvider({})).toThrow(/BEDROCK_MODEL_ID/);
  });

  it("refuses a model ID the Bedrock catalog does not know", () => {
    expect(() => bedrockProvider({ BEDROCK_MODEL_ID: "anthropic.not-a-model" })).toThrow(/not-a-model/);
  });

  it.each([
    "us.anthropic.claude-sonnet-5-5",
    "eu.anthropic.claude-sonnet-5-5",
    "global.anthropic.claude-sonnet-5-5",
    "apac.amazon.nova-lite-v1:0",
    "jp.anthropic.claude-sonnet-4-5-20250929-v1:0",
    "arn:aws:bedrock:us-east-1:123456789012:inference-profile/x",
    // A made-up prefix, as a future region profile would be.
    "zz.anthropic.claude-sonnet-5-5",
    "not-a-model",
  ])("refuses %s: only ca. profiles and base vendor IDs stay in Canada (ADR 0014)", (id) => {
    expect(() => bedrockProvider({ BEDROCK_MODEL_ID: id })).toThrow(/Canada/);
  });

  it.each(["ca.anthropic.claude-haiku-5-5", "ca.amazon.nova-lite-v1:0"])(
    "accepts %s, a Canada profile",
    (id) => {
      expect(bedrockProvider({ BEDROCK_MODEL_ID: id }).modelId).toBe(id);
    },
  );

  it("accepts a base vendor ID", () => {
    const base = amazonBedrockProvider()
      .getModels()
      .find((m) => m.id.startsWith("anthropic."));
    if (!base) throw new Error("No base anthropic model in the catalog");
    expect(bedrockProvider({ BEDROCK_MODEL_ID: base.id }).modelId).toBe(base.id);
  });

  it(
    "sends every request to ca-central-1, whatever AWS_REGION, AWS_DEFAULT_REGION or AWS_PROFILE say",
    { timeout: 30_000 },
    async () => {
      Object.assign(process.env, {
        AWS_REGION: "us-east-1",
        AWS_DEFAULT_REGION: "eu-west-1",
        AWS_PROFILE: "boussole-test-elsewhere",
      });
      const result = await ask(bedrockProvider({ BEDROCK_MODEL_ID: "ca.anthropic.claude-haiku-5-5" }));
      expect(result.stopReason).toBe("error");
      expect(blocked).toEqual([]);
      expect(asked.length).toBeGreaterThan(0);
      expect(new Set(asked)).toEqual(new Set([`bedrock-runtime.${BEDROCK_REGION}.amazonaws.com:443`]));
    },
  );
});

describe("judgeBedrockProvider", () => {
  it("needs BEDROCK_JUDGE_MODEL_ID and has no default model, not even the loop's", () => {
    expect(() => judgeBedrockProvider({})).toThrow(/BEDROCK_JUDGE_MODEL_ID/);
    expect(() => judgeBedrockProvider({ BEDROCK_MODEL_ID: "ca.anthropic.claude-haiku-5-5" })).toThrow(
      /BEDROCK_JUDGE_MODEL_ID/,
    );
  });

  it.each([
    "us.anthropic.claude-sonnet-5-5",
    "global.anthropic.claude-sonnet-5-5",
    "zz.anthropic.claude-sonnet-5-5",
  ])("refuses %s: the same Canada rule as the loop (ADR 0014)", (id) => {
    expect(() => judgeBedrockProvider({ BEDROCK_JUDGE_MODEL_ID: id })).toThrow(/Canada/);
  });

  it("accepts a Canada profile", () => {
    const id = "ca.anthropic.claude-haiku-5-5";
    expect(judgeBedrockProvider({ BEDROCK_JUDGE_MODEL_ID: id }).modelId).toBe(id);
  });
});
