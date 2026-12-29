// scripts/build_orb.js   (npm run orb:build)
// Works out the home page globe: where each sample role sits, and which roles are closest in meaning.
// Uses the app's own embedding model and needs no database. Run it again after changing the sample postings.
const fs = require('fs');
const path = require('path');
const { generateEmbedding, postingText, cosineSimilarity } = require('../lib/embeddings');
const postings = require('./data/postings');

const MIN_SIMILARITY = 0.2; // same cut-off as lib/search.js, which this script does not load because it opens a database

const OUT = path.join(__dirname, '../components/meaning_orb_data.json');
const SEARCHES = [
  'building a chatbot',
  'stopping hackers',
  'I want to make video games',
  'helping disabled people use websites',
  'teaching computers to recognise what is in a picture',
  'low level programming on tiny chips',
  'understanding human speech',
  'making programming languages run faster',
];
const MIN_GAP = 0.5; // radians between two dots, so they stay easy to tap and no side of the globe is empty

const round = (n, d) => Number(n.toFixed(d));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

// Moves point a along the sphere, towards (step > 0) or away from (step < 0) point b.
function move(a, b, step) {
  const d = dot(a, b);
  const t = unit([b[0] - a[0] * d, b[1] - a[1] * d, b[2] - a[2] * d]);
  return unit(a.map((x, i) => x + t[i] * step));
}

const nearest = (vector, vectors, skip = -1) => vectors
  .map((v, i) => [i, round(cosineSimilarity(vector, v), 2)])
  .filter(([i, sim]) => i !== skip && sim >= MIN_SIMILARITY)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 3);

async function main() {
  const vectors = [];
  for (const p of postings) {
    vectors.push(await generateEmbedding(postingText({ ...p, skills: p.skills.map((s) => s.name).sort() })));
  }

  // The more alike two roles are, the smaller the angle wanted between them. The angles are
  // shared out as they are between points spread evenly on a ball, so the whole globe is used.
  const pairs = [];
  for (let i = 0; i < vectors.length; i++) {
    for (let j = i + 1; j < vectors.length; j++) pairs.push({ i, j, sim: cosineSimilarity(vectors[i], vectors[j]) });
  }
  pairs.sort((a, b) => b.sim - a.sim).forEach((p, rank) => { p.want = Math.acos(1 - (2 * (rank + 0.5)) / pairs.length); });

  // Start evenly spread (always the same way), then pull and push pairs until the angles fit.
  const at = vectors.map((_, i) => {
    const y = 1 - (2 * (i + 0.5)) / vectors.length;
    const r = Math.sqrt(1 - y * y);
    return [r * Math.cos(i * 2.39996), y, r * Math.sin(i * 2.39996)];
  });
  for (let pass = 0; pass < 1500; pass++) {
    const rate = 0.012 * (1 - pass / 1500) + 0.0005;
    for (const { i, j, want } of pairs) {
      const have = angle(at[i], at[j]);
      const weight = have < MIN_GAP ? 40 : 1 / Math.max(want, MIN_GAP) ** 2;
      const step = rate * weight * (have - Math.max(want, MIN_GAP)) * 0.5;
      const a = at[i];
      at[i] = move(at[i], at[j], step);
      at[j] = move(at[j], a, step);
    }
  }

  // Last, only push apart dots that are still too close to tap.
  for (let pass = 0; pass < 1500; pass++) {
    for (const { i, j } of pairs) {
      if (angle(at[i], at[j]) >= MIN_GAP) continue;
      const a = at[i];
      at[i] = move(at[i], at[j], -0.01);
      at[j] = move(at[j], a, -0.01);
    }
  }

  const searches = [];
  for (const text of SEARCHES) {
    const near = nearest(await generateEmbedding(text), vectors);
    let pos = unit([0, 1, 2].map((k) => near.reduce((sum, [i, sim]) => sum + at[i][k] * sim * sim, 0)));
    for (let n = 0; n < 300; n++) {
      for (const other of at) if (angle(pos, other) < 0.27) pos = move(pos, other, -0.02);
    }
    searches.push({ text, at: pos.map((x) => round(x, 3)), near });
  }

  const roles = postings.map((p, i) => ({
    title: p.title, company: p.company, at: at[i].map((x) => round(x, 3)), near: nearest(vectors[i], vectors, i),
  }));
  fs.writeFileSync(OUT, `${JSON.stringify({ roles, searches })}\n`);

  for (const s of searches) console.log(`"${s.text}" -> ${s.near.map(([i, sim]) => `${roles[i].title} ${sim}`).join(' | ')}`);
  const gaps = pairs.map(({ i, j }) => angle(at[i], at[j]));
  const closest = (i) => pairs.filter((p) => p.i === i || p.j === i).sort((a, b) => angle(at[a.i], at[a.j]) - angle(at[b.i], at[b.j])).slice(0, 3).map((p) => (p.i === i ? p.j : p.i));
  const kept = roles.reduce((n, r, i) => n + r.near.filter(([j]) => closest(i).includes(j)).length, 0);
  console.log(`${roles.length} roles, smallest gap ${Math.min(...gaps).toFixed(2)} rad, ${kept} of ${roles.reduce((n, r) => n + r.near.length, 0)} closest roles are also closest on the globe`);
}

main().catch((err) => { console.error(err); process.exit(1); });
