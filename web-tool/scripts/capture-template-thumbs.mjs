/**
 * Capture hero-viewport screenshots for Template catalogue cards.
 * Usage: node web-tool/scripts/capture-template-thumbs.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const CATALOG = path.join(ROOT, 'z_workflow', 'page-templates.json');
const OUT_DIR = path.join(ROOT, 'web-tool', 'public', 'thumbs');

const WIDTH = 1280;
const HEIGHT = 720;

async function main() {
  const catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
  const templates = (catalog.templates || []).filter((t) => t.webtemplate?.url && t.id);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const chromePath =
    process.env.PUPPETEER_EXECUTABLE_PATH ||
    (process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : undefined);

  const browser = await puppeteer.launch({
    headless: true,
    executablePath: chromePath && fs.existsSync(chromePath) ? chromePath : undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });

  try {
    for (const t of templates) {
      const outPath = path.join(OUT_DIR, `${t.id}.jpg`);
      process.stdout.write(`Capturing ${t.id} … `);
      const page = await browser.newPage();
      await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
      try {
        await page.goto(t.webtemplate.url, {
          waitUntil: 'domcontentloaded',
          timeout: 90000
        });
        // Let hero imagery settle without waiting for every asset
        await page.waitForSelector('body', { timeout: 15000 }).catch(() => {});
        await new Promise((r) => setTimeout(r, 2500));
        await page.evaluate(() => {
          const cookie = document.querySelector(
            '#onetrust-banner-sdk, .onetrust-pc-dark-filter, #onetrust-consent-sdk, .cookie-banner'
          );
          if (cookie) cookie.style.display = 'none';
          window.scrollTo(0, 0);
        });
        await page.screenshot({
          path: outPath,
          type: 'jpeg',
          quality: 72,
          clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT }
        });
        const kb = Math.round(fs.statSync(outPath).size / 1024);
        console.log(`ok (${kb} KB)`);
      } catch (err) {
        console.log(`FAILED: ${err.message}`);
      } finally {
        await page.close().catch(() => {});
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`Done → ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
