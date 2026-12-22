// Bedrock in the Canada region (ADR 0014), used by hand only: tests and CI use the fake provider.
// Credentials come from the standard AWS chain (AWS_PROFILE, access keys). The model is chosen by the owner (#49).
import { amazonBedrockProvider } from "@earendil-works/pi-ai/providers/amazon-bedrock";
import { type ModelProvider, piProvider } from "./provider.ts";

export const BEDROCK_REGION = "ca-central-1";

/**
 * The first segment of a model ID that stays in Canada: `ca.` profiles, and the vendors of base model IDs in the
 * pi-ai catalog. Anything else (`us.`, `eu.`, `global.`, an ARN, a future prefix) is refused.
 */
const IN_CANADA = [
  "ca",
  "amazon",
  "anthropic",
  "deepseek",
  "google",
  "meta",
  "minimax",
  "mistral",
  "moonshot",
  "moonshotai",
  "nvidia",
  "openai",
  "qwen",
  "writer",
  "xai",
  "zai",
];

export function bedrockProvider(env: Record<string, string | undefined> = process.env): ModelProvider {
  const modelId = env.BEDROCK_MODEL_ID;
  if (!modelId) throw new Error("Missing BEDROCK_MODEL_ID: set the Bedrock model ID to use (no default).");
  const [prefix, rest] = modelId.split(/\.(.*)/s);
  if (!rest || !IN_CANADA.includes(prefix ?? ""))
    throw new Error(
      `BEDROCK_MODEL_ID ${modelId} may route outside Canada: use a base model ID or a ca. profile.`,
    );
  const provider = amazonBedrockProvider();
  const model = provider.getModels().find((m) => m.id === modelId);
  if (!model) throw new Error(`BEDROCK_MODEL_ID ${modelId} is not in the pi-ai Bedrock catalog.`);
  // pi-ai's streamSimple drops a `region` option but keeps `env`, which it reads before process.env.
  return piProvider(provider, model, { env: { AWS_REGION: BEDROCK_REGION } });
}
