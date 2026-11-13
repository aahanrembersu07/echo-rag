import "server-only";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { topicChunks } from "@/lib/db/schema";
import type { ChunkStore } from "./index";

/** Postgres-backed store (same database as everything else). Embeddings live in a real[] column. */
export const pgChunkStore: ChunkStore = {
  async save(topicId, model, chunks) {
    const db = getDb();
    await db.transaction(async tx => {
      await tx.delete(topicChunks).where(eq(topicChunks.topicId, topicId)); // re-index is idempotent
      for (let i = 0; i < chunks.length; i += 200) {
        await tx.insert(topicChunks).values(chunks.slice(i, i + 200).map(c => ({
          topicId, chunkIndex: c.index, source: c.source, pageStart: c.pageStart, pageEnd: c.pageEnd,
          content: c.text, embedding: c.embedding, embeddingModel: model,
        })));
      }
    });
  },
  async load(topicId) {
    const rows = await getDb().select().from(topicChunks).where(eq(topicChunks.topicId, topicId)).orderBy(asc(topicChunks.chunkIndex));
    return rows.map(r => ({ index: r.chunkIndex, source: r.source, pageStart: r.pageStart, pageEnd: r.pageEnd, text: r.content, embedding: r.embedding }));
  },
};
