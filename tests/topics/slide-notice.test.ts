import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { DynamicRubric } from "@/lib/contracts/dynamic-rubric";
import { indexTopic, type ChunkStore } from "@/lib/rag/index";
import type { Embedder } from "@/lib/rag/embed";
import { createTopic, type TopicCreationDependencies } from "@/lib/topics/create";
import { validRubric } from "@/tests/helpers/rubric";

const embedder: Embedder = { model: "fake", embedDocuments: async t => t.map(() => [1]), embedQuery: async () => [1] };
const store: ChunkStore = { save: async () => {}, load: async () => [] };
const slidesPdf = () => new File([readFileSync("tests/rag/slides.pdf")], "slides.pdf", { type: "application/pdf" });
const damagedPdf = () => new File(["%PDF-1.7\nnot really a pdf"], "damaged.pdf", { type: "application/pdf" });

const grounded = (): DynamicRubric => ({ ...(validRubric() as DynamicRubric), groundedQuestions: [
  { conceptId: "light", text: "Q", expectedAnswer: "A", sources: [{ source: "slides.pdf", pageStart: 1, pageEnd: 1 }] },
] });

async function upload(file: File, ground: NonNullable<TopicCreationDependencies["ground"]> = async () => grounded()) {
  const ready = vi.fn(async () => {});
  const form = new FormData();
  form.set("topicName", "Photosynthesis");
  form.append("files", file);
  const response = await createTopic(new Request("http://localhost/api/topics/create", { method: "POST", body: form }), {
    admit: () => 0, create: async () => "topic-id", processing: async () => {}, failed: async () => {}, ready,
    extract: async () => validRubric(),
    index: (id, files, onUnreadable) => indexTopic(id, files, { embedder, store, onUnreadable }),
    ground,
  });
  return { status: response.status, body: await response.json(), ready };
}

describe("uploads never lose slide questions silently", () => {
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { log = vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { log.mockRestore(); });

  it("says nothing when slide questions were produced", async () => {
    expect((await upload(slidesPdf())).body).toEqual({ topicId: "topic-id" });
    expect(log).not.toHaveBeenCalled();
  });
  it("keeps the upload, logs why and tells the user when the PDF cannot be read", async () => {
    const { status, body, ready } = await upload(damagedPdf());
    expect(status).toBe(200);
    expect(body).toEqual({ topicId: "topic-id", slides: "unavailable" });
    expect(ready).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("topic_index_failed"), expect.objectContaining({ topicId: "topic-id", reason: expect.stringMatching(/\w/) }));
  });
  it.each([
    ["grounding throws", async (): Promise<never> => { throw new Error("503"); }],
    ["every concept fails or is unsupported", async () => ({ ...grounded(), groundedQuestions: [] })],
  ])("reports slide questions unavailable when %s", async (_name, ground) => {
    const { status, body } = await upload(slidesPdf(), ground);
    expect(status).toBe(200);
    expect(body).toEqual({ topicId: "topic-id", slides: "unavailable" });
    expect(log).toHaveBeenCalled();
  });
  it("reports a partial result when some concepts fail", async () => {
    const { body } = await upload(slidesPdf(), async (_id, _rubric, incomplete) => { incomplete(); return grounded(); });
    expect(body).toEqual({ topicId: "topic-id", slides: "partial" });
  });
});
