import "server-only";
import { GoogleGenAI } from "@google/genai";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "./config";

export interface Embedder {
  readonly model: string;
  embedDocuments(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

const BATCH = 100; // embedContent accepts up to 100 inputs per request

/**
 * Rate-limit handling. Every input text counts against Gemini's per-minute embedding quota (100/min on the
 * free tier), so a large deck can hit 429 mid-index. maxTotalWaitMs bounds all backoff within one embed call
 * so a topic upload stays inside the route's time budget; past it the 429 is rethrown (indexing is best-effort).
 */
export interface RateLimitPolicy {
  maxRetries: number;
  baseDelayMs: number; // doubles on each consecutive 429
  maxTotalWaitMs: number;
  batchDelayMs: number; // pause between consecutive batches
  sleep(ms: number): Promise<void>;
}
export const DEFAULT_RATE_LIMIT_POLICY: RateLimitPolicy = {
  maxRetries: 5, baseDelayMs: 2_000, maxTotalWaitMs: 60_000, batchDelayMs: 500,
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
};

const isRateLimited = (error: unknown) =>
  !!error && typeof error === "object" && "status" in error && error.status === 429;

/** Truncated Matryoshka vectors are not unit length; normalise so dot product == cosine. */
export function normalize(v: number[]): number[] {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map(x => x / norm);
}

export class GeminiEmbedder implements Embedder {
  readonly model = EMBEDDING_MODEL;
  private readonly policy: RateLimitPolicy;
  constructor(private readonly ai: GoogleGenAI = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { timeout: 60_000, retryOptions: { attempts: 2 } },
  }), policy: Partial<RateLimitPolicy> = {}) {
    this.policy = { ...DEFAULT_RATE_LIMIT_POLICY, ...policy };
  }

  private async embedBatch(contents: string[], taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY", budget: { waitedMs: number }) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.ai.models.embedContent({ model: this.model, contents, config: { taskType, outputDimensionality: EMBEDDING_DIMENSIONS } });
      } catch (error) {
        const delay = this.policy.baseDelayMs * 2 ** attempt;
        if (!isRateLimited(error) || attempt >= this.policy.maxRetries || budget.waitedMs + delay > this.policy.maxTotalWaitMs) throw error;
        budget.waitedMs += delay;
        await this.policy.sleep(delay);
      }
    }
  }

  private async embed(texts: string[], taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY"): Promise<number[][]> {
    const out: number[][] = [];
    const budget = { waitedMs: 0 };
    for (let i = 0; i < texts.length; i += BATCH) {
      if (i > 0) await this.policy.sleep(this.policy.batchDelayMs);
      const res = await this.embedBatch(texts.slice(i, i + BATCH), taskType, budget);
      const vectors = res.embeddings?.map(e => e.values);
      if (!vectors || vectors.length !== Math.min(BATCH, texts.length - i) || vectors.some(v => !v || v.length !== EMBEDDING_DIMENSIONS)) {
        throw new Error("embedding_shape_mismatch");
      }
      out.push(...vectors.map(v => normalize(v as number[])));
    }
    return out;
  }
  embedDocuments(texts: string[]) { return this.embed(texts, "RETRIEVAL_DOCUMENT"); }
  async embedQuery(text: string) { return (await this.embed([text], "RETRIEVAL_QUERY"))[0]; }
}
