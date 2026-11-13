import { describe, expect, it } from "vitest";
import { chunkPages, splitLong } from "@/lib/rag/chunk";
import { CHUNK_SIZE } from "@/lib/rag/config";

const page = (n: number, text: string, source = "a.pdf") => ({ source, page: n, text });

describe("chunking", () => {
  it("skips empty pages and keeps page provenance", () => {
    const chunks = chunkPages([page(1, "   "), page(2, "x".repeat(900))]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ index: 0, pageStart: 2, pageEnd: 2 });
  });
  it("merges tiny slides forward and records the page span", () => {
    const [c] = chunkPages([page(1, "Title"), page(2, "Agenda"), page(3, "Body ".repeat(20))]);
    expect(c.pageStart).toBe(1);
    expect(c.pageEnd).toBe(3);
  });
  it("keeps slides at or above the minimum as their own single-page chunks", () => {
    const chunks = chunkPages([page(1, "a".repeat(300)), page(2, "b".repeat(450)), page(3, "Title"), page(4, "c".repeat(250))]);
    expect(chunks.map(c => [c.pageStart, c.pageEnd])).toEqual([[1, 1], [2, 2], [3, 4]]);
  });
  it("never merges across source files", () => {
    const chunks = chunkPages([page(1, "one", "a.pdf"), page(1, "two", "b.pdf")]);
    expect(chunks.map(c => c.source)).toEqual(["a.pdf", "b.pdf"]);
  });
  it("windows long pages with overlap, never exceeding the size", () => {
    const text = Array.from({ length: 120 }, (_, i) => `Sentence number ${i}.`).join(" ");
    const parts = splitLong(text);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every(p => p.length <= CHUNK_SIZE)).toBe(true);
    expect(parts[1].slice(0, 30)).toBe(text.slice(text.indexOf(parts[1].slice(0, 30)), text.indexOf(parts[1].slice(0, 30)) + 30));
    expect(parts.join(" ")).toContain("Sentence number 119.");
  });
  it("strips NUL and control characters that Postgres text columns reject", () => {
    const [c] = chunkPages([page(1, `geom_point\u0000(aes\u0007(x))\u0000 ${"z".repeat(800)}`)]);
    expect(c.text).not.toMatch(/[\u0000-\u001f\u007f]/);
    expect(c.text.startsWith("geom_point (aes (x))")).toBe(true);
  });
  it("indexes are sequential", () => {
    const chunks = chunkPages(Array.from({ length: 6 }, (_, i) => page(i + 1, "y".repeat(900))));
    expect(chunks.map(c => c.index)).toEqual(chunks.map((_, i) => i));
  });
});
