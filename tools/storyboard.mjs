/**
 * Storyboard capture for the demo video: drives the real UI through the real
 * rule engine (and the real model, from the local copy) and writes numbered
 * frames for tools/build-video.mjs to cut together.
 *
 *   node tools/storyboard.mjs
 */
import { mkdir, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from '/workspace/.tools/node_modules/puppeteer/lib/esm/puppeteer/puppeteer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const PORT = 8095;
const BASE = `http://localhost:${PORT}`;
const outDir = path.join(root, 'storyboard');

await rm(outDir, { recursive: true, force: true });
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let index = 0;
async function frame(name) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await new Promise((r) => setTimeout(r, 150));
  index += 1;
  const file = path.join(outDir, `${String(index).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file });
  console.log('frame', path.basename(file));
}

await page.goto(`${BASE}/index.html`, { waitUntil: 'networkidle0' });
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem('binlint.pack', 'seoul');
  localStorage.setItem('binlint.lang', 'en');
});
await page.reload({ waitUntil: 'networkidle0' });
await page.evaluate(async () => {
  const { env } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = '/.testdata/models/';
});
await wait(300);
await frame('check');

// 1. search
await page.type('#item-search', 'pizza');
await wait(300);
await frame('search');

// 2. verdict in Seoul
await page.click('.suggestion');
await wait(400);
await frame('verdict-seoul');

// 3. the same item in San Francisco
await page.select('#city-select', 'san-francisco');
await wait(400);
await page.evaluate(() => window.scrollTo(0, 0));
await frame('same-item-sf');

// 4. a question that changes the bin: soiled vs clean paper in SF
await page.click('[data-action="reset"]');
await wait(200);
await page.click('#item-search');
await page.type('#item-search', 'newspaper');
await wait(250);
await page.click('.suggestion');
await wait(400);
await frame('question');
const chip = await page.$('.question .chip');
if (chip) {
  await chip.click();
  await wait(400);
  await frame('answered');
}

// 5. photo flow
await page.click('[data-action="reset"]');
await wait(200);
await page.select('#city-select', 'seoul');
await wait(200);
const input = await page.$('input[data-role="photo"]:not([capture])');
await input.uploadFile(path.join(root, '.testdata', 'pizza_0.jpg'));
await wait(250);
await frame('scanning');
await page.waitForFunction(() => document.querySelector('.verdict') !== null, { timeout: 180000 });
await wait(300);
await frame('photo-verdict');

// 6. more checks so the log has shape
for (const [item, city] of [['water-bottle', 'seoul'], ['coffee-cup', 'san-francisco'], ['battery', 'seoul'], ['yogurt-cup', 'berlin']]) {
  await page.click('[data-action="reset"]');
  await wait(150);
  await page.select('#city-select', city);
  await wait(150);
  await page.click(`[data-action="pick-item"][data-item="${item}"]`).catch(async () => {
    await page.click('#item-search');
    await page.type('#item-search', item);
    await wait(200);
    await page.click('.suggestion');
  });
  await wait(300);
}

// 7. log
await page.click('a[href="#/log"]');
await wait(400);
await frame('log');

// 8. about
await page.click('a[href="#/about"]');
await wait(400);
await page.evaluate(() => window.scrollTo(0, 0));
await frame('about');

await browser.close();
server.kill();
console.log('done', index, 'frames in', path.relative(root, outDir));
