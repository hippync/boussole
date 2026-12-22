import { describe, expect, it } from "vitest";
import { evalOptions } from "../src/options.ts";

describe("evalOptions", () => {
  it("uses the fake model unless the command names another, whatever the environment says", () => {
    const env = { AWS_PROFILE: "x", BEDROCK_MODEL_ID: "y", BEDROCK_JUDGE_MODEL_ID: "z" };
    expect(evalOptions([], env)).toEqual({ model: "fake" });
  });
  it("runs on Bedrock only when asked by hand, never in CI", () => {
    expect(evalOptions(["--model", "bedrock"], {})).toEqual({ model: "bedrock" });
    expect(() => evalOptions(["--model", "bedrock"], { CI: "true" })).toThrow(/CI/);
  });
  it("refuses another model name or an unknown option", () => {
    expect(() => evalOptions(["--model", "gpt"], {})).toThrow(/fake|bedrock/);
    expect(() => evalOptions(["--modle", "bedrock"], {})).toThrow();
  });
});
