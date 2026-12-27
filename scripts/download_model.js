// scripts/download_model.js
// Downloads the embedding model (23 MB, Apache 2.0) into models/. Runs after `npm install`.
// The revision is pinned and every file is checked, so all machines get exactly the same model.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SOURCE = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9';
const TARGET = path.resolve(__dirname, '../models/all-MiniLM-L6-v2');
const FILES = {
  'config.json': '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
  'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
};

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

async function fetchFile(name) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${SOURCE}/${name}`, { signal: AbortSignal.timeout(120000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt === 3) throw new Error(`Could not download ${name}: ${err.message}`);
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}

async function ensureFile([name, expected]) {
  const file = path.join(TARGET, name);
  if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === expected) return false;
  const data = await fetchFile(name);
  if (sha256(data) !== expected) throw new Error(`${name} does not match its expected checksum`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, data);
  fs.renameSync(`${file}.part`, file);
  return true;
}

Promise.all(Object.entries(FILES).map(ensureFile))
  .then((changed) => console.log(changed.some(Boolean) ? 'Embedding model downloaded.' : 'Embedding model is ready.'))
  .catch((err) => { console.error(err.message); process.exitCode = 1; });
