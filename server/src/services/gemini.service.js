const { GoogleGenAI } = require('@google/genai');

// Model names are configurable so a future Google retirement only needs an
// env change, not a code change.
const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || 'gemini-3.5-flash-lite';
const EMBED_MODEL = process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001';
const EMBED_DIMENSIONS = Number(process.env.GEMINI_EMBED_DIMENSIONS) || 768;

let ai = null;

// Created lazily so the server (and tests) can start without GEMINI_API_KEY.
const getAI = () => {
  if (!ai) {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY is not set');
    }
    ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return ai;
};

module.exports = { getAI, CHAT_MODEL, EMBED_MODEL, EMBED_DIMENSIONS };
