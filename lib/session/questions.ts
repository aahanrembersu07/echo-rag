import { MAX_GROUNDED_QUESTIONS, type DynamicGroundedQuestion } from "@/lib/contracts/dynamic-rubric";
import type { AssessmentQuestion, QuestionOrigin, TopicRubric } from "@/lib/contracts/topic";
import { trimEvenly } from "@/lib/rag/trim";

interface Draft {
  conceptId: string;
  origin: QuestionOrigin;
  text: string;
  expectedAnswer: string;
  criterion: string;
  sources?: DynamicGroundedQuestion["sources"];
}

/**
 * The questions a session asks and grades.
 *
 * - No grounded questions (including topics created before retrieval): the rubric's own questions, unchanged.
 * - Otherwise, concept by concept: its slide-grounded questions, or, if it has none, one general question made from
 *   its follow-up prompt. Each is graded on that concept only. The total stays within MAX_GROUNDED_QUESTIONS and
 *   every concept keeps at least one.
 */
export function sessionQuestions(rubric: TopicRubric): AssessmentQuestion[] {
  const grounded = rubric.groundedQuestions ?? [];
  if (!grounded.length) return rubric.questions;

  const perConcept = rubric.concepts.map(c => grounded.filter(g => g.conceptId === c.id));
  const generalCount = perConcept.filter(q => !q.length).length;
  const kept = trimEvenly(perConcept, MAX_GROUNDED_QUESTIONS - generalCount);

  return rubric.concepts.flatMap((concept): Draft[] => {
    const own = kept.filter(g => g.conceptId === concept.id);
    if (own.length) {
      return own.map(g => ({ conceptId: concept.id, origin: "slides", sources: g.sources, text: g.text, expectedAnswer: g.expectedAnswer, criterion: g.expectedAnswer }));
    }
    const name = concept.name ?? concept.id;
    const criterion = concept.demonstratedWhen ?? `Explains ${name}`;
    // The learner answers with expectedAnswer, so prefer an authored explanation over the grading criterion.
    const expectedAnswer = concept.examples?.find(e => e.expectedState === "demonstrated")?.explanation ?? criterion;
    return [{ conceptId: concept.id, origin: "general", text: concept.probe ?? `Explain ${name}.`, expectedAnswer, criterion }];
  }).map(({ expectedAnswer, criterion, sources, ...question }, i) => ({
    ...question,
    ...(sources ? { sources } : {}),
    id: `concept.q${i + 1}`,
    pairId: `Q${i + 1}`,
    type: "explain" as const,
    answerKey: { expectedAnswer, correctCriteria: [criterion], misconceptionCriteria: [] },
  }));
}
