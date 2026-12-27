// lib/keyword_embeddings.js
// The project's first matching method: keyword clusters plus hashing, with no understanding of meaning.
// Kept only as the baseline that scripts/eval_search.js compares the real model against.

const crypto = require('crypto');

// Carry no meaning about skills, so they should not affect similarity
const STOP_WORDS = new Set(
  'a an and are as at be by for from have in into is it of on or our that the their this to using we will with you your'.split(' ')
);

// Common spellings of the cluster keywords below
const ALIASES = { go: 'golang', postgres: 'postgresql', k8s: 'kubernetes', 'next.js': 'nextjs', js: 'javascript', ts: 'typescript' };

/**
 * Exact match, or a shared stem of at least four letters ("microservice" ~ "microservices").
 * Short words must match exactly, otherwise "a" or "in" would match almost every keyword.
 */
function matchesKeyword(token, key) {
  if (token === key) return true;
  return (key.length >= 4 && token.startsWith(key)) || (token.length >= 4 && key.startsWith(token));
}

/**
 * Generates a normalized 384-dimensional float vector for any given text.
 * Deterministic: known technical keywords share dimensions, other words are hashed.
 */
function keywordEmbedding(text) {
  const DIM = 384;
  const vector = new Float32Array(DIM);

  if (!text || typeof text !== 'string') {
    // Return unit vector along first axis
    vector[0] = 1.0;
    return Array.from(vector);
  }

  const cleanText = text.toLowerCase().replace(/[^a-z0-9+#.\s]/g, ' ');
  const tokens = cleanText
    .split(/\s+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t && !STOP_WORDS.has(t))
    .map((t) => ALIASES[t] || t);

  if (tokens.length === 0) {
    vector[0] = 1.0;
    return Array.from(vector);
  }

  // Domain semantic clusters for realistic similarity grouping
  const semanticClusters = {
    // Backend & Systems
    backend: [0, 48],
    distributed: [1, 49],
    systems: [2, 50],
    golang: [3, 51],
    rust: [4, 52],
    microservices: [5, 53],
    database: [6, 54],
    postgresql: [7, 55],
    redis: [8, 56],
    kafka: [9, 57],
    docker: [10, 58],
    kubernetes: [11, 59],
    cloud: [12, 60],
    aws: [13, 61],
    linux: [14, 62],
    performance: [15, 63],
    // Frontend & Web
    frontend: [64, 128],
    react: [65, 129],
    nextjs: [66, 130],
    typescript: [67, 131],
    javascript: [68, 132],
    css: [69, 133],
    tailwind: [70, 134],
    ui: [71, 135],
    ux: [72, 136],
    web: [73, 137],
    // AI, Data Science & Machine Learning
    ai: [138, 200],
    ml: [139, 201],
    machine: [140, 202],
    learning: [141, 203],
    deep: [142, 204],
    pytorch: [143, 205],
    tensorflow: [144, 206],
    nlp: [145, 207],
    vision: [146, 208],
    embeddings: [147, 209],
    llm: [148, 210],
    transformers: [149, 211],
    python: [150, 212],
    data: [151, 213],
    // Mobile & Hardware / Core
    android: [214, 270],
    ios: [215, 271],
    mobile: [216, 272],
    embedded: [217, 273],
    hardware: [218, 274],
    iot: [219, 275],
    vlsi: [220, 276],
    signals: [221, 277],
    robotics: [222, 278],
  };

  for (const token of tokens) {
    for (const [key, indices] of Object.entries(semanticClusters)) {
      if (matchesKeyword(token, key)) {
        for (const idx of indices) {
          vector[idx % DIM] += 1.8;
          vector[(idx + 17) % DIM] += 1.2;
          vector[(idx + 43) % DIM] += 0.8;
        }
      }
    }

    // Hash pseudo-random dispersion for full-dimensional richness
    const hash = crypto.createHash('sha256').update(token).digest();
    for (let i = 0; i < 16; i++) {
      const idx = (hash[i * 2] * 256 + hash[i * 2 + 1]) % DIM;
      const weight = ((hash[(i * 2 + 5) % 32] % 100) / 100) * 0.5;
      vector[idx] += weight;
    }
  }

  // Compute L2 norm and normalize to unit hypersphere
  let sumSq = 0;
  for (let i = 0; i < DIM; i++) {
    sumSq += vector[i] * vector[i];
  }
  const norm = Math.sqrt(sumSq) || 1.0;
  for (let i = 0; i < DIM; i++) {
    vector[i] = Number((vector[i] / norm).toFixed(6));
  }

  return Array.from(vector);
}

module.exports = { keywordEmbedding };
