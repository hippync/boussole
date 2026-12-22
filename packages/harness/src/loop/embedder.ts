import { createHash } from "node:crypto";

/** Turns texts into vectors of `EMBEDDING_DIMENSIONS` numbers (ADR 0022). */
export interface Embedder {
  embed(texts: string[]): Promise<number[][]>;
}

export const EMBEDDING_DIMENSIONS = 1024;

/** What is embedded for a chunk: a short path header keeps code-only chunks findable (docs/ARCHITECTURE.md, rule 4). */
export function chunkEmbeddingText(courseTitle: string, notionTitle: string, text: string): string {
  return `${courseTitle} › ${notionTitle}\n\n${text}`;
}

/** Same text, same vector; no network. For tests, CI and local development. */
export const fakeEmbedder: Embedder = {
  embed: async (texts) => texts.map(fakeVector),
};

function fakeVector(text: string): number[] {
  const values: number[] = [];
  for (let block = 0; values.length < EMBEDDING_DIMENSIONS; block++) {
    const digest = createHash("sha256").update(`${block}:${text}`).digest();
    for (const byte of digest) if (values.length < EMBEDDING_DIMENSIONS) values.push(byte / 255 - 0.5);
  }
  const norm = Math.hypot(...values);
  return values.map((v) => v / norm);
}

/** Amazon Titan Text Embeddings V2 in ca-central-1 (ADR 0022). Needs AWS credentials; run by hand. */
export async function titanEmbedder(): Promise<Embedder> {
  const { BedrockRuntimeClient, InvokeModelCommand } = await import("@aws-sdk/client-bedrock-runtime");
  const client = new BedrockRuntimeClient({ region: "ca-central-1" });
  const embedOne = async (inputText: string): Promise<number[]> => {
    const response = await client.send(
      new InvokeModelCommand({
        modelId: "amazon.titan-embed-text-v2:0",
        contentType: "application/json",
        body: JSON.stringify({ inputText, dimensions: EMBEDDING_DIMENSIONS, normalize: true }),
      }),
    );
    return (JSON.parse(new TextDecoder().decode(response.body)) as { embedding: number[] }).embedding;
  };
  return {
    embed: async (texts) => {
      const vectors: number[][] = [];
      for (const text of texts) vectors.push(await embedOne(text));
      return vectors;
    },
  };
}
