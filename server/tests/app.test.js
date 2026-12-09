// These tests need no database or API keys: importing the app must not
// connect to MongoDB or start listening.
const request = require('supertest');
const app = require('../src/index');

describe('App', () => {
  it('responds to the health check', async () => {
    const res = await request(app).get('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('OK');
  });

  it('returns 404 JSON for unknown routes', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.statusCode).toBe(404);
  });

  it('does not serve uploaded files publicly', async () => {
    const res = await request(app).get('/uploads/anything.pdf');
    expect(res.statusCode).toBe(404);
  });

  it('requires a login for documents', async () => {
    const res = await request(app).get('/api/documents');
    expect(res.statusCode).toBe(401);
  });
});
