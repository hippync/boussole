// Only the offline part: building the provider. The one-turn script calls Bedrock, by hand (#46).
import { describe, expect, it } from "vitest";
import { BEDROCK_REGION, bedrockProvider } from "../../src/loop/bedrock.ts";

describe("bedrockProvider", () => {
  it("needs BEDROCK_MODEL_ID and has no default model", () => {
    expect(() => bedrockProvider({})).toThrow(/BEDROCK_MODEL_ID/);
  });

  it("refuses a model ID the Bedrock catalog does not know", () => {
    expect(() => bedrockProvider({ BEDROCK_MODEL_ID: "not-a-model" })).toThrow(/not-a-model/);
  });

  it("runs in the Canada region (ADR 0014)", () => {
    expect(BEDROCK_REGION).toBe("ca-central-1");
  });
});
