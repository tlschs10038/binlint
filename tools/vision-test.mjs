/**
 * Vision smoke test. Loads CLIP from a local copy of the model (the sandbox
 * cannot reach the Hub) and prints the ranked candidates for the test photos.
 *
 *   node tools/vision-test.mjs [--remote] [files...]
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from '/workspace/.tools/node_modules/puppeteer/lib/esm/puppeteer/puppeteer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const PORT = 8098;
const BASE = `http://localhost:${PORT}`;
const remote = process.argv.includes('--remote');

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const images = args.length
  ? args
  : [
      '.testdata/bottle_1.jpg',
      '.testdata/pizza_0.jpg',
      '.testdata/coffee_1.jpg',
      '.testdata/can_0.jpg',
      '.testdata/battery_0.jpg',
    ];

const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(PORT), root], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));

const browser = await puppeteer.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[page]', m.text());
});
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded' });

const started = Date.now();
const result = await page.evaluate(
  async ({ list, remote }) => {
    const { env } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3');
    if (!remote) {
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = '/.testdata/models/';
    }
    const vision = await import('./src/vision.js');
    const t0 = performance.now();
    await vision.loadModels(() => {});
    const loadMs = Math.round(performance.now() - t0);
    const rows = [];
    for (const file of list) {
      const t1 = performance.now();
      const out = await vision.identify(new URL(file, location.href).href, { topK: 3 });
      rows.push({ file, ms: Math.round(performance.now() - t1), ...out });
    }
    return { loadMs, rows };
  },
  { list: images, remote }
);

console.log('total ms', Date.now() - started, '| model load ms', result.loadMs);
for (const row of result.rows) {
  console.log(`\n${row.file}  (${row.ms}ms)  confident=${row.confident}`);
  row.candidates.forEach((c) => console.log(`   ${(c.score * 100).toFixed(1).padStart(5)}%  ${c.itemId}`));
}

await browser.close();
server.kill();
