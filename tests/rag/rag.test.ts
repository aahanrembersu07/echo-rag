import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { GoogleGenAI } from "@google/genai";
import { indexTopic, retrieve, type ChunkStore } from "@/lib/rag/index";
import { topK, type StoredChunk } from "@/lib/rag/retrieve";
import type { Embedder } from "@/lib/rag/embed";
import { generateGroundedQuestions, groundRubric } from "@/lib/rag/ground";
import { DynamicRubricSchema } from "@/lib/contracts/dynamic-rubric";

/**
 * Deterministic bag-of-keywords embedder: no network, unit-length vectors. A shared "on-topic" component (present
 * only when some keyword matches) puts related texts above the real MIN_SIMILARITY, like Gemini's on-topic scores;
 * text with no keywords embeds to zero and scores 0.
 */
const KEYS = ["base case", "return", "recursion", "stack"];
const vec = (t: string) => {
  const hits = KEYS.map(k => (t.toLowerCase().includes(k) ? 1 : 0));
  const v = [...hits, hits.some(Boolean) ? 2 : 0];
  const n = Math.hypot(...v) || 1;
  return v.map(x => x / n);
};
const embedder: Embedder = { model: "fake", embedDocuments: async t => t.map(vec), embedQuery: async t => vec(t) };
function memoryStore(): ChunkStore & { rows: Map<string, StoredChunk[]> } {
  const rows = new Map<string, StoredChunk[]>();
  return { rows, save: async (id, _m, c) => { rows.set(id, c); }, load: async id => rows.get(id) ?? [] };
}
const pdf = () => new File([readFileSync("tests/rag/slides.pdf")], "slides.pdf", { type: "application/pdf" });

describe("topK", () => {
  const chunks: StoredChunk[] = [
    { index: 0, source: "s", pageStart: 1, pageEnd: 1, text: "a", embedding: [1, 0] },
    { index: 1, source: "s", pageStart: 2, pageEnd: 2, text: "b", embedding: [0.8, 0.6] },
    { index: 2, source: "s", pageStart: 3, pageEnd: 3, text: "c", embedding: [0, 1] },
  ];
  it("ranks by cosine and respects k", () => {
    expect(topK([1, 0], chunks, 2).map(c => c.index)).toEqual([0, 1]);
  });
  it("drops chunks below the similarity floor", () => {
    expect(topK([1, 0], chunks, 5, 0.5).map(c => c.index)).toEqual([0, 1]);
    expect(topK([1, 0], chunks, 5, 0.9).map(c => c.index)).toEqual([0]);
  });
});

describe("index + retrieve over a real PDF", () => {
  it("extracts, chunks, embeds, stores and retrieves the relevant slide", async () => {
    const store = memoryStore();
    const n = await indexTopic("t1", [pdf()], { embedder, store });
    expect(n).toBeGreaterThan(0);
    // Both slides 2 and 3 mention the base case; the keyword embedder can't rank between them, so check provenance not order.
    const hits = await retrieve("t1", "what is the base case", { embedder, store }, 2);
    expect(hits.every(h => h.text.toLowerCase().includes("base case"))).toBe(true);
    expect(hits.some(h => h.pageStart <= 2 && h.pageEnd >= 2)).toBe(true);
  });
  it("returns nothing for a query unrelated to the slides", async () => {
    const store = memoryStore();
    await indexTopic("t1", [pdf()], { embedder, store });
    expect(await retrieve("t1", "photosynthesis", { embedder, store })).toEqual([]);
  });
});

describe("grounded question generation", () => {
  const concept = { name: "base case", demonstratedWhen: "Explains the base case stops recursion" };
  const ai = (payload: unknown) => ({ models: { generateContent: vi.fn(async () => ({ text: JSON.stringify(payload) })) } }) as unknown as GoogleGenAI;
  it("rejects questions citing chunks the model was never shown", async () => {
    const store = memoryStore();
    await indexTopic("t1", [pdf()], { embedder, store });
    const out = await generateGroundedQuestions("t1", concept, { embedder, store, ai: ai({ questions: [
      { text: "ok", expectedAnswer: "x", citedChunks: [0] },
      { text: "invented", expectedAnswer: "x", citedChunks: [999] },
    ] }) });
    expect(out.map(q => q.text)).toEqual(["ok"]);
    expect(out[0].sources[0].source).toBe("slides.pdf");
  });
  it("makes no model call when retrieval finds nothing", async () => {
    const model = ai({ questions: [] });
    const out = await generateGroundedQuestions("empty", concept, { embedder, store: memoryStore(), ai: model });
    expect(out).toEqual([]);
    expect((model.models.generateContent as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
  });
});

describe("groundRubric", () => {
  const ai = (...payloads: unknown[]) => {
    const generateContent = vi.fn();
    payloads.forEach(p => generateContent.mockImplementationOnce(async () => (p instanceof Error ? Promise.reject(p) : { text: JSON.stringify(p) })));
    return { models: { generateContent } } as unknown as GoogleGenAI;
  };
  const concept = (id: string, name: string, demonstratedWhen: string) => ({
    id, name, demonstratedWhen, partialWhen: "Partly", probe: "Why?",
    examples: [{ explanation: "x", expectedState: "demonstrated" as const, reason: "y" }],
  });
  const rubric = () => DynamicRubricSchema.parse({
    topicName: "Recursion",
    concepts: [concept("base", "base case", "Explains the base case stops recursion"), concept("ret", "return", "Explains the return path")],
    misconceptions: [],
    questions: [{ id: "q1", pairId: "p1", type: "explain", text: "Why?", answerKey: { correctCriteria: ["a"], misconceptionCriteria: [], expectedAnswer: "b" } }],
  });
  async function indexed() {
    const store = memoryStore();
    await indexTopic("t1", [pdf()], { embedder, store });
    return store;
  }

  it("attaches page-cited questions per concept and passes the rubric contract", async () => {
    const out = await groundRubric("t1", rubric(), { embedder, store: await indexed(), ai: ai(
      { questions: [{ text: "What stops recursion?", expectedAnswer: "The base case", citedChunks: [0, 0] }] },
      { questions: [{ text: "What happens on return?", expectedAnswer: "Values combine", citedChunks: [0] }] },
    ) });
    expect(DynamicRubricSchema.parse(out).groundedQuestions).toEqual([
      { conceptId: "base", text: "What stops recursion?", expectedAnswer: "The base case", sources: [{ source: "slides.pdf", pageStart: 1, pageEnd: 2 }] },
      { conceptId: "ret", text: "What happens on return?", expectedAnswer: "Values combine", sources: [{ source: "slides.pdf", pageStart: 1, pageEnd: 2 }] },
    ]);
  });
  it("isolates a failing concept and accepts an empty answer for unsupported ones", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const out = await groundRubric("t1", rubric(), { embedder, store: await indexed(), ai: ai(new Error("503"), { questions: [] }) });
      expect(out.groundedQuestions).toEqual([]);
      expect(log).toHaveBeenCalledWith("concept_grounding_failed");
      expect(log).toHaveBeenCalledTimes(1);
    } finally { log.mockRestore(); }
  });
  it.each([
    [20, Array(20).fill(3)],
    [16, [...Array(12).fill(4), ...Array(4).fill(3)]],
  ])("trims %i concepts x 5 questions evenly to 60 without dropping a concept", async (count, expected) => {
    const five = { questions: Array.from({ length: 5 }, (_, i) => ({ text: `Q${i}`, expectedAnswer: "A", citedChunks: [0] })) };
    const many = { ...rubric(), concepts: Array.from({ length: count }, (_, i) => concept(`c${i}`, "base case", "Explains the base case stops recursion")) };
    const out = await groundRubric("t1", many, { embedder, store: await indexed(), ai: ai(...Array(count).fill(five)) });
    expect(out.groundedQuestions).toHaveLength(60);
    expect(many.concepts.map(c => out.groundedQuestions!.filter(q => q.conceptId === c.id).length)).toEqual(expected);
    expect(() => DynamicRubricSchema.parse(out)).not.toThrow();
  });
  it("loads stored chunks once for the whole rubric", async () => {
    const store = await indexed();
    const load = vi.spyOn(store, "load");
    await groundRubric("t1", rubric(), { embedder, store, ai: ai({ questions: [] }, { questions: [] }) });
    expect(load).toHaveBeenCalledTimes(1);
  });
});
