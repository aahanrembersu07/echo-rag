import type { Question } from "./assessment";
import type { DynamicConcept, DynamicMisconception, DynamicQuestion } from "./dynamic-rubric";

/** Stored topics may predate the full extraction contract; new uploads use DynamicRubricSchema. */
export interface TopicRubric {
  topicName?: string;
  concepts: Array<Pick<DynamicConcept, "id"> & Partial<Omit<DynamicConcept, "id">>>;
  misconceptions: Array<Pick<DynamicMisconception, "id"> & Partial<Omit<DynamicMisconception, "id">> & { description?: string }>;
  questions: AssessmentQuestion[];
}

/** `conceptId` is set only on questions built from slide-grounded output. */
export type AssessmentQuestion = Question | (DynamicQuestion & { conceptId?: string });
export interface TeachingTopic { id: string; name: string; rubricData: TopicRubric }
