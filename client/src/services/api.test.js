import { TextDecoder, TextEncoder } from 'util';
import { api, askQuestionStream } from './api';

global.TextDecoder = TextDecoder;

// A fetch Response whose body arrives in the given string pieces.
function streamResponse(pieces, status = 200) {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    ok: status >= 200 && status < 300,
    status,
    body: {
      getReader: () => ({
        read: async () =>
          i < pieces.length
            ? { value: encoder.encode(pieces[i++]), done: false }
            : { value: undefined, done: true },
      }),
    },
    json: async () => JSON.parse(pieces.join('')),
  };
}

const sse = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

beforeEach(() => {
  localStorage.setItem('accessToken', 'old-token');
  global.fetch = jest.fn();
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('joins tokens even when events are split across network chunks', async () => {
  const body =
    sse('token', { token: 'Hel' }) +
    sse('token', { token: 'lo' }) +
    sse('done', { answer: 'Hello', sources: [{ chunkIndex: 0, text: 'x', score: 0.9 }] });
  // Split at awkward places: mid-JSON and between the two newlines.
  const pieces = [body.slice(0, 17), body.slice(17, 40), body.slice(40, 41), body.slice(41)];
  global.fetch.mockResolvedValue(streamResponse(pieces));

  const seen = [];
  const result = await askQuestionStream('s1', 'hi?', (text) => seen.push(text));

  expect(seen).toEqual(['Hel', 'Hello']);
  expect(result).toEqual({ answer: 'Hello', sources: [{ chunkIndex: 0, text: 'x', score: 0.9 }] });
  expect(global.fetch.mock.calls[0][0]).toBe('/api/chat/sessions/s1/ask');
  expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer old-token');
});

test('throws the server error message from an error event', async () => {
  global.fetch.mockResolvedValue(streamResponse([sse('error', { message: 'Gemini quota exceeded' })]));
  await expect(askQuestionStream('s1', 'hi?')).rejects.toThrow('Gemini quota exceeded');
});

test('throws the JSON message for a non-OK response', async () => {
  global.fetch.mockResolvedValue(streamResponse([JSON.stringify({ message: 'Document not ready' })], 400));
  await expect(askQuestionStream('s1', 'hi?')).rejects.toThrow('Document not ready');
});

test('refreshes an expired token once and retries', async () => {
  jest.spyOn(api, 'post').mockResolvedValue({ data: { accessToken: 'new-token' } });
  global.fetch
    .mockResolvedValueOnce(streamResponse([JSON.stringify({ message: 'Token expired' })], 401))
    .mockResolvedValueOnce(streamResponse([sse('done', { answer: 'ok', sources: [] })]));

  const result = await askQuestionStream('s1', 'hi?');

  expect(api.post).toHaveBeenCalledWith('/auth/refresh');
  expect(global.fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer new-token');
  expect(localStorage.getItem('accessToken')).toBe('new-token');
  expect(result.answer).toBe('ok');
});
