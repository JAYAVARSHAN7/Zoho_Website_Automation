/**
 * One-shot: re-run clone Trusted Brands finalize on every output/* that has a brand band.
 * Usage: node z_workflow/scripts/repair-clone-trusted-brands.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { finalizeCloneOutputFiles } from '../../web-tool/server/clone-webtemplate.js';
import {
  needsCloneTrustedBrandsHydrate,
  needsCloneBrandingSectionCss
} from '../../web-tool/trusted-brands/clone-hydrate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const outRoot = path.join(root, 'output');

const dirs = fs
  .readdirSync(outRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);

let repaired = 0;
for (const slug of dirs) {
  const htmlPath = path.join(outRoot, slug, 'index.html');
  const cssPath = path.join(outRoot, slug, 'style.css');
  if (!fs.existsSync(htmlPath)) continue;
  const html = fs.readFileSync(htmlPath, 'utf8');
  const css = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf8') : '';
  const hasBand =
    /\bza-brandsCounts\b/i.test(html) || /\bbranding-section\b/i.test(html);
  if (!hasBand) continue;

  const needs =
    needsCloneTrustedBrandsHydrate(html) ||
    needsCloneBrandingSectionCss(html, css) ||
    /za-thousand-customers[^>]*>\s*(?:16|14)\s*</i.test(html) ||
    /za-million-users[^>]*>\s*(?:3|2)\s*</i.test(html);

  if (!needs && /\bza-brandsCounts\b/i.test(html) && /otherbrandlogos/i.test(html)) {
    // Still run finalize for CSS/JS markers if missing
    if (
      css.includes('Clone pipeline — Trusted Brands marquee hydrate') &&
      !needsCloneBrandingSectionCss(html, css)
    ) {
      continue;
    }
  }

  console.log(`→ ${slug}`);
  finalizeCloneOutputFiles({
    slug,
    sourceUrl: 'https://www.zoho.com/analytics/',
    onLog: (l) => console.log('  ', l)
  });
  repaired += 1;
}

console.log(`Done. Finalized ${repaired} output folder(s).`);
