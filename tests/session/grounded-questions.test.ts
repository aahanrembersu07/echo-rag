import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import * as schema from "@/lib/db/schema";
import type { DynamicRubric } from "@/lib/contracts/dynamic-rubric";
import { questionOriginLabel } from "@/lib/client/presentation";
import { sessionQuestions } from "@/lib/session/questions";
import { createSessionService } from "@/lib/session/service";
import { FakeEvaluator } from "@/tests/helpers/fake-evaluator";
import { hasTestDb, makeTestDb } from "@/tests/helpers/test-db";

const concept = (id: string) => ({
  id, name: `Concept ${id}`, demonstratedWhen: `Explains ${id}`, partialWhen: `Names ${id}`, probe: `What about ${id}?`,
  examples: [{ explanation: `${id} works like this.`, expectedState: "demonstrated" as const, reason: "Explained" }],
});
const grounded = (conceptId: string, n = 1) => Array.from({ length: n }, (_, i) => ({
  conceptId, text: `Slide question ${conceptId} ${i}`, expectedAnswer: `Slide answer ${conceptId}`,
  sources: [{ source: "slides.pdf", pageStart: 2, pageEnd: 2 }],
}));
const rubric = (ids: string[], groundedQuestions?: DynamicRubric["groundedQuestions"]): DynamicRubric => ({
  topicName: "Topic", concepts: ids.map(concept), misconceptions: [],
  questions: [{ id: "x.q1", pairId: "P1", type: "explain", text: "Original question?", answerKey: { expectedAnswer: "Original answer", correctCriteria: ["c"], misconceptionCriteria: [] } }],
  ...(groundedQuestions ? { groundedQuestions } : {}),
});

describe("question selection", () => {
  it("keeps at least one question per concept within 60, counting general ones", () => {
    const ids = Array.from({ length: 20 }, (_, i) => `c${i}`);
    const out = sessionQuestions(rubric(ids, ids.slice(0, 15).flatMap(id => grounded(id, 4))));
    expect(out).toHaveLength(60);
    expect(out.filter(q => "origin" in q && q.origin === "general")).toHaveLength(5);
    expect(new Set(out.map(q => "conceptId" in q && q.conceptId))).toEqual(new Set(ids));
    expect(new Set(out.map(q => q.pairId)).size).toBe(60);
  });
});

describe.skipIf(!hasTestDb)("grounded questions in sessions (DATABASE_URL_TEST)", () => {
  let pool: Pool;
  let db: ReturnType<typeof makeTestDb>["db"];
  beforeAll(() => { ({ pool, db } = makeTestDb()); });
  afterAll(async () => { await pool.end(); });

  /** Teaches only the first concept, then assesses. */
  async function assess(data: DynamicRubric) {
    const topicId = randomUUID();
    await db.insert(schema.topics).values({ id: topicId, name: data.topicName, rubricData: data, status: "ready" });
    try {
      const fake = new FakeEvaluator();
      const service = createSessionService({ db, evaluator: fake });
      const { sessionId, ownerToken, dto: created } = await service.createSession({ topicId });
      const text = "It works like this.";
      fake.push({ ok: true, model: "fake", latencyMs: 1, attempts: 1, evaluation: {
        sessionId, basedOnTurnIds: ["t2"], reports: [], concepts: Object.fromEntries(data.concepts.map((c, i) => [c.id, i === 0
          ? { state: "demonstrated" as const, evidence: [{ turn_id: "t2", quote: text, start: 0, end: text.length }], conflicts: [], uncertain: false, reason: "Explained" }
          : { state: "not_taught" as const, evidence: [], conflicts: [], uncertain: false, reason: "Not taught" }])),
      } });
      let dto = await service.submitTeaching({ sessionId, ownerToken, text, expectedRevision: 0, idempotencyKey: "t" });
      dto = await service.createAttempt({ sessionId, ownerToken, expectedRevision: dto.revision, idempotencyKey: "a" });
      return { listed: created.topic.rubricData.questions, results: dto.attempts[0].results };
    } finally {
      await db.delete(schema.topics).where(eq(schema.topics.id, topicId));
    }
  }
  const byPrompt = (results: Awaited<ReturnType<typeof assess>>["results"]) =>
    [...results].sort((a, b) => a.question.prompt.localeCompare(b.question.prompt))
      .map(r => ({ prompt: r.question.prompt, outcome: r.outcome, label: questionOriginLabel(r.question) }));

  it("asks cited slide questions when every concept has one", async () => {
    const { listed, results } = await assess(rubric(["a", "b"], [...grounded("a"), ...grounded("b")]));
    expect(listed.map(q => q.prompt)).toEqual(["Slide question a 0", "Slide question b 0"]);
    expect(byPrompt(results)).toEqual([
      { prompt: "Slide question a 0", outcome: "correct", label: "From your slides: slides.pdf, p. 2" },
      { prompt: "Slide question b 0", outcome: "unsure", label: "From your slides: slides.pdf, p. 2" },
    ]);
    expect(results.every(r => r.review === undefined)).toBe(true);
  });

  it("adds an uncited general question for a concept without one", async () => {
    const { listed, results } = await assess(rubric(["a", "b"], grounded("b")));
    expect(listed.map(q => q.prompt)).toEqual(["What about a?", "Slide question b 0"]);
    expect(listed[0]).toMatchObject({ origin: "general" });
    expect(listed[0]).not.toHaveProperty("sources");
    expect(byPrompt(results)).toEqual([
      { prompt: "Slide question b 0", outcome: "unsure", label: "From your slides: slides.pdf, p. 2" },
      { prompt: "What about a?", outcome: "correct", label: "General question, not from your slides" },
    ]);
    expect(results.find(r => r.outcome === "correct")?.answerText).toBe("a works like this.");
  });

  it.each([["an old topic", undefined], ["an empty grounded list", []]])("leaves %s unchanged", async (_, groundedQuestions) => {
    const { listed, results } = await assess(rubric(["a", "b"], groundedQuestions));
    expect(listed).toEqual([{ id: "x.q1", pairId: "P1", type: "explain", difficulty: 0, prompt: "Original question?", code: "", assumptions: "" }]);
    // Original grading: every concept is required, and only "a" was taught.
    expect(byPrompt(results)).toEqual([{ prompt: "Original question?", outcome: "unsure", label: null }]);
  });
});
