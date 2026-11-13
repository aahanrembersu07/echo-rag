/**
 * RAG settings. Chosen for lecture slides: one slide is usually 200-900
 * characters, so chunks follow slide boundaries first and only fall back to
 * size-based windows for long pages.
 */
export const CHUNK_SIZE = 1000; // characters (~250 tokens): one concept per chunk, small enough for precise retrieval
export const CHUNK_OVERLAP = 150; // characters, only applied when a single page must be split
export const MIN_CHUNK_CHARS = 200; // tiny slides (titles, section dividers) are merged forward
export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768; // Matryoshka-truncated from 3072; near-full quality at a quarter of the storage
export const TOP_K = 5;
// Chunks below this cosine score are treated as "not in the slides". Calibrated on one 98-page lecture deck with
// gemini-embedding-001 at 768 dimensions: highest off-topic hit 0.613, lowest correct-page hit 0.679.
// Re-measure if the embedding model, dimensions or chunking change.
export const MIN_SIMILARITY = 0.65;
