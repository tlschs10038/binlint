/**
 * Build and verify the prompt embeddings.
 *
 * The prompt bank never changes at runtime, so its text embeddings are computed
 * once and committed to the repo (src/prompt-embeddings.json). The browser then
 * downloads only the vision branch of CLIP instead of both halves — a third of
 * the bytes — and a scan starts without waiting for a text encoder.
 *
 * Run with a local copy of the model (offline):
 *   node tools/embed-prompts.mjs --write
 * or against the Hub (needs network in the browser):
 *   node tools/embed-prompts.mjs --write --remote
 */
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from '/workspace/.tools/node_modules/puppeteer/lib/esm/puppeteer/puppeteer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const PORT = 8097;
const BASE = `http://localhost:${PORT}`;
const write = process.argv.includes('--write');
const remote = process.argv.includes('--remote');

const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(PORT), root], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));

const browser = await puppeteer.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded' });

const result = await page.evaluate(async ({ remote }) => {
  const { env, CLIPTextModelWithProjection, AutoTokenizer } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3');
  const { PROMPTS } = await import('./src/vision.js');

  if (!remote) {
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.localModelPath = '/.testdata/models/';
  }

  const tokenizer = await AutoTokenizer.from_pretrained('clip-vit-base-patch32');
  const model = await CLIPTextModelWithProjection.from_pretrained('clip-vit-base-patch32', { dtype: 'q8' });
  const inputs = tokenizer(PROMPTS.map((p) => p.text), { padding: true, truncation: true });
  const output = await model(inputs);
  const features = output.text_embeds || output.logits || Object.values(output)[0];

  const dims = features.dims;
  const data = Array.from(features.data);
  const vectors = [];
  for (let r = 0; r < dims[0]; r += 1) {
    const row = data.slice(r * dims[1], (r + 1) * dims[1]);
    const norm = Math.sqrt(row.reduce((a, v) => a + v * v, 0)) || 1;
    vectors.push(row.map((v) => Number((v / norm).toFixed(6))));
  }
  return { dims, vectors, prompts: PROMPTS };
}, { remote });

console.log('shape', result.dims, 'vectors', result.vectors.length);

if (write) {
  const payload = {
    model: 'Xenova/clip-vit-base-patch32',
    quantisation: 'q8',
    dims: result.dims,
    builtAt: new Date().toISOString().slice(0, 10),
    prompts: result.prompts,
    vectors: result.vectors,
  };
  await writeFile(path.join(root, 'src', 'prompt-embeddings.json'), JSON.stringify(payload));
  console.log('wrote src/prompt-embeddings.json');
}

await browser.close();
server.kill();
