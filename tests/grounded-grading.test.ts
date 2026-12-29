import { describe, expect, it } from "vitest";
import { assessQuestion } from "@/lib/learner/gate";
import type { LearningRecord } from "@/lib/contracts";
import type { AssessmentQuestion } from "@/lib/contracts/topic";

const topic = { rubricData: { concepts: [{ id: "base", name: "Base case" }, { id: "ret", name: "Return path" }], misconceptions: [], questions: [] } };
/** Only "base" has been taught. */
const record = {
  concepts: { base: { state: "demonstrated" }, ret: { state: "not_taught" } },
  misconceptions: {},
} as unknown as LearningRecord;
const question = (conceptId?: string): AssessmentQuestion => ({
  id: "q", pairId: "P1", type: "explain", text: "What stops recursion?", conceptId,
  answerKey: { expectedAnswer: "The base case", correctCriteria: ["The base case"], misconceptionCriteria: [] },
});

describe("grading scope", () => {
  it("grades a slide-grounded question on its own concept only", () => {
    expect(assessQuestion(record, question("base"), topic)).toMatchObject({ outcome: "correct", points: 1, blocking: { concepts: [] } });
    expect(assessQuestion(record, question("ret"), topic)).toMatchObject({ outcome: "unsure", points: 0, blocking: { concepts: ["ret"] }, nextStep: "Teach Return path" });
  });
  it("still requires every concept for questions without one", () => {
    expect(assessQuestion(record, question(), topic)).toMatchObject({ outcome: "unsure", blocking: { concepts: ["ret"] } });
  });
});
