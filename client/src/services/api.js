import axios from 'axios';

export const API_BASE_URL = process.env.REACT_APP_API_URL || '/api';

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

// Get a new access token using the httpOnly refresh cookie.
export const refreshAccessToken = async () => {
  const { data } = await api.post('/auth/refresh');
  localStorage.setItem('accessToken', data.accessToken);
  api.defaults.headers.common['Authorization'] = `Bearer ${data.accessToken}`;
  return data.accessToken;
};

// ─── Token refresh interceptor ────────────────────
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) prom.reject(error);
    else prom.resolve(token);
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !originalRequest.url.includes('/auth/login') &&
      !originalRequest.url.includes('/auth/register') &&
      !originalRequest.url.includes('/auth/refresh') &&
      !originalRequest.url.includes('/auth/me')
    ) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          originalRequest.headers['Authorization'] = `Bearer ${token}`;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const accessToken = await refreshAccessToken();
        processQueue(null, accessToken);
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        localStorage.removeItem('accessToken');
        window.location.href = '/auth';
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

// ─── API helpers ──────────────────────────────────
export const authAPI = {
  register: (data) => api.post('/auth/register', data),
  login: (data) => api.post('/auth/login', data),
  logout: () => api.post('/auth/logout'),
  me: () => api.get('/auth/me'),
};

export const documentsAPI = {
  upload: (formData) => api.post('/documents/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  getAll: () => api.get('/documents'),
  getOne: (id) => api.get(`/documents/${id}`),
  getStatus: (id) => api.get(`/documents/${id}/status`),
  remove: (id) => api.delete(`/documents/${id}`),
};

export const chatAPI = {
  createSession: (documentId) => api.post('/chat/sessions', { documentId }),
  getSessions: () => api.get('/chat/sessions'),
  getSession: (id) => api.get(`/chat/sessions/${id}`),
  deleteSession: (id) => api.delete(`/chat/sessions/${id}`),
};

// ─── Streaming chat (Server-Sent Events over POST) ─
// axios can't stream a response body in the browser, so this uses fetch.
// onToken receives the answer text so far. Resolves with { answer, sources }.
export async function askQuestionStream(sessionId, question, onToken) {
  const send = (token) =>
    fetch(`${API_BASE_URL}/chat/sessions/${sessionId}/ask`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ question }),
    });

  let response = await send(localStorage.getItem('accessToken'));

  // The access token lasts 15 minutes: refresh it once and retry.
  if (response.status === 401) {
    response = await send(await refreshAccessToken());
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      message = (await response.json()).message || message;
    } catch {
      // response wasn't JSON; keep the status message
    }
    throw new Error(message);
  }

  let answer = '';
  let sources = [];

  const handleEvent = (raw) => {
    let event = 'message';
    const dataLines = [];
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) return;

    const data = JSON.parse(dataLines.join('\n'));
    if (event === 'token') {
      answer += data.token;
      if (onToken) onToken(answer);
    } else if (event === 'done') {
      answer = data.answer ?? answer;
      sources = data.sources || [];
    } else if (event === 'error') {
      throw new Error(data.message || 'The server could not answer the question');
    }
  };

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  // Network chunks can split an event anywhere, so buffer until a blank line ends it.
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      handleEvent(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
    }
  }
  if (buffer.trim()) handleEvent(buffer);

  return { answer, sources };
}
