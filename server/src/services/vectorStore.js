// Chooses where document embeddings are stored and searched.
//
//   VECTOR_STORE=mongo   MongoDB (default): no extra service, survives restarts
//   VECTOR_STORE=chroma  ChromaDB: CHROMA_API_KEY for Chroma Cloud, otherwise
//                        the self-hosted server at CHROMA_URL (docker-compose)
//
// Without VECTOR_STORE, CHROMA_API_KEY selects Chroma Cloud; anything else
// uses MongoDB.
const STORES = {
  mongo: () => require('./mongoVector.service'),
  chroma: () => require('./chroma.service'),
};

const storeName = () => {
  const configured = (process.env.VECTOR_STORE || '').trim().toLowerCase();
  if (configured) return configured;
  return process.env.CHROMA_API_KEY ? 'chroma' : 'mongo';
};

const store = () => {
  const name = storeName();
  if (!STORES[name]) {
    throw new Error(`Unknown VECTOR_STORE "${name}". Use "mongo" or "chroma".`);
  }
  return STORES[name]();
};

module.exports = {
  storeName,
  addEmbeddings: (...args) => store().addEmbeddings(...args),
  querySimilar: (...args) => store().querySimilar(...args),
  deleteCollection: (...args) => store().deleteCollection(...args),
};
