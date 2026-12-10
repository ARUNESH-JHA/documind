// Runs the MongoDB vector store against a real MongoDB.
// CI provides one through MONGO_URI_TEST; without it these tests are skipped.
const mongoose = require('mongoose');
const mongoVector = require('../src/services/mongoVector.service');
const Chunk = require('../src/models/Chunk.model');

const describeWithMongo = process.env.MONGO_URI_TEST ? describe : describe.skip;

describeWithMongo('MongoDB vector store (integration)', () => {
  beforeAll(async () => {
    await mongoose.connect(process.env.MONGO_URI_TEST);
    await Chunk.init(); // build the unique index before the tests rely on it
  });

  afterAll(async () => {
    await Chunk.deleteMany({ collectionId: /^test_vec_/ });
    await mongoose.connection.close();
  });

  const chunk = (i, embedding) => ({
    id: `test_vec_a_chunk_${i}`,
    text: `chunk ${i}`,
    embedding,
    metadata: { chunkIndex: i, documentId: 'doc-a' },
  });

  it('stores chunks and returns the most similar first', async () => {
    await mongoVector.addEmbeddings('test_vec_a', [
      chunk(0, [1, 0, 0]),
      chunk(1, [0, 1, 0]),
      chunk(2, [0.9, 0.1, 0]),
    ]);

    const results = await mongoVector.querySimilar('test_vec_a', [1, 0, 0], 2);

    expect(results.map((r) => r.text)).toEqual(['chunk 0', 'chunk 2']);
    expect(results[0].score).toBeCloseTo(1);
    expect(results[0].metadata).toEqual({ chunkIndex: 0, documentId: 'doc-a' });
  });

  it('does not duplicate chunks when a document is processed again', async () => {
    await mongoVector.addEmbeddings('test_vec_a', [chunk(0, [1, 0, 0])]);
    expect(await Chunk.countDocuments({ collectionId: 'test_vec_a' })).toBe(3);
  });

  it("only searches the given document's chunks", async () => {
    await mongoVector.addEmbeddings('test_vec_b', [
      { id: 'test_vec_b_chunk_0', text: 'other doc', embedding: [1, 0, 0], metadata: {} },
    ]);
    const results = await mongoVector.querySimilar('test_vec_a', [1, 0, 0], 10);
    expect(results.map((r) => r.text)).not.toContain('other doc');
  });

  it('deletes all chunks of a document', async () => {
    await mongoVector.deleteCollection('test_vec_a');
    expect(await Chunk.countDocuments({ collectionId: 'test_vec_a' })).toBe(0);
    expect(await mongoVector.querySimilar('test_vec_a', [1, 0, 0], 5)).toEqual([]);
  });
});
