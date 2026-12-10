const fs = require('fs');
const pdfParse = require('pdf-parse');
const Document = require('../models/Document.model');
const vectorStore = require('./vectorStore');
const { getAI, EMBED_MODEL, EMBED_DIMENSIONS } = require('./gemini.service');
const logger = require('../utils/logger');

// Texts per embedContent request (the Gemini API accepts up to 100)
const EMBED_BATCH_SIZE = 50;

// ─── Text Chunking ────────────────────────────────
// Split text into overlapping chunks of ~512 tokens (approx 4 chars/token)
const chunkText = (text, chunkSize = 2000, overlap = 200) => {
  const chunks = [];
  let start = 0;

  while (start < text.length) {
    const end = Math.min(start + chunkSize, text.length);
    chunks.push({
      text: text.slice(start, end),
      startChar: start,
      endChar: end,
    });
    start += chunkSize - overlap;
  }

  return chunks;
};

// ─── Extract Text from File ───────────────────────
const extractText = async (filePath, fileType) => {
  if (fileType === 'pdf') {
    const buffer = fs.readFileSync(filePath);
    const data = await pdfParse(buffer);
    return { text: data.text, pageCount: data.numpages };
  }

  if (fileType === 'txt') {
    const text = fs.readFileSync(filePath, 'utf-8');
    return { text, pageCount: 1 };
  }

  throw new Error(`Unsupported file type: ${fileType}`);
};

// ─── Generate Embeddings via Gemini ──────────────
// taskType: 'RETRIEVAL_DOCUMENT' for document chunks, 'RETRIEVAL_QUERY' for questions.
// Batches are sent one at a time (one request each) to stay within free-tier rate limits.
const embedTexts = async (texts, taskType = 'RETRIEVAL_DOCUMENT') => {
  const ai = getAI();
  const embeddings = [];
  const totalBatches = Math.ceil(texts.length / EMBED_BATCH_SIZE);

  for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
    const response = await ai.models.embedContent({
      model: EMBED_MODEL,
      contents: batch,
      config: { taskType, outputDimensionality: EMBED_DIMENSIONS },
    });

    if (!response.embeddings || response.embeddings.length !== batch.length) {
      throw new Error('Gemini returned an unexpected number of embeddings');
    }
    embeddings.push(...response.embeddings.map((e) => e.values));
    logger.info(`Embedded batch ${i / EMBED_BATCH_SIZE + 1}/${totalBatches}`);
  }

  return embeddings;
};

// ─── Main Processing Pipeline ─────────────────────
exports.processDocument = async (doc) => {
  try {
    // 1. PARSING
    await Document.findByIdAndUpdate(doc._id, { status: 'PARSING' });
    logger.info(`[${doc._id}] Parsing ${doc.originalName}...`);

    const { text, pageCount } = await extractText(doc.filePath, doc.fileType);

    // Scanned (image-only) PDFs have no text layer to search.
    if (!text || !text.trim()) {
      throw new Error('No text could be extracted. Scanned or image-only PDFs are not supported.');
    }

    // 2. CHUNKING
    await Document.findByIdAndUpdate(doc._id, { status: 'CHUNKING', pageCount });
    logger.info(`[${doc._id}] Chunking text (${text.length} chars)...`);

    const rawChunks = chunkText(text);
    logger.info(`[${doc._id}] Created ${rawChunks.length} chunks`);

    // 3. EMBEDDING
    await Document.findByIdAndUpdate(doc._id, { status: 'EMBEDDING' });

    const embeddings = await embedTexts(rawChunks.map((c) => c.text));

    const chunks = rawChunks.map((chunk, i) => ({
      id: `${doc.chromaCollectionId}_chunk_${i}`,
      text: chunk.text,
      embedding: embeddings[i],
      metadata: {
        chunkIndex: i,
        startChar: chunk.startChar,
        endChar: chunk.endChar,
        documentId: doc._id.toString(),
      },
    }));

    // 4. Store in the vector store (MongoDB or ChromaDB)
    await vectorStore.addEmbeddings(doc.chromaCollectionId, chunks);

    // 5. READY
    await Document.findByIdAndUpdate(doc._id, {
      status: 'READY',
      chunkCount: chunks.length,
      pageCount,
    });

    logger.info(`[${doc._id}] ✅ Document ready with ${chunks.length} chunks`);
  } catch (error) {
    logger.error(`[${doc._id}] ❌ Processing failed: ${error.message}`);
    await Document.findByIdAndUpdate(doc._id, {
      status: 'FAILED',
      errorMessage: error.message,
    });
    throw error;
  }
};

// ─── Export for use in RAG ────────────────────────
exports.embedTexts = embedTexts;
exports.chunkText = chunkText;
