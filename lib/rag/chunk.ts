import { CHUNK_OVERLAP, CHUNK_SIZE, MIN_CHUNK_CHARS } from "./config";
import type { PageText } from "./pdf";

export interface Chunk { index: number; source: string; pageStart: number; pageEnd: number; text: string }

// PDF text can carry NUL and other C0 controls (seen from unpdf on real slides); Postgres text rejects NUL outright.
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();

/** Split overlong text at the last sentence/space boundary before `size`, with `overlap` characters carried over. */
export function splitLong(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  if (text.length <= size) return [text];
  const out: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + size, text.length);
    if (end < text.length) {
      const window = text.slice(start, end);
      const cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "), window.lastIndexOf(" "));
      if (cut > size * 0.5) end = start + cut + 1;
    }
    out.push(text.slice(start, end).trim());
    if (end >= text.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return out.filter(Boolean);
}

/** Page-aware chunking: pages are the primary unit, tiny pages merge forward, long pages are windowed. */
export function chunkPages(pages: PageText[], size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): Chunk[] {
  const chunks: Chunk[] = [];
  let pending: { source: string; start: number; end: number; text: string } | null = null;
  const flush = () => {
    if (!pending) return;
    for (const piece of splitLong(pending.text, size, overlap)) {
      chunks.push({ index: chunks.length, source: pending.source, pageStart: pending.start, pageEnd: pending.end, text: piece });
    }
    pending = null;
  };
  for (const page of pages) {
    const text = clean(page.text);
    if (!text) continue;
    if (pending && pending.source !== page.source) flush();
    if (pending && pending.text.length + text.length + 1 <= size) {
      pending.text += ` ${text}`;
      pending.end = page.page;
    } else {
      flush();
      pending = { source: page.source, start: page.page, end: page.page, text };
    }
    // Close a chunk as soon as it reaches the minimum, so ordinary slides stay one page and citations stay precise.
    if (pending && pending.text.length >= MIN_CHUNK_CHARS) flush();
  }
  flush();
  return chunks;
}
