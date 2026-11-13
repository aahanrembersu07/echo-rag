import { MIN_SIMILARITY, TOP_K } from "./config";
import type { Chunk } from "./chunk";

export interface StoredChunk extends Chunk { embedding: number[] }
export interface Retrieved extends Chunk { score: number }

/** Vectors are unit length, so cosine similarity is a dot product. */
export const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);

/** Brute-force top-k. A topic has at most a few thousand chunks (<=20 PDFs), so an index is unnecessary. */
export function topK(query: number[], chunks: StoredChunk[], k = TOP_K, minScore = MIN_SIMILARITY): Retrieved[] {
  return chunks
    .map(({ embedding, ...chunk }) => ({ ...chunk, score: dot(query, embedding) }))
    .filter(c => c.score >= minScore)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, k);
}
