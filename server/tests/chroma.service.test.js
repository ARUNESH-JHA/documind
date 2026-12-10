// Checks which Chroma client and collection settings are used for a
// self-hosted server vs Chroma Cloud. The chromadb library is mocked,
// so no Chroma server is needed.
const mockGetOrCreateCollection = jest.fn().mockResolvedValue({});
const mockChromaClient = jest.fn(() => ({ getOrCreateCollection: mockGetOrCreateCollection }));
const mockCloudClient = jest.fn(() => ({ getOrCreateCollection: mockGetOrCreateCollection }));

jest.mock('chromadb', () => ({
  ChromaClient: mockChromaClient,
  CloudClient: mockCloudClient,
}));

const chroma = require('../src/services/chroma.service');

const ENV_KEYS = ['CHROMA_URL', 'CHROMA_API_KEY', 'CHROMA_TENANT', 'CHROMA_DATABASE'];
const savedEnv = {};

beforeEach(() => {
  ENV_KEYS.forEach((k) => {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  });
  jest.clearAllMocks();
  chroma._resetClient();
});

afterEach(() => {
  ENV_KEYS.forEach((k) => {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  });
});

describe('chroma.service client selection', () => {
  it('uses a self-hosted server from CHROMA_URL with HNSW cosine', async () => {
    process.env.CHROMA_URL = 'https://documind-chroma.example.com';

    await chroma.getOrCreateCollection('doc_a');

    expect(mockCloudClient).not.toHaveBeenCalled();
    expect(mockChromaClient).toHaveBeenCalledWith({
      host: 'documind-chroma.example.com',
      port: 443,
      ssl: true,
    });
    expect(mockGetOrCreateCollection).toHaveBeenCalledWith({
      name: 'doc_a',
      configuration: { hnsw: { space: 'cosine' } },
      embeddingFunction: null,
    });
  });

  it('defaults to localhost:8000 without CHROMA_URL', async () => {
    await chroma.getOrCreateCollection('doc_b');

    expect(mockChromaClient).toHaveBeenCalledWith({ host: 'localhost', port: 8000, ssl: false });
  });

  it('uses Chroma Cloud with SPANN cosine when CHROMA_API_KEY is set', async () => {
    process.env.CHROMA_URL = 'http://should-be-ignored:8000';
    process.env.CHROMA_API_KEY = 'ck-test';
    process.env.CHROMA_TENANT = 'tenant-1';
    process.env.CHROMA_DATABASE = 'documind';

    await chroma.getOrCreateCollection('doc_c');

    expect(mockChromaClient).not.toHaveBeenCalled();
    expect(mockCloudClient).toHaveBeenCalledWith({
      apiKey: 'ck-test',
      tenant: 'tenant-1',
      database: 'documind',
    });
    expect(mockGetOrCreateCollection).toHaveBeenCalledWith({
      name: 'doc_c',
      configuration: { spann: { space: 'cosine' } },
      embeddingFunction: null,
    });
  });

  it('leaves tenant and database for Chroma Cloud to resolve when unset', async () => {
    process.env.CHROMA_API_KEY = 'ck-test';

    await chroma.getOrCreateCollection('doc_d');

    expect(mockCloudClient).toHaveBeenCalledWith({
      apiKey: 'ck-test',
      tenant: undefined,
      database: undefined,
    });
  });
});
