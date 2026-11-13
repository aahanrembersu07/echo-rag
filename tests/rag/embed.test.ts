import { describe, expect, it, vi } from "vitest";
import type { GoogleGenAI } from "@google/genai";
import { GeminiEmbedder } from "@/lib/rag/embed";
import { EMBEDDING_DIMENSIONS } from "@/lib/rag/config";

const rateLimited = () => Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 });
const ok = (n: number) => ({ embeddings: Array.from({ length: n }, () => ({ values: Array(EMBEDDING_DIMENSIONS).fill(1) })) });

/** Fake client: replays the scripted outcomes in order, then answers successfully. */
function client(...script: Array<"429" | "ok" | Error>) {
  const embedContent = vi.fn(async ({ contents }: { contents: string[] }) => {
    const next = script.shift() ?? "ok";
    if (next === "429") throw rateLimited();
    if (next instanceof Error) throw next;
    return ok(contents.length);
  });
  return { ai: { models: { embedContent } } as unknown as GoogleGenAI, embedContent };
}
const policy = (overrides = {}) => {
  const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
  return { sleep, policy: { baseDelayMs: 100, maxRetries: 5, maxTotalWaitMs: 10_000, batchDelayMs: 7, sleep, ...overrides } };
};

describe("GeminiEmbedder rate limits", () => {
  it("retries a 429 twice with exponential backoff, then succeeds", async () => {
    const { ai, embedContent } = client("429", "429", "ok");
    const { sleep, policy: p } = policy();
    const [v] = await new GeminiEmbedder(ai, p).embedDocuments(["a"]);
    expect(v).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(embedContent).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 200]);
  });
  it("does not retry errors other than 429", async () => {
    const { ai, embedContent } = client(Object.assign(new Error("bad"), { status: 400 }));
    const { sleep, policy: p } = policy();
    await expect(new GeminiEmbedder(ai, p).embedQuery("a")).rejects.toMatchObject({ status: 400 });
    expect(embedContent).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
  it("gives up once the next backoff would exceed the total wait cap", async () => {
    const { ai, embedContent } = client("429", "429", "429", "429");
    const { sleep, policy: p } = policy({ maxTotalWaitMs: 350 }); // 100 + 200 fits, + 400 would not
    await expect(new GeminiEmbedder(ai, p).embedQuery("a")).rejects.toMatchObject({ status: 429 });
    expect(embedContent).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 200]);
  });
  it("gives up after maxRetries", async () => {
    const { ai, embedContent } = client("429", "429", "429");
    const { policy: p } = policy({ maxRetries: 1 });
    await expect(new GeminiEmbedder(ai, p).embedQuery("a")).rejects.toMatchObject({ status: 429 });
    expect(embedContent).toHaveBeenCalledTimes(2);
  });
  it("pauses between batches and shares the wait budget across them", async () => {
    const { ai, embedContent } = client("ok", "429", "ok");
    const { sleep, policy: p } = policy();
    const vectors = await new GeminiEmbedder(ai, p).embedDocuments(Array.from({ length: 150 }, (_, i) => `t${i}`));
    expect(vectors).toHaveLength(150);
    expect(embedContent.mock.calls.map(([req]) => req.contents.length)).toEqual([100, 50, 50]);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([7, 100]);
  });
});
