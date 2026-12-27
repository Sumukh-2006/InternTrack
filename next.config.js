// The embedding model runs only in these routes, so only they carry its files (about 70 MB)
const MODEL_ROUTES = [
  '/api/auth/register',
  '/api/recruiter/postings',
  '/api/student/postings',
  '/api/student/profile',
  '/api/student/resume',
];
const ONNX = './node_modules/onnxruntime-node';
const RUNTIME = `${ONNX}/bin/napi-v6`;
const COMMON = './node_modules/onnxruntime-common/dist/cjs';
const MODEL_FILES = [
  './models/**/*',
  `${ONNX}/package.json`,
  `${ONNX}/dist/**/*.js`,
  `${RUNTIME}/linux/x64/*`,
  `${COMMON}/**/*.js`,
  `${COMMON}/package.json`, // marks these files as CommonJS
];

/** @type {import('next').NextConfig} */
module.exports = {
  serverExternalPackages: ['@huggingface/transformers', 'onnxruntime-node', 'sharp'],
  // The model library loads its engine indirectly, so Next.js cannot find these files by itself
  outputFileTracingIncludes: Object.fromEntries(MODEL_ROUTES.map((route) => [route, MODEL_FILES])),
  // Vercel runs Linux on x64
  outputFileTracingExcludes: {
    '*': [`${RUNTIME}/darwin/**`, `${RUNTIME}/win32/**`, `${RUNTIME}/linux/arm64/**`, './node_modules/onnxruntime-web/**'],
  },
};
