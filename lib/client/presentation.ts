import type { ComparisonRowDTO, PublicQuestion } from "@/lib/contracts";

export function identifierLabel(id: string): string {
  const label = id.replace(/[_.-]+/g, " ").replace(/\s+/g, " ").trim();
  return label ? label.replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Unnamed item";
}

export function rubricItemLabel(item: { id: string; name?: string }): string {
  const name = item.name?.trim();
  return name || identifierLabel(item.id);
}

/** Where a question came from; null for topics without slide-grounded questions. */
export function questionOriginLabel(question: Pick<PublicQuestion, "origin" | "sources">): string | null {
  if (question.origin === "general") return "General question, not from your slides";
  if (question.origin !== "slides" || !question.sources?.length) return null;
  const cites = question.sources.map(s => `${s.source}, ${s.pageStart === s.pageEnd ? `p. ${s.pageStart}` : `pp. ${s.pageStart}-${s.pageEnd}`}`);
  return `From your slides: ${[...new Set(cites)].join("; ")}`;
}

export function questionTypeLabel(type: PublicQuestion["type"] | ComparisonRowDTO["type"] | string): string {
  switch (type) {
    case "termination":
      return "Termination";
    case "trace":
      return "Trace";
    case "non-progress":
      return "Non-progress";
    case "transfer":
      return "Transfer";
    case "explain":
      return "Explain";
    case "modify":
      return "Modify";
    case "other":
      return "Other";
    default:
      return "Question";
  }
}
