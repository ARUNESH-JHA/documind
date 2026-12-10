const mongoose = require('mongoose');

// One embedded text chunk of a document, used by the MongoDB vector store.
const chunkSchema = new mongoose.Schema({
  // Same value as Document.chromaCollectionId: groups a document's chunks.
  collectionId: {
    type: String,
    required: true,
  },
  chunkId: {
    type: String,
    required: true,
  },
  text: {
    type: String,
    default: '',
  },
  embedding: {
    type: [Number],
    required: true,
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
});

// Lookups are always by document; the pair also makes re-processing idempotent.
chunkSchema.index({ collectionId: 1, chunkId: 1 }, { unique: true });

module.exports = mongoose.model('Chunk', chunkSchema);
