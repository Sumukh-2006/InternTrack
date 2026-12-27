// lib/embeddings.js
// Turns text into 384-number vectors with all-MiniLM-L6-v2, a pretrained sentence embedding model.
// It runs inside this process (ONNX, 8-bit weights); no text is sent to another service.
const path = require('path');

const MODEL = 'all-MiniLM-L6-v2';
const MODEL_DIR = process.env.EMBEDDING_MODEL_DIR || path.join(process.cwd(), 'models');

let extractor; // shared promise, so the model is loaded once per process

function loadModel() {
  if (!extractor) {
    extractor = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowRemoteModels = false; // only the checksummed files from scripts/download_model.js
      env.localModelPath = MODEL_DIR;
      return pipeline('feature-extraction', MODEL, { dtype: 'q8' });
    })().catch((err) => {
      extractor = undefined; // allow the next request to try again
      throw Object.assign(new Error('The matching model could not be loaded. Run: npm run model:download'), { status: 503, cause: err });
    });
  }
  return extractor;
}

/**
 * Returns a unit-length 384-number vector, or null when there is no text to describe.
 * The model reads roughly the first 200 words, so put the most important text first.
 */
async function generateEmbedding(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const extract = await loadModel();
  const output = await extract(text.trim(), { pooling: 'mean', normalize: true });
  return Array.from(output.data);
}

/** Text describing a student. Names are left out: they say nothing about fit and could bias matches. */
function studentText({ about, skills = [] }) {
  return [skills.length > 0 && `Skills: ${skills.join(', ')}.`, about].filter(Boolean).join(' ');
}

/** Text describing a posting. */
function postingText({ title, description, skills = [] }) {
  return [`${title}.`, skills.length > 0 && `Skills: ${skills.join(', ')}.`, description].filter(Boolean).join(' ');
}

/** Formats a vector for pgvector: '[0.123,0.456]'. */
function vectorToSql(vec) {
  return vec && `[${vec.join(',')}]`;
}

/** Cosine similarity of two vectors: 1 = same direction, 0 = unrelated. */
function cosineSimilarity(a, b) {
  if (a.length !== b.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

module.exports = { generateEmbedding, studentText, postingText, vectorToSql, cosineSimilarity };
