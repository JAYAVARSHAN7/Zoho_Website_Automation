/**
 * Visible "Writer brief" badge on generated pages so handoff shows
 * which Zoho Writer document the copy came from.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const MARKER = 'data-writer-source-badge';

const BADGE_CSS = `
/* Writer source badge — injected by Web Page Builder (handoff provenance) */
.writer-source-badge {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 99999;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: min(340px, calc(100vw - 32px));
  padding: 10px 14px;
  background: rgba(15, 23, 42, 0.92);
  color: #f8fafc;
  border-radius: 12px;
  box-shadow: 0 8px 28px rgba(15, 23, 42, 0.28);
  font-family: Zoho_Puvi_Regular, "Puvi", system-ui, sans-serif;
  font-size: 12px;
  line-height: 1.4;
  backdrop-filter: blur(8px);
}
.writer-source-badge__label {
  font-family: Zoho_Puvi_Semibold, "Puvi", system-ui, sans-serif;
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #94a3b8;
}
.writer-source-badge__title {
  font-family: Zoho_Puvi_Semibold, "Puvi", system-ui, sans-serif;
  color: #fff;
  word-break: break-word;
}
.writer-source-badge a.writer-source-badge__link {
  color: #93c5fd;
  text-decoration: none;
  word-break: break-all;
  font-size: 11px;
}
.writer-source-badge a.writer-source-badge__link:hover {
  text-decoration: underline;
}
@media (max-width: 767px) {
  .writer-source-badge {
    right: 10px;
    bottom: 10px;
    max-width: calc(100vw - 20px);
    padding: 8px 12px;
  }
}
`;

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function outputDirFor(slug) {
  return path.join(config.pipelineRoot, 'output', slug);
}

function buildBadgeHtml({ title, url }) {
  const safeTitle = escapeHtml(title || 'Untitled Writer document');
  const safeUrl = escapeHtml(url || '#');
  const comment = `<!-- Writer brief: ${safeTitle} · ${safeUrl} -->`;
  return `${comment}
<aside class="writer-source-badge" ${MARKER} aria-label="Writer brief source">
  <span class="writer-source-badge__label">Writer brief</span>
  <span class="writer-source-badge__title">${safeTitle}</span>
  ${url ? `<a class="writer-source-badge__link" href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeUrl}</a>` : ''}
</aside>`;
}

/**
 * Inject / refresh the Writer provenance badge on output/{slug}/index.html
 * and append CSS to style.css when missing.
 *
 * @returns {{ ok: boolean, reason?: string }}
 */
export function injectWriterSourceBadge({ slug, writerUrl, writerTitle, pageTitle }) {
  if (!slug) return { ok: false, reason: 'missing_slug' };
  const dir = outputDirFor(slug);
  const htmlPath = path.join(dir, 'index.html');
  const cssPath = path.join(dir, 'style.css');
  if (!fs.existsSync(htmlPath)) return { ok: false, reason: 'missing_index' };

  const title = writerTitle || pageTitle || slug;
  const badge = buildBadgeHtml({ title, url: writerUrl });

  let html = fs.readFileSync(htmlPath, 'utf8');
  // Remove prior badge (idempotent).
  html = html.replace(
    /\s*<!-- Writer brief:[\s\S]*?-->\s*<aside\b[^>]*data-writer-source-badge[\s\S]*?<\/aside>\s*/gi,
    '\n'
  );
  html = html.replace(
    /\s*<aside\b[^>]*data-writer-source-badge[\s\S]*?<\/aside>\s*/gi,
    '\n'
  );

  if (/<\/body>/i.test(html)) {
    html = html.replace(/<\/body>/i, `${badge}\n</body>`);
  } else {
    html += `\n${badge}\n`;
  }
  fs.writeFileSync(htmlPath, html, 'utf8');

  if (fs.existsSync(cssPath)) {
    let css = fs.readFileSync(cssPath, 'utf8');
    if (!css.includes('Writer source badge')) {
      css += `\n${BADGE_CSS}\n`;
      fs.writeFileSync(cssPath, css, 'utf8');
    }
  } else {
    fs.writeFileSync(cssPath, BADGE_CSS, 'utf8');
  }

  return { ok: true };
}
