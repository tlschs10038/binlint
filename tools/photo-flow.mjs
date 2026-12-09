/**
 * Photo flow: drives the real UI with a real photo through a file input, so the
 * screenshots are of the product doing its job, not of a mock.
 *
 *   node tools/photo-flow.mjs .testdata/bottle_1.jpg shots/photo
 */
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from '/workspace/.tools/node_modules/puppeteer/lib/esm/puppeteer/puppeteer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const PORT = 8096;
const BASE = `http://localhost:${PORT}`;

const photo = process.argv[2] || '.testdata/bottle_1.jpg';
const prefix = process.argv[3] || 'shots/photo';
const outDir = path.join(root, path.dirname(prefix));
const baseName = path.basename(prefix);
await mkdir(outDir, { recursive: true });

const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(PORT), root], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));

const browser = await puppeteer.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

await page.goto(`${BASE}/index.html`, { waitUntil: 'networkidle0' });
await page.evaluate(() => {
  localStorage.setItem('binlint.pack', 'seoul');
});
await page.reload({ waitUntil: 'networkidle0' });

// Use the local model copy so the sandbox does not need the Hub. This has to
// happen after the reload, because the module instance is replaced with it.
await page.evaluate(async () => {
  const { env } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = '/.testdata/models/';
});

page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console]', m.text());
});

const input = await page.$('input[data-role="photo"]:not([capture])');
await input.uploadFile(path.join(root, photo));

await page.waitForFunction(() => document.querySelector('.verdict') !== null, { timeout: 120000 });
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: path.join(outDir, `${baseName}-result.png`), fullPage: true });
console.log('shot', `${prefix}-result.png`);

await browser.close();
server.kill();
