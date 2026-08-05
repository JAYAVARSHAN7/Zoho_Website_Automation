import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

/**
 * prezohoweb.zoho.com/ has no intrinsic dimensions — imgs with only width="100%"
 * + height:auto collapse to a thin strip. Enforce numeric attrs + CSS min-height.
 */

const CONTENT_IMG_RE =
  /<img\b([^>]*?\b(?:class\s*=\s*["'][^"']*\b(?:migration-image|dashboard-image|step-image|acc-img|bimg|za-banner-img|zdashboard-img)\b[^"']*["']|src\s*=\s*["']https:\/\/prezohoweb\.zoho\.com\/["'])[^>]*?)>/gi;

const DEFAULTS = {
  'migration-image': { width: 720, height: 480 },
  'dashboard-image': { width: 720, height: 405 },
  'step-image': { width: 560, height: 420 },
  'acc-img': { width: 560, height: 420 },
  'za-banner-img': { width: 563, height: 467 },
  bimg: { width: 720, height: 405 },
  'zdashboard-img': { width: 720, height: 405 }
};

function classList(attrs) {
  const m = attrs.match(/\bclass\s*=\s*["']([^"']+)["']/i);
  return m ? m[1].split(/\s+/) : [];
}

function hasNumericDim(attrs, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*["']?(\\d+)["']?`, 'i');
  const m = attrs.match(re);
  return m ? Number(m[1]) : null;
}

function stripBadWidth(attrs) {
  return attrs
    .replace(/\bwidth\s*=\s*["']?100%["']?/gi, '')
    .replace(/\bheight\s*=\s*["']?100%["']?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function pickDefaults(classes) {
  // Prefer specific content classes over generic .bimg
  const priority = [
    'migration-image',
    'dashboard-image',
    'step-image',
    'acc-img',
    'za-banner-img',
    'zdashboard-img',
    'bimg'
  ];
  for (const key of priority) {
    if (classes.includes(key) && DEFAULTS[key]) return DEFAULTS[key];
  }
  return DEFAULTS.bimg;
}

export function fixPlaceholderImagesHtml(html) {
  if (!html) return { html, changed: false, fixes: [] };
  const fixes = [];
  const next = html.replace(CONTENT_IMG_RE, (full, attrs) => {
    const classes = classList(attrs);
    // Skip tiny brand logos / icons
    if (classes.some((c) => /icon|logo|ae-icon|brand/i.test(c)) && !classes.some((c) => /migration|dashboard|step-image|banner-img|bimg/i.test(c))) {
      return full;
    }
    const defs = pickDefaults(classes);
    let a = stripBadWidth(attrs);
    const w = hasNumericDim(a, 'width');
    const h = hasNumericDim(a, 'height');
    let touched = false;
    if (!w || w < 80) {
      a = a.replace(/\bwidth\s*=\s*["'][^"']*["']/gi, '').trim();
      a += ` width="${defs.width}"`;
      touched = true;
    }
    if (!h || h < 80) {
      a = a.replace(/\bheight\s*=\s*["'][^"']*["']/gi, '').trim();
      a += ` height="${defs.height}"`;
      touched = true;
    }
    if (touched) {
      fixes.push(`img.${classes.join('.') || 'content'} → ${defs.width}×${defs.height}`);
      return `<img ${a.trim()}>`;
    }
    return full;
  });
  return { html: next, changed: next !== html, fixes };
}

const MIGRATION_CSS_BLOCK = `
.excel-migration-section .migration-wrapper .migration-image {
    width: 100%;
    max-width: 100%;
    height: auto;
    min-height: 360px;
    aspect-ratio: 3 / 2;
    object-fit: cover;
    object-position: center;
    display: block;
    background: #f3f4f6;
    border: 5px solid #00000014;
    border-radius: 20px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}
`.trim();

const DASHBOARD_MIN_CSS = `
.dashboard-wrapper .main-wrapper .dashboard-image {
    width: 100%;
    max-width: 100%;
    height: auto;
    min-height: 300px;
    aspect-ratio: 16 / 9;
    object-fit: cover;
    display: block;
    background: #fff;
    border: 5px solid #000;
    border-radius: 20px;
}
`.trim();

const MIGRATION_NO_SOFT_PANEL = `
/* No decorative soft panel behind migration image */
.excel-migration-section .migration-wrapper.left-content::before,
.excel-migration-section .migration-wrapper.right-content::before,
.excel-migration-section .migration-wrapper::before {
    content: none !important;
    display: none !important;
}
`.trim();

export function fixPlaceholderImagesCss(css) {
  if (!css) return { css, changed: false, fixes: [] };
  let out = css;
  const fixes = [];

  const hasMigrationMin =
    /\.migration-image\s*\{[^}]{0,500}min-height\s*:\s*\d+px/i.test(out) ||
    /\.migration-image\s*\{[^}]{0,500}aspect-ratio\s*:/i.test(out);

  if (/\.migration-image/.test(out) && !hasMigrationMin) {
    // Replace existing weak rule block if present
    const replaced = out.replace(
      /\.excel-migration-section\s+\.migration-wrapper\s+\.migration-image\s*\{[^}]*\}/gi,
      MIGRATION_CSS_BLOCK
    );
    if (replaced !== out) {
      out = replaced;
      fixes.push('CSS .migration-image → min-height 360px + aspect-ratio 3/2');
    } else {
      out += `\n\n/* Placeholder size guard (prezohoweb has no intrinsic dims) */\n${MIGRATION_CSS_BLOCK}\n`;
      fixes.push('CSS appended .migration-image size guard');
    }
  } else if (!/\.migration-image/.test(out) && /\.excel-migration-section/.test(out)) {
    out += `\n\n/* Placeholder size guard */\n${MIGRATION_CSS_BLOCK}\n`;
    fixes.push('CSS appended .migration-image (section present)');
  }

  // Strip decorative rose/cream ::before behind migration image (palette secondary wash)
  const softPanelRe =
    /\.excel-migration-section\s+\.migration-wrapper(?:\.left-content|\.right-content)?::before\s*\{[^}]*\}/gi;
  const hadSoftPanel =
    softPanelRe.test(out) &&
    /clip-path|871px|var\(--color-secondary\)|#fef8eb/i.test(out);
  softPanelRe.lastIndex = 0;
  if (/\.excel-migration-section/.test(out)) {
    if (hadSoftPanel || /\.migration-wrapper(?:\.left-content)?::before\s*\{[^}]*background/i.test(out)) {
      out = out.replace(softPanelRe, '');
      if (!/migration-wrapper\.left-content::before[\s\S]{0,80}display:\s*none/i.test(out)) {
        out += `\n\n${MIGRATION_NO_SOFT_PANEL}\n`;
      }
      fixes.push('CSS removed migration ::before soft rose/cream panel');
    } else if (
      !/migration-wrapper\.left-content::before[\s\S]{0,120}display:\s*none/i.test(out) &&
      /\.excel-migration-section/.test(out)
    ) {
      // Ensure kill-switch present for future LLM reintroductions
      out += `\n\n${MIGRATION_NO_SOFT_PANEL}\n`;
      fixes.push('CSS added migration ::before kill-switch');
    }
  }

  const hasDashMin =
    /\.dashboard-image\s*\{[^}]{0,500}min-height\s*:\s*\d+px/i.test(out);
  if (/\.dashboard-image/.test(out) && !hasDashMin) {
    const replaced = out.replace(
      /\.dashboard-wrapper\s+\.main-wrapper\s+\.dashboard-image\s*\{[^}]*\}/gi,
      DASHBOARD_MIN_CSS
    );
    if (replaced !== out) {
      out = replaced;
      fixes.push('CSS .dashboard-image → min-height 300px + aspect-ratio');
    } else {
      out += `\n\n${DASHBOARD_MIN_CSS}\n`;
      fixes.push('CSS appended .dashboard-image size guard');
    }
  }

  return { css: out, changed: out !== css, fixes };
}

/**
 * Fix placeholder sizing in output/{slug}/ index.html + style.css.
 */
export function fixPlaceholderImagesInOutput(slug) {
  const dir = path.join(config.pipelineRoot, 'output', slug);
  const htmlPath = path.join(dir, 'index.html');
  const cssPath = path.join(dir, 'style.css');
  const allFixes = [];

  if (fs.existsSync(htmlPath)) {
    const raw = fs.readFileSync(htmlPath, 'utf8');
    const { html, changed, fixes } = fixPlaceholderImagesHtml(raw);
    if (changed) {
      fs.writeFileSync(htmlPath, html, 'utf8');
      allFixes.push(...fixes.map((f) => `html: ${f}`));
    }
  }

  if (fs.existsSync(cssPath)) {
    const raw = fs.readFileSync(cssPath, 'utf8');
    const { css, changed, fixes } = fixPlaceholderImagesCss(raw);
    if (changed) {
      fs.writeFileSync(cssPath, css, 'utf8');
      allFixes.push(...fixes.map((f) => `css: ${f}`));
    }
  }

  return { ok: true, changed: allFixes.length > 0, fixes: allFixes };
}
