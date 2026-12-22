// Bedrock in the Canada region (ADR 0014), used by hand only: tests and CI use the fake provider.
// Credentials come from the standard AWS chain (AWS_PROFILE, access keys). The model is chosen by the owner (#49).
import { amazonBedrockProvider } from "@earendil-works/pi-ai/providers/amazon-bedrock";
import { type ModelProvider, piProvider } from "./provider.ts";

export const BEDROCK_REGION = "ca-central-1";

export function bedrockProvider(env: Record<string, string | undefined> = process.env): ModelProvider {
  const modelId = env.BEDROCK_MODEL_ID;
  if (!modelId) throw new Error("Missing BEDROCK_MODEL_ID: set the Bedrock model ID to use (no default).");
  const provider = amazonBedrockProvider();
  const model = provider.getModels().find((m) => m.id === modelId);
  if (!model) throw new Error(`BEDROCK_MODEL_ID ${modelId} is not in the pi-ai Bedrock catalog.`);
  return piProvider(provider, model, { region: BEDROCK_REGION });
}
