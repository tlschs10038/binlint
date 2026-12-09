/**
 * Screenshot harness. Boots a static server, drives the app with a scenario,
 * and writes PNGs to ./shots for visual review.
 *
 *   node tools/shot.mjs check
 *   node tools/shot.mjs flow
 *   node tools/shot.mjs full
 */
import { mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from '/workspace/.tools/node_modules/puppeteer/lib/esm/puppeteer/puppeteer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const shots = path.join(root, 'shots');
const PORT = 8099;
const BASE = `http://localhost:${PORT}`;

const scenario = process.argv[2] || 'check';

const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), String(PORT), root], {
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 600));
await mkdir(shots, { recursive: true });

const browser = await puppeteer.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-features=SharedArrayBuffer'],
});

const page = await browser.newPage();
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('[console.error]', msg.text());
});
page.on('pageerror', (err) => console.log('[pageerror]', err.message));

async function shot(name, fullPage = false) {
  const file = path.join(shots, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  console.log('shot', file);
}

async function mobile() {
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
}

async function desktop() {
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
}

await mobile();
await page.goto(`${BASE}/index.html`, { waitUntil: 'networkidle0' });

await new Promise((r) => setTimeout(r, 700));

if (scenario === 'check') {
  await shot('01-check-empty');
  await desktop();
  await new Promise((r) => setTimeout(r, 300));
  await shot('02-check-desktop');
}

if (scenario === 'flow') {
  await page.type('#item-search', 'pizza');
  await new Promise((r) => setTimeout(r, 300));
  await shot('03-search');
  await page.click('.suggestion');
  await new Promise((r) => setTimeout(r, 400));
  await shot('04-verdict');
  await page.evaluate(() => window.scrollTo(0, 900));
  await new Promise((r) => setTimeout(r, 300));
  await shot('05-verdict-scrolled');
}

if (scenario === 'full') {
  await shot('01-check-empty');
  await page.type('#item-search', 'pizza');
  await new Promise((r) => setTimeout(r, 300));
  await shot('03-search');
  await page.click('.suggestion');
  await new Promise((r) => setTimeout(r, 400));
  await shot('04-verdict', true);
  // answer a question if present
  const chip = await page.$('.question .chip');
  if (chip) {
    await chip.click();
    await new Promise((r) => setTimeout(r, 400));
    await shot('05-answered', true);
  }
  await page.click('a[href="#/log"]');
  await new Promise((r) => setTimeout(r, 400));
  await shot('06-log', true);
  await page.click('a[href="#/about"]');
  await new Promise((r) => setTimeout(r, 400));
  await shot('07-about', true);
  await desktop();
  await page.click('a[href="#/check"]');
  await new Promise((r) => setTimeout(r, 400));
  await shot('08-desktop', true);
}

await browser.close();
server.kill();
