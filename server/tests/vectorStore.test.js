// Unit tests for the vector store selector and the MongoDB store's ranking.
// No database needed.
const { rankBySimilarity } = require('../src/services/mongoVector.service');
const vectorStore = require('../src/services/vectorStore');

describe('rankBySimilarity', () => {
  const chunks = [
    { text: 'east', embedding: [1, 0], metadata: { chunkIndex: 0 } },
    { text: 'north', embedding: [0, 1], metadata: { chunkIndex: 1 } },
    { text: 'north-east', embedding: [1, 1], metadata: { chunkIndex: 2 } },
    { text: 'west', embedding: [-1, 0], metadata: { chunkIndex: 3 } },
  ];

  it('orders chunks by cosine similarity, best first', () => {
    const ranked = rankBySimilarity(chunks, [1, 0.1], 4);
    expect(ranked.map((r) => r.text)).toEqual(['east', 'north-east', 'north', 'west']);
  });

  it('scores identical direction as 1 and opposite as -1, ignoring length', () => {
    const ranked = rankBySimilarity(chunks, [5, 0], 4);
    expect(ranked[0]).toEqual({ text: 'east', metadata: { chunkIndex: 0 }, score: 1 });
    expect(ranked[3].text).toBe('west');
    expect(ranked[3].score).toBeCloseTo(-1);
  });

  it('returns at most topK results', () => {
    expect(rankBySimilarity(chunks, [1, 0], 2)).toHaveLength(2);
  });

  it('skips chunks with a different dimension or a zero vector', () => {
    const odd = [
      { text: 'bad-dim', embedding: [1, 0, 0] },
      { text: 'zero', embedding: [0, 0] },
      { text: 'ok', embedding: [0, 1] },
    ];
    expect(rankBySimilarity(odd, [0, 1], 5).map((r) => r.text)).toEqual(['ok']);
  });

  it('returns nothing for a zero query vector', () => {
    expect(rankBySimilarity(chunks, [0, 0], 5)).toEqual([]);
  });
});

describe('vectorStore selection', () => {
  const saved = {};
  beforeEach(() => {
    ['VECTOR_STORE', 'CHROMA_API_KEY'].forEach((k) => {
      saved[k] = process.env[k];
      delete process.env[k];
    });
  });
  afterEach(() => {
    Object.entries(saved).forEach(([k, v]) => {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    });
  });

  it('defaults to MongoDB', () => {
    expect(vectorStore.storeName()).toBe('mongo');
  });

  it('uses Chroma when CHROMA_API_KEY is set and VECTOR_STORE is not', () => {
    process.env.CHROMA_API_KEY = 'ck-test';
    expect(vectorStore.storeName()).toBe('chroma');
  });

  it('lets VECTOR_STORE override, case-insensitively', () => {
    process.env.CHROMA_API_KEY = 'ck-test';
    process.env.VECTOR_STORE = ' Mongo ';
    expect(vectorStore.storeName()).toBe('mongo');
  });

  it('rejects an unknown store', async () => {
    process.env.VECTOR_STORE = 'pinecone';
    expect(() => vectorStore.querySimilar('c', [1], 1)).toThrow('Unknown VECTOR_STORE "pinecone"');
  });
});
