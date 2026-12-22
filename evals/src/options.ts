import { parseArgs } from "node:util";

/** The model is chosen on the command line only: no variable or .env line can turn a run into a paid one. */
export function evalOptions(
  args: string[],
  env: Record<string, string | undefined>,
): { model: "fake" | "bedrock" } {
  const { model } = parseArgs({ args, options: { model: { type: "string", default: "fake" } } }).values;
  if (model !== "fake" && model !== "bedrock") throw new Error("Usage: pnpm evals [--model fake|bedrock]");
  if (model === "bedrock" && env.CI) throw new Error("--model bedrock is run by hand, never in CI.");
  return { model };
}
