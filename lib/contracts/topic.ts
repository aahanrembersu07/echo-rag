import type { Question } from "./assessment";
import type { DynamicConcept, DynamicGroundedQuestion, DynamicMisconception, DynamicQuestion } from "./dynamic-rubric";

/** Stored topics may predate the full extraction contract; new uploads use DynamicRubricSchema. */
export interface TopicRubric {
  topicName?: string;
  concepts: Array<Pick<DynamicConcept, "id"> & Partial<Omit<DynamicConcept, "id">>>;
  misconceptions: Array<Pick<DynamicMisconception, "id"> & Partial<Omit<DynamicMisconception, "id">> & { description?: string }>;
  questions: AssessmentQuestion[];
  groundedQuestions?: DynamicGroundedQuestion[];
}

/**
 * The optional fields are set only on per-concept questions built when a topic has slide-grounded output
 * (see lib/session/questions.ts). `sources` is present only when `origin` is "slides".
 */
export type AssessmentQuestion = Question | (DynamicQuestion & {
  conceptId?: string;
  origin?: QuestionOrigin;
  sources?: DynamicGroundedQuestion["sources"];
});
export type QuestionOrigin = "slides" | "general";
export interface TeachingTopic { id: string; name: string; rubricData: TopicRubric }
