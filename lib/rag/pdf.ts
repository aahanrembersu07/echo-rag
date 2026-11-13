import { extractText, getDocumentProxy } from "unpdf";

export interface PageText { source: string; page: number; text: string }

/** Extract per-page text from a PDF. Scanned/image-only pages come back empty and are skipped by the chunker. */
export async function extractPages(file: File): Promise<PageText[]> {
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
  const { text } = await extractText(pdf, { mergePages: false });
  return text.map((t, i) => ({ source: file.name, page: i + 1, text: t }));
}
