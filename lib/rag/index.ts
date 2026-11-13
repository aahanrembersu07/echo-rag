import "server-only";
import { chunkPages, type Chunk } from "./chunk";
import type { Embedder } from "./embed";
import { extractPages } from "./pdf";
import { topK, type Retrieved, type StoredChunk } from "./retrieve";
import { TOP_K } from "./config";

export interface ChunkStore {
  save(topicId: string, model: string, chunks: StoredChunk[]): Promise<void>;
  load(topicId: string): Promise<StoredChunk[]>;
}

/** Chunk -> embed -> store every uploaded PDF for a topic. Returns the number of chunks indexed. */
export async function indexTopic(topicId: string, files: File[], deps: { embedder: Embedder; store: ChunkStore }): Promise<number> {
  const pages = (await Promise.all(files.map(extractPages))).flat();
  const chunks: Chunk[] = chunkPages(pages);
  if (!chunks.length) return 0; // scanned/image-only PDFs: nothing to index, native-PDF rubric path still works
  const vectors = await deps.embedder.embedDocuments(chunks.map(c => c.text));
  await deps.store.save(topicId, deps.embedder.model, chunks.map((c, i) => ({ ...c, embedding: vectors[i] })));
  return chunks.length;
}

export async function retrieve(topicId: string, query: string, deps: { embedder: Embedder; store: ChunkStore }, k = TOP_K): Promise<Retrieved[]> {
  const [q, chunks] = await Promise.all([deps.embedder.embedQuery(query), deps.store.load(topicId)]);
  return topK(q, chunks, k);
}
