// Vector store backed by MongoDB: each chunk's embedding is stored with its
// text, and a query ranks one document's chunks by cosine similarity in Node.
// A document has tens to a few thousand chunks, so an exact scan is fast and
// needs no vector index, which keeps it working on any MongoDB (including
// Atlas free tier) and keeps vectors through restarts.
const Chunk = require('../models/Chunk.model');
const logger = require('../utils/logger');

const WRITE_BATCH_SIZE = 500;

const norm = (v) => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));

// Rank stored chunks against a query embedding. Score is cosine similarity,
// the same value the Chroma store reports (1 - cosine distance).
const rankBySimilarity = (chunks, queryEmbedding, topK = 5) => {
  const queryNorm = norm(queryEmbedding);
  if (!queryNorm) return [];

  return chunks
    .map((c) => {
      const e = c.embedding || [];
      if (e.length !== queryEmbedding.length) return null;
      let dot = 0;
      for (let i = 0; i < e.length; i++) dot += e[i] * queryEmbedding[i];
      const chunkNorm = norm(e);
      if (!chunkNorm) return null;
      return {
        text: c.text || '',
        metadata: c.metadata || {},
        score: dot / (queryNorm * chunkNorm),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
};

exports.rankBySimilarity = rankBySimilarity;

exports.addEmbeddings = async (collectionId, chunks) => {
  for (let i = 0; i < chunks.length; i += WRITE_BATCH_SIZE) {
    const batch = chunks.slice(i, i + WRITE_BATCH_SIZE);
    // Upserts, so processing the same document twice doesn't duplicate chunks.
    await Chunk.bulkWrite(
      batch.map((c) => ({
        updateOne: {
          filter: { collectionId, chunkId: c.id },
          update: { $set: { text: c.text, embedding: c.embedding, metadata: c.metadata } },
          upsert: true,
        },
      })),
      { ordered: false }
    );
  }
  logger.info(`Stored ${chunks.length} chunks in MongoDB for ${collectionId}`);
};

exports.querySimilar = async (collectionId, queryEmbedding, topK = 5) => {
  const chunks = await Chunk.find({ collectionId }).select('text embedding metadata').lean();
  return rankBySimilarity(chunks, queryEmbedding, topK);
};

exports.deleteCollection = async (collectionId) => {
  const { deletedCount } = await Chunk.deleteMany({ collectionId });
  logger.info(`Deleted ${deletedCount} chunks from MongoDB for ${collectionId}`);
};
