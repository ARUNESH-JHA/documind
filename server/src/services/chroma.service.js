const { ChromaClient, CloudClient } = require('chromadb');
const logger = require('../utils/logger');

let client = null;

// Records per collection.add call; well under Chroma's default max batch size.
const ADD_BATCH_SIZE = 1000;

// Chroma Cloud is used when CHROMA_API_KEY is set; otherwise a self-hosted
// Chroma server at CHROMA_URL (docker-compose, local development).
const isCloud = () => Boolean(process.env.CHROMA_API_KEY);

const createClient = () => {
  if (isCloud()) {
    // Tenant and database are optional: Chroma Cloud can resolve them from
    // the API key when the key is scoped to a single database.
    return new CloudClient({
      apiKey: process.env.CHROMA_API_KEY,
      tenant: process.env.CHROMA_TENANT || undefined,
      database: process.env.CHROMA_DATABASE || undefined,
    });
  }

  // chromadb v3 talks to the Chroma server's /api/v2 and takes host/port/ssl
  // instead of a single URL, so split CHROMA_URL into its parts.
  const url = new URL(process.env.CHROMA_URL || 'http://localhost:8000');
  const ssl = url.protocol === 'https:';
  return new ChromaClient({
    host: url.hostname,
    port: url.port ? Number(url.port) : ssl ? 443 : 80,
    ssl,
  });
};

const getClient = () => {
  if (!client) {
    client = createClient();
    logger.info(`ChromaDB: using ${isCloud() ? 'Chroma Cloud' : process.env.CHROMA_URL || 'http://localhost:8000'}`);
  }
  return client;
};

// Self-hosted Chroma indexes with HNSW; Chroma Cloud uses SPANN.
// Both are asked for cosine distance, which the similarity score assumes.
const collectionConfiguration = () =>
  isCloud() ? { spann: { space: 'cosine' } } : { hnsw: { space: 'cosine' } };

// Get or create a collection for a document.
// Embeddings come from Gemini, so Chroma gets no embedding function of its own.
exports.getOrCreateCollection = async (collectionId) => {
  const chroma = getClient();
  return chroma.getOrCreateCollection({
    name: collectionId,
    configuration: collectionConfiguration(),
    embeddingFunction: null,
  });
};

// For tests: forget the cached client so env changes take effect.
exports._resetClient = () => {
  client = null;
};

// Add embeddings to a collection
exports.addEmbeddings = async (collectionId, chunks) => {
  const collection = await exports.getOrCreateCollection(collectionId);

  // Chroma rejects a single add larger than its max batch size, so send large documents in parts.
  for (let i = 0; i < chunks.length; i += ADD_BATCH_SIZE) {
    const batch = chunks.slice(i, i + ADD_BATCH_SIZE);
    await collection.add({
      ids: batch.map((c) => c.id),
      embeddings: batch.map((c) => c.embedding),
      documents: batch.map((c) => c.text),
      metadatas: batch.map((c) => c.metadata),
    });
  }

  logger.info(`Added ${chunks.length} chunks to ChromaDB collection: ${collectionId}`);
};

// Query similar chunks
exports.querySimilar = async (collectionId, queryEmbedding, topK = 5) => {
  const collection = await exports.getOrCreateCollection(collectionId);

  // Asking for more results than the collection holds is an error on some
  // Chroma versions, so cap it at the collection size.
  const count = await collection.count();
  if (count === 0) return [];

  const results = await collection.query({
    queryEmbeddings: [queryEmbedding],
    nResults: Math.min(topK, count),
    include: ['documents', 'metadatas', 'distances'],
  });

  return results.documents[0].map((text, i) => ({
    text: text || '',
    metadata: results.metadatas[0][i],
    score: 1 - results.distances[0][i], // convert cosine distance to similarity
  }));
};

// Delete a collection
exports.deleteCollection = async (collectionId) => {
  const chroma = getClient();
  try {
    await chroma.deleteCollection({ name: collectionId });
    logger.info(`Deleted ChromaDB collection: ${collectionId}`);
  } catch (err) {
    logger.warn(`Could not delete collection ${collectionId}: ${err.message}`);
  }
};
