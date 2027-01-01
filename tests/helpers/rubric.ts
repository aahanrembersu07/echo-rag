export const validRubric = () => ({
  topicName: "Photosynthesis",
  concepts: [{ id: "light", name: "Light", demonstratedWhen: "Explains the energy source", partialWhen: "Names light", probe: "Where does the energy come from?", examples: [{ explanation: "Light provides energy", expectedState: "demonstrated", reason: "Identifies energy" }] }],
  misconceptions: [{ id: "soil", name: "Soil", belief: "Soil supplies all energy", openingLine: "Does energy come from soil?", resolutionConcepts: ["light"] }],
  questions: [{ id: "q1", pairId: "p1", type: "explain", text: "What provides energy?", answerKey: { correctCriteria: ["Names light"], misconceptionCriteria: ["Names soil"], expectedAnswer: "Light" } }],
});
