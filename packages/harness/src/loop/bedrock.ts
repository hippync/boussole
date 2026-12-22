// Bedrock in the Canada region (ADR 0014), used by hand only: tests and CI use the fake provider.
// Credentials come from the standard AWS chain (AWS_PROFILE, access keys). The model is chosen by the owner (#49).
import { amazonBedrockProvider } from "@earendil-works/pi-ai/providers/amazon-bedrock";
import { type ModelProvider, piProvider } from "./provider.ts";

export const BEDROCK_REGION = "ca-central-1";

/** Inference profile prefixes that route requests to other regions. `ca.` stays in Canada. */
const OUTSIDE_CANADA = ["us", "us-gov", "eu", "apac", "ap", "au", "jp", "in", "global"];

export function bedrockProvider(env: Record<string, string | undefined> = process.env): ModelProvider {
  const modelId = env.BEDROCK_MODEL_ID;
  if (!modelId) throw new Error("Missing BEDROCK_MODEL_ID: set the Bedrock model ID to use (no default).");
  const prefix = modelId.split(".")[0] ?? "";
  if (modelId.startsWith("arn:") || OUTSIDE_CANADA.includes(prefix))
    throw new Error(
      `BEDROCK_MODEL_ID ${modelId} routes outside Canada: use a base model ID or a ca. profile.`,
    );
  const provider = amazonBedrockProvider();
  const model = provider.getModels().find((m) => m.id === modelId);
  if (!model) throw new Error(`BEDROCK_MODEL_ID ${modelId} is not in the pi-ai Bedrock catalog.`);
  // pi-ai's streamSimple drops a `region` option but keeps `env`, which it reads before process.env.
  return piProvider(provider, model, { env: { AWS_REGION: BEDROCK_REGION } });
}
