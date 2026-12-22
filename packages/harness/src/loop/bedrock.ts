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

/** The loop's model: BEDROCK_MODEL_ID. */
export function bedrockProvider(env: Record<string, string | undefined> = process.env): ModelProvider {
  return bedrockProviderFrom("BEDROCK_MODEL_ID", env);
}

/** The small judge's model (#47): BEDROCK_JUDGE_MODEL_ID, chosen by the owner (#49). Never the loop's by default. */
export function judgeBedrockProvider(env: Record<string, string | undefined> = process.env): ModelProvider {
  return bedrockProviderFrom("BEDROCK_JUDGE_MODEL_ID", env);
}

function bedrockProviderFrom(name: string, env: Record<string, string | undefined>): ModelProvider {
  const modelId = env[name];
  if (!modelId) throw new Error(`Missing ${name}: set the Bedrock model ID to use (no default).`);
  const [prefix, rest] = modelId.split(/\.(.*)/s);
  if (!rest || !IN_CANADA.includes(prefix ?? ""))
    throw new Error(`${name} ${modelId} may route outside Canada: use a base model ID or a ca. profile.`);
  const provider = amazonBedrockProvider();
  const model = provider.getModels().find((m) => m.id === modelId);
  if (!model) throw new Error(`${name} ${modelId} is not in the pi-ai Bedrock catalog.`);
  // pi-ai's streamSimple drops a `region` option but keeps `env`, which it reads before process.env.
  return piProvider(provider, model, { env: { AWS_REGION: BEDROCK_REGION } });
}
