/**
 * Clone pipeline — fetch a live Zoho Analytics webtemplate, strip site
 * header/nav/footer, keep body (images, banners, CSS, JS), write output/{slug}/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import {
  hydrateCloneTrustedBrandsHtml,
  needsCloneTrustedBrandsHydrate,
  needsCloneBrandingSectionCss,
  getCloneTrustedBrandsCss,
  getCloneBrandingSectionCss,
  getCloneTrustedBrandsJs,
  CLONE_TB_CSS_MARKER,
  CLONE_BRANDING_CSS_MARKER,
  CLONE_TB_JS_MARKER
} from '../trusted-brands/clone-hydrate.js';

const NAV_FOOTER_PLACEHOLDER = [
  '  <!-- ░░ NAV/FOOTER — TEAM TEMPLATE · INSERT HERE ░░ -->',
  '  <!-- Clone path: live site chrome removed; team wires nav/footer templates. -->'
].join('\n');

const STRIP_SELECTORS = [
  /<header\b[\s\S]*?<\/header>/gi,
  /<footer\b[\s\S]*?<\/footer>/gi,
  /<nav\b[^>]*\b(?:zohobar|product-header|zw-header|top-nav|main-nav)[^>]*>[\s\S]*?<\/nav>/gi,
  /<div\b[^>]*\b(?:zohobar|product-header|zw-template-header|zw-header|common-header|za-header)[^>]*>[\s\S]*?<\/div>\s*(?=<)/gi,
  /<div\b[^>]*\bid=["'](?:zw-template-header|zw-template-footer|header|footer)["'][^>]*>[\s\S]*?<\/div>\s*(?=<)/gi,
  /<section\b[^>]*\b(?:zwc-footer|zw-footer|common-footer)[^>]*>[\s\S]*?<\/section>/gi,
  /<!--\s*header[\s\S]*?-->/gi,
  /<!--\s*footer[\s\S]*?-->/gi
];

const ZOHO_WEB_STATIC_ORIGIN = 'https://www.zohowebstatic.com';

function absUrl(base, href) {
  if (!href || href.startsWith('data:') || href.startsWith('javascript:')) return href;
  try {
    return new URL(href, base).href;
  } catch {
    return href;
  }
}

/**
 * Local scaffold hrefs in output/{slug}/index.html — must stay relative.
 * finalizeCloneOutputFiles used to absolutize these against the live page URL
 * (./style.css → https://www.zoho.com/analytics/style.css), so cloned CSS/JS
 * never loaded and CSS background / sprite images looked "unfetched".
 */
function isLocalScaffoldUrl(href) {
  const trimmed = String(href || '').trim();
  if (!trimmed) return false;
  if (/^\.\/(style\.css|script\.js|clone-motion\.js)$/i.test(trimmed)) return true;
  if (/^\.\.\/.*\bsource\/(?:zohocustom|product)\.css$/i.test(trimmed)) return true;
  // Already-broken absolutized scaffold links from prior finalize runs
  if (/^https?:\/\/www\.zoho\.com\/(?:analytics\/)?(?:style\.css|script\.js|clone-motion\.js)$/i.test(trimmed)) {
    return true;
  }
  if (/^https?:\/\/www\.zoho\.com\/source\/(?:zohocustom|product)\.css$/i.test(trimmed)) {
    return true;
  }
  return false;
}

function scaffoldLocalHref(href) {
  const trimmed = String(href || '').trim();
  if (/clone-motion\.js$/i.test(trimmed)) return './clone-motion.js';
  if (/style\.css$/i.test(trimmed)) return './style.css';
  if (/script\.js$/i.test(trimmed)) return './script.js';
  if (/zohocustom\.css$/i.test(trimmed)) return '../../source/zohocustom.css';
  if (/product\.css$/i.test(trimmed)) return '../../source/product.css';
  return trimmed;
}

/**
 * Prefer zohowebstatic for cloned Zoho CDN assets; remap stale prezohoweb hosts.
 */
function normalizeZohoAssetUrl(pageUrl, href) {
  const trimmed = String(href || '').trim();
  if (!trimmed || /^(#|mailto:|tel:|data:|javascript:)/i.test(trimmed)) return trimmed;
  // Never rewrite output scaffold links against the live page origin
  if (isLocalScaffoldUrl(trimmed)) return scaffoldLocalHref(trimmed);

  // Protocol-relative //www.zohowebstatic.com/… → https://…
  // (Do not use absUrl('https:', …) — Node resolves that incorrectly.)
  if (trimmed.startsWith('//')) {
    return normalizeZohoAssetUrl(pageUrl, `https:${trimmed}`);
  }

  let abs = absUrl(pageUrl, trimmed);

  abs = abs.replace(/^https?:\/\/prezohoweb\.zoho\.com(?=\/sites\/)/i, ZOHO_WEB_STATIC_ORIGIN);
  abs = abs.replace(/^https?:\/\/www\.zoho\.com\/sites\//i, `${ZOHO_WEB_STATIC_ORIGIN}/sites/`);

  return abs;
}

function isLazyPlaceholder(src) {
  if (!src) return true;
  if (src === 'about:blank') return true;
  return /^data:image\/svg/i.test(src);
}

/**
 * Promote data-src / data-lazy-src into src so images render without live lazy-load JS.
 */
function resolveLazyImages(html, pageUrl) {
  return html.replace(/<img\b([^>]*?)>/gi, (full, attrs) => {
    const dataSrc =
      attrValue(attrs, 'data-src') ||
      attrValue(attrs, 'data-original') ||
      attrValue(attrs, 'data-lazy-src');
    if (!dataSrc) return full;

    const srcMatch = attrs.match(/\bsrc\s*=\s*(["'])([^"']*)\1/i);
    const currentSrc = srcMatch ? srcMatch[2] : '';
    if (!isLazyPlaceholder(currentSrc) && /^https?:\/\//i.test(currentSrc)) return full;

    const realSrc = normalizeZohoAssetUrl(pageUrl, dataSrc);
    let newAttrs = attrs;
    if (srcMatch) {
      newAttrs = newAttrs.replace(srcMatch[0], `src="${realSrc}"`);
    } else {
      newAttrs = ` src="${realSrc}"${newAttrs}`;
    }
    return `<img${newAttrs}>`;
  });
}

function rewriteAttrUrls(html, pageUrl) {
  const lazyDataAttrs = 'data-src|data-original|data-lazy-src|data-real-src';

  return html
    .replace(
      new RegExp(`\\b(src|href|poster|${lazyDataAttrs})=(["'])([^"']+)\\2`, 'gi'),
      (m, attr, q, url) => {
        if (/^(#|mailto:|tel:|data:|javascript:)/i.test(url)) return m;
        if (isLocalScaffoldUrl(url)) {
          return `${attr}=${q}${scaffoldLocalHref(url)}${q}`;
        }
        return `${attr}=${q}${normalizeZohoAssetUrl(pageUrl, url)}${q}`;
      }
    )
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q, url) => {
      const trimmed = url.trim();
      if (/^(data:|#)/i.test(trimmed)) return m;
      if (isLocalScaffoldUrl(trimmed)) {
        return `url(${q || ''}${scaffoldLocalHref(trimmed)}${q || ''})`;
      }
      const abs = normalizeZohoAssetUrl(pageUrl, trimmed);
      return `url(${q || ''}${abs}${q || ''})`;
    });
}

/**
 * Force correct local stylesheet / script links on cloned index.html.
 * Prior finalize runs rewrote these to www.zoho.com/analytics/{style.css,script.js}.
 */
function restoreScaffoldLinks(html) {
  let out = String(html || '');

  // Fix half-broken tags left by an earlier restore bug: ` rel="stylesheet" href="…"`
  out = out.replace(
    /(^|[\n\r])\s*rel=["']stylesheet["']\s+href=["']([^"']+)["']\s*\/?>/gim,
    (full, lead, href) => `${lead}<link rel="stylesheet" href="${scaffoldLocalHref(href)}" />`
  );
  out = out.replace(
    /(^|[\n\r])\s*src=["'](\.\/script\.js|https?:\/\/www\.zoho\.com\/(?:analytics\/)?script\.js)["']\s*>\s*<\/script>/gim,
    (full, lead) => `${lead}<script src="./script.js"></script>`
  );

  out = out.replace(/<link\b([^>]*)>/gi, (full, attrs) => {
    const rel = attrValue(attrs, 'rel').toLowerCase();
    if (!rel.includes('stylesheet')) return full;
    const href = attrValue(attrs, 'href');
    if (!href) return full;
    if (isLocalScaffoldUrl(href)) {
      return `<link rel="stylesheet" href="${scaffoldLocalHref(href)}" />`;
    }
    return full;
  });

  out = out.replace(/<script\b([^>]*)>/gi, (full, attrs) => {
    const src = attrValue(attrs, 'src');
    if (!src) return full;
    if (isLocalScaffoldUrl(src)) return `<script src="${scaffoldLocalHref(src)}">`;
    return full;
  });

  const required = [
    '../../source/zohocustom.css',
    '../../source/product.css',
    './style.css'
  ];
  const missing = required.filter((href) => !new RegExp(`href=["']${href.replace(/\./g, '\\.')}["']`, 'i').test(out));
  if (missing.length) {
    const inject = required.map((href) => `  <link rel="stylesheet" href="${href}" />`).join('\n');
    // Drop any mis-absolutized scaffold stylesheets first
    out = out.replace(
      /<link\b[^>]*href=["']https?:\/\/www\.zoho\.com\/(?:source\/(?:zohocustom|product)\.css|(?:analytics\/)?style\.css)["'][^>]*>\s*/gi,
      ''
    );
    out = out.replace(/<\/head>/i, `${inject}\n</head>`);
  } else {
    const seen = new Set();
    out = out.replace(
      /<link\s+rel=["']stylesheet["']\s+href=["'](\.\.\/\.\.\/source\/(?:zohocustom|product)\.css|\.\/style\.css)["']\s*\/?>\s*/gi,
      (full, href) => {
        if (seen.has(href)) return '';
        seen.add(href);
        return full;
      }
    );
  }

  if (!/<script\s+src=["']\.\/script\.js["']/i.test(out)) {
    out = out.replace(
      /<script\b[^>]*src=["']https?:\/\/www\.zoho\.com\/(?:analytics\/)?script\.js["'][^>]*>\s*<\/script>\s*/gi,
      ''
    );
    out = out.replace(/<\/body>/i, '  <script src="./script.js"></script>\n</body>');
  }

  return out;
}

/**
 * Finalize cloned HTML/CSS — absolutize asset URLs and resolve lazy image placeholders.
 * @param {string} htmlOrCss
 * @param {string} pageUrl
 * @returns {string}
 */
export function finalizeCloneAssets(htmlOrCss, pageUrl) {
  let out = rewriteAttrUrls(htmlOrCss, pageUrl);
  if (/<img\b/i.test(out)) {
    out = resolveLazyImages(out, pageUrl);
  }
  return out;
}

function extractTagContents(html, tag) {
  const re = new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const openOnly = new RegExp(`<${tag}\\b([^>]*)\\/?>`, 'gi');
  const blocks = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    blocks.push({ attrs: m[1] || '', inner: m[2] || '', full: m[0] });
  }
  // also collect self-closing / external link/script with src/href only
  if (tag === 'link' || tag === 'script') {
    while ((m = openOnly.exec(html)) !== null) {
      if (blocks.some((b) => b.full === m[0])) continue;
      if (!m[0].includes('</')) {
        blocks.push({ attrs: m[1] || '', inner: '', full: m[0] });
      }
    }
  }
  return blocks;
}

function attrValue(attrs, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(["'])([^"']*)\\1`, 'i');
  const m = String(attrs || '').match(re);
  return m ? m[2] : '';
}

function stripChrome(html) {
  let out = html;
  for (const re of STRIP_SELECTORS) {
    out = out.replace(re, '');
  }
  // Common Zoho outer wrappers that only hold chrome
  out = out.replace(/<div\b[^>]*id=["']zw-template-inner["'][^>]*>/i, '<div class="page-clone-root">');
  return out;
}

function extractMainBody(html) {
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i);
  let body = bodyMatch ? bodyMatch[1] : html;

  // Prefer .page-container if present
  const pc = body.match(
    /<div\b[^>]*class=["'][^"']*\bpage-container\b[^"']*["'][^>]*>[\s\S]*$/i
  );
  if (pc) {
    // Find matching close is hard; keep from page-container start to end of body, strip chrome
    const start = body.search(/<div\b[^>]*class=["'][^"']*\bpage-container\b/i);
    if (start >= 0) body = body.slice(start);
  }

  body = stripChrome(body);

  // Drop leftover top-level scripts that load site chrome
  body = body.replace(
    /<script\b[^>]*(?:zohobar|common-header|common-footer|product-header)[^>]*>[\s\S]*?<\/script>/gi,
    ''
  );

  // External page JS is bundled into output script.js — leave no live CDN <script src>
  // tags in the body (they re-introduce unsanitized trustedBrandSlider etc.).
  body = stripExternalScriptTags(body);

  return body.trim();
}

/**
 * Remove <script src="…"> tags from cloned HTML body (CDN duplicates of script.js).
 * Keeps inline <script> blocks (e.g. JSON-LD) and local scaffold scripts.
 */
function stripExternalScriptTags(html) {
  return String(html || '').replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full, attrs, inner) => {
    const src = attrValue(attrs, 'src');
    if (!src) return full; // inline
    const trimmed = src.trim();
    if (/^\.\/(script|clone-motion)\.js$/i.test(trimmed)) return full;
    return '';
  });
}

async function fetchText(url, onLog) {
  onLog?.(`Fetching ${url}`);
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (compatible; ZohoWebPageBuilder/1.0; +internal clone pipeline)',
      Accept: 'text/html,text/css,*/*;q=0.8'
    },
    redirect: 'follow'
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.text();
}

/**
 * Inline @import rules so cloned style.css is self-contained off zoho.com.
 */
async function resolveCssImports(css, baseUrl, onLog, seen = new Set(), depth = 0) {
  let out = String(css || '');
  if (depth > 3) return out;

  const importRe =
    /@import\s+(?:url\(\s*(['"]?)([^'")]+)\1\s*\)|(['"])([^'"]+)\3)\s*[^;]*;/gi;
  const found = [];
  let m;
  while ((m = importRe.exec(out)) !== null) {
    found.push({ full: m[0], href: (m[2] || m[4] || '').trim() });
  }

  for (const imp of found) {
    if (!imp.href || /^(data:|#)/i.test(imp.href)) continue;
    const abs = normalizeZohoAssetUrl(baseUrl, imp.href);
    if (seen.has(abs)) {
      out = out.replace(imp.full, `/* skipped duplicate @import ${abs} */`);
      continue;
    }
    seen.add(abs);
    try {
      let imported = await fetchText(abs, onLog);
      imported = await resolveCssImports(imported, abs, onLog, seen, depth + 1);
      imported = finalizeCloneAssets(imported, abs);
      out = out.replace(imp.full, `/* inlined @import ${abs} */\n${imported}\n`);
    } catch (err) {
      onLog?.(`CSS @import skip ${abs}: ${err.message}`);
    }
  }
  return out;
}

async function collectStylesheets(html, pageUrl, onLog) {
  const links = extractTagContents(html, 'link');
  const cssUrls = [];
  for (const link of links) {
    const rel = attrValue(link.attrs, 'rel').toLowerCase();
    const href = attrValue(link.attrs, 'href');
    if (!href) continue;
    // Skip site chrome CSS already covered by linked source/zohocustom + product
    if (/zohocustom|product\.css|common-header|common-footer|zohobar/i.test(href)) continue;
    if (rel.includes('stylesheet') || href.endsWith('.css')) {
      cssUrls.push(normalizeZohoAssetUrl(pageUrl, href));
    }
  }

  // Inline <style> blocks
  const styles = extractTagContents(html, 'style');
  const parts = [];
  const importSeen = new Set();
  for (const s of styles) {
    if (s.inner.trim()) {
      let block = await resolveCssImports(s.inner, pageUrl, onLog, importSeen);
      block = finalizeCloneAssets(block, pageUrl);
      parts.push(`/* inline from ${pageUrl} */\n${block}`);
    }
  }

  // Prefer analytics/product CSS; still fetch all linked sheets (cap count)
  const unique = [...new Set(cssUrls)].slice(0, 24);
  for (const cssUrl of unique) {
    try {
      let css = await fetchText(cssUrl, onLog);
      css = await resolveCssImports(css, cssUrl, onLog, importSeen);
      parts.push(`/* source: ${cssUrl} */\n${finalizeCloneAssets(css, cssUrl)}`);
    } catch (err) {
      onLog?.(`CSS skip ${cssUrl}: ${err.message}`);
    }
  }

  if (!parts.length) {
    parts.push(
      '/* Clone: no external stylesheets fetched — page may rely on linked CDN CSS in HTML head. */\n'
    );
  }

  // Ensure CTA visibility (team scaffold) + sticky/progress motion + no focus rings
  parts.push(`
/* Clone pipeline — CTA visibility (spreadsheet dwnload-btn + white-label book-btn) */
:root {
  --primary-btn-color: #e42527;
  --color-brand-cta: #e42527;
}
.page-container .act-btn.dwnload-btn,
.page-container .act-btn.book-btn,
.page-container .cta-btn.act-btn {
  display: inline-block !important;
  visibility: visible !important;
  opacity: 1 !important;
  background: var(--primary-btn-color, #e42527);
  color: #fff;
  padding: 13px 30px;
  border-radius: 4px;
  font-size: 17px;
  line-height: 1.5;
  text-transform: uppercase;
  text-decoration: none;
  border: 1px solid transparent;
  cursor: pointer;
}
/* Live spreadsheet keeps .cta-btn.act-btn hidden when .dwnload-btn twin is present */
.page-container .banner-section:has(.dwnload-btn) .cta-btn.act-btn:not(.cal-btn-secondary):not(.vimvideo),
.page-container .za-banner-section:has(.dwnload-btn) .cta-btn.act-btn:not(.cal-btn-secondary):not(.vimvideo) {
  display: none !important;
}
.page-container .act-btn.call-btn,
.page-container .act-btn.banner-outline-btn,
.page-container .cta-btn.cal-btn-secondary,
.page-container .act-btn.cal-btn-secondary {
  display: inline-block !important;
  visibility: visible !important;
  opacity: 1 !important;
  background: transparent !important;
  border: 1.5px solid rgba(0, 0, 0, 0.55) !important;
  color: #000 !important;
  border-radius: 6px;
}
.page-container .banner-section .cta-btn.cal-btn-secondary,
.page-container .za-banner-section .cta-btn.cal-btn-secondary,
.page-container .banner-section .act-btn.banner-outline-btn,
.page-container .za-banner-section .act-btn.banner-outline-btn {
  border-color: rgba(255, 255, 255, 0.6) !important;
  color: #fff !important;
}
.page-container .banner-section .left-wrapper > .act-btn,
.page-container .banner-section .left-wrapper > .cta-btn {
  margin-inline-end: 12px;
  margin-top: 8px;
}
.page-container .za-cta-box {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 20px;
  margin-top: 24px;
}
button:focus, button:focus-visible,
a.act-btn:focus, a.act-btn:focus-visible,
[role="button"]:focus, [role="button"]:focus-visible {
  outline: none;
  box-shadow: none;
}

/*
 * Horizontal clip only on <html>. Do NOT pair overflow-x:clip with
 * overflow-y:visible on the same node — CSS computes oy→auto and kills
 * position:sticky (article left-tab + dashboard scroll-cards).
 */
html {
  overflow-x: clip;
}
body,
.page-container,
.page-clone-root,
.zw-template-inner,
.za-page-wrapper,
main {
  overflow: visible;
}
.sticky-section .scroll-card {
  transition: transform 0.3s ease;
}

/* Spreadsheet progress accordion — dashboard image swap */
.progress-section .step-image {
  display: none;
  opacity: 0;
  transition: opacity 0.35s ease;
}
.progress-section .step-image.active {
  display: block !important;
  opacity: 1 !important;
}
.progress-section .acc-wrap {
  cursor: pointer;
}
`);

  return parts.join('\n\n');
}

async function collectScripts(html, pageUrl, onLog) {
  const scripts = extractTagContents(html, 'script');
  const parts = [];
  const srcUrls = [];

  for (const s of scripts) {
    const src = attrValue(s.attrs, 'src');
    const type = attrValue(s.attrs, 'type').toLowerCase();
    if (type && type !== 'text/javascript' && type !== 'application/javascript' && !type.includes('javascript')) {
      continue;
    }
    if (src) {
      const abs = absUrl(pageUrl, src);
      // Skip heavy site chrome / analytics beacons
      if (/google-analytics|gtag|googletagmanager|facebook\.net|hotjar|zohobar/i.test(abs)) continue;
      srcUrls.push(abs);
    } else if (s.inner.trim()) {
      // Keep page-inline behaviors
      if (/google-analytics|gtag\(|dataLayer/i.test(s.inner)) continue;
      parts.push(`/* inline from ${pageUrl} */\n${sanitizeClonedPageScript(s.inner.trim())}`);
    }
  }

  for (const jsUrl of [...new Set(srcUrls)].slice(0, 16)) {
    try {
      let js = await fetchText(jsUrl, onLog);
      js = sanitizeClonedPageScript(js);
      parts.push(`/* source: ${jsUrl} */\n${js}`);
    } catch (err) {
      onLog?.(`JS skip ${jsUrl}: ${err.message}`);
    }
  }

  if (!parts.length) {
    parts.push('/* Clone: no page scripts extracted — add behaviors in revise if needed. */\n');
  }

  // Motion harness lives in clone-motion.js (loaded after script.js) so live throws
  // cannot prevent HIW reveal / zigzag / report-slider hydration.
  return parts.join('\n\n');
}

/**
 * Live zohoanalytics.js trustedBrandSlider() empties .trust-icon and rewrites
 * logos to root-relative /sites/… paths that 404 off zoho.com — breaks inject.
 *
 * Also patch live 48013.js tail: null CTA queries throw and abort the rest of
 * script.js — motion harness lives in a separate clone-motion.js for isolation.
 */
function sanitizeClonedPageScript(js) {
  let out = String(js || '');
  out = out.replace(
    /document\.addEventListener\(\s*["']DOMContentLoaded["']\s*,\s*trustedBrandSlider\s*\)/g,
    '/* clone: trustedBrandSlider disabled — live CSS sprite marquee kept */'
  );
  out = out.replace(
    /function\s+trustedBrandSlider\s*\(\s*\)\s*\{(?:\s*return;\s*\/\*\s*clone no-op\s*\*\/)*/g,
    'function trustedBrandSlider(){ return; /* clone no-op */'
  );
  // Prefer single vanilla sticky handler in clone-motion.js.
  // Partial replace of the ready-handler leaves `var r=c.length;c.each(...)` which throws.
  out = out.replace(
    /\$\(\s*document\s*\)\.ready\(\s*function\s*\(\s*\)\s*\{\s*var e=\$\(["']\.sticky-section \.each-box-fort["']\)[\s\S]*?\}?\s*\)\s*;/g,
    '/* clone: sticky stack handled by vanilla fallback */'
  );
  out = out.replace(
    /\/\*\s*clone:\s*sticky stack handled by vanilla fallback\s*\*\/\s*var r=c\.length;[\s\S]*?\$\(window\)\.scroll\(function\(\)\{[\s\S]*?\}\)\s*;?\s*\}\)\s*;?/g,
    '/* clone: sticky stack handled by vanilla fallback */'
  );
  out = out.replace(
    /\/\*\s*clone:\s*sticky stack handled by vanilla fallback\s*\*\/\s*var r=c\.length;[\s\S]*?\}\)\s*;\s*(?=const signupUrl|\/\*|\$\(|document\.|\/\/|$)/g,
    '/* clone: sticky stack handled by vanilla fallback */\n'
  );

  return guardDangerousPageInits(out);
}

/** Null-safe CTA / slick / langsrc tail so one throw cannot abort later scripts. */
function guardDangerousPageInits(js) {
  let out = String(js || '');

  out = out.replace(
    /const signupUrl\s*=\s*langsrc\s*\+\s*["']analytics\/signup\.html["']\s*;\s*const signupBtn\s*=\s*document\.querySelector\(\s*["']\.cta-btn\.act-btn["']\s*\)\s*;\s*signupBtn\.addEventListener\(\s*["']click["']\s*,\s*function\s*\(\s*\)\s*\{\s*window\.open\(signupUrl\s*,\s*["']_blank["']\s*\)\s*\}\s*\)\s*;/g,
    'try{var signupUrl=(typeof langsrc!=="undefined"&&langsrc?langsrc:"https://www.zoho.com/")+"analytics/signup.html";var signupBtn=document.querySelector(".cta-btn.act-btn")||document.querySelector("a.cta-btn");if(signupBtn)signupBtn.addEventListener("click",function(){window.open(signupUrl,"_blank")});}catch(_zaSignup){}'
  );

  out = out.replace(
    /document\.getElementById\(\s*["']explore-now-btn["']\s*\)\.addEventListener\(\s*["']click["']\s*,\s*function\s*\(\s*\)\s*\{[\s\S]*?\}\s*\)\s*;/g,
    'try{var _zaExplore=document.getElementById("explore-now-btn");if(_zaExplore)_zaExplore.addEventListener("click",function(){var t=document.getElementById("dashboard-examples");if(t)t.scrollIntoView({behavior:"smooth"})});}catch(_zaEx){}'
  );

  out = out.replace(
    /\$\(\s*["']\.report-slider["']\s*\)\.slick\(\{[\s\S]*?\}\)\s*;/g,
    (m) => {
      const call = m.replace(/;$/, '');
      return `try{if(window.jQuery&&$(".report-slider").children().length){${call}};}catch(_zaSlick){}`;
    }
  );

  return out;
}

function hasArticleToc(html) {
  return /\bclass=["'][^"']*\bleft-tab\b/i.test(String(html || '')) &&
    /\bclass=["'][^"']*\btabsection\b/i.test(String(html || ''));
}

/** Live zohoanalytics.js injects peach CTA into ul#tabs — do it in the clone HTML. */
function ensurePeachTocBanner(html) {
  let out = String(html || '');
  if (!hasArticleToc(out)) return out;

  const peach = `
            <!-- Peach CTA inside scrollable ul (live zohoanalytics.js appends .banner here) -->
            <div class="banner">
              <div class="wrapper">
                <h3>Go from data to insights in minutes using Zoho Analytics</h3>
                <a href="https://www.zoho.com/analytics/signup.html" class="cta-btn act-btn" target="_blank" rel="noopener">Sign up for free</a>
              </div>
            </div>
`;
  // Insert before closing </ul> of #tabs (avoid matching .pre-banner later on the page)
  out = out.replace(
    /(<ul\b[^>]*\bid=["']tabs["'][^>]*>)([\s\S]*?)(<\/ul>)/i,
    (full, open, inner, close) => {
      // Exact class token "banner" — not pre-banner / banner-main
      if (/\bclass=["'][^"']*(?:^|\s)banner(?:\s|["'])/i.test(inner) ||
          /<div\b[^>]*\bclass=["']banner["']/i.test(inner)) {
        return full;
      }
      return open + inner + peach + close;
    }
  );
  return out;
}

function loadArticleTocGoldCss() {
  const snippetPath = path.join(
    config.pipelineRoot,
    'z_workflow',
    'gold-snippets',
    'article-toc-layout.css'
  );
  try {
    if (fs.existsSync(snippetPath)) {
      return fs.readFileSync(snippetPath, 'utf8');
    }
  } catch {
    /* fall through */
  }
  return '';
}

/** Append gold article-TOC sticky rail CSS when .tabsection .left-tab is present. */
function ensureArticleTocCss(css, html) {
  let out = String(css || '');
  if (!hasArticleToc(html)) return out;
  if (out.includes('GOLD — Article TOC layout') || out.includes('article-toc-layout')) {
    return out;
  }
  // Fix legacy overflow pair that kills sticky (older clones)
  out = out.replace(
    /html,\s*body,\s*\n?\.page-container,\s*\n?\.page-clone-root,\s*\n?\.zw-template-inner,\s*\n?\.za-page-wrapper,\s*\n?main\s*\{\s*overflow-x:\s*clip;\s*overflow-y:\s*visible;\s*\}\s*body\s*\{\s*overflow-y:\s*auto;\s*\}/g,
    `html { overflow-x: clip; }
body,
.page-container,
.page-clone-root,
.zw-template-inner,
.za-page-wrapper,
main {
  overflow: visible;
}`
  );
  const gold = loadArticleTocGoldCss();
  if (gold) {
    out += `\n\n/* Clone pipeline — gold-snippets/article-toc-layout.css (sticky left-tab) */\n${gold}\n`;
  }
  return out;
}

function buildCloneMotionJs() {
  return [
    '/* Clone motion harness — loaded AFTER script.js so live throws cannot kill transitions */',
    CLONE_STICKY_STACK_JS,
    CLONE_PROGRESS_ACCORDION_JS,
    CLONE_HIW_REVEAL_JS,
    CLONE_SCROLL_REVEAL_JS,
    CLONE_REPORT_SLIDER_JS,
    CLONE_ARTICLE_TOC_JS,
    getCloneTrustedBrandsJs()
  ].join('\n\n');
}

function ensureCloneMotionScriptTag(html) {
  let out = String(html || '');
  if (/clone-motion\.js/i.test(out)) return out;
  if (/<script\s+src=["']\.\/script\.js["']\s*>\s*<\/script>/i.test(out)) {
    return out.replace(
      /<script\s+src=["']\.\/script\.js["']\s*>\s*<\/script>/i,
      '<script src="./script.js"></script>\n  <script src="./clone-motion.js"></script>'
    );
  }
  if (/<\/body>/i.test(out)) {
    return out.replace(
      /<\/body>/i,
      '  <script src="./script.js"></script>\n  <script src="./clone-motion.js"></script>\n</body>'
    );
  }
  return `${out}\n<script src="./script.js"></script>\n<script src="./clone-motion.js"></script>\n`;
}

function buildIndexHtml({ title, bodyHtml, pageUrl }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="../../source/zohocustom.css" />
  <link rel="stylesheet" href="../../source/product.css" />
  <link rel="stylesheet" href="./style.css" />
  <!-- Cloned from ${escapeHtml(pageUrl)} — structure_mode: clone_webtemplate -->
</head>
<body>
${NAV_FOOTER_PLACEHOLDER}
  <div class="page-container">
${bodyHtml}
  </div>
${NAV_FOOTER_PLACEHOLDER}
  <script src="./script.js"></script>
  <script src="./clone-motion.js"></script>
</body>
</html>
`;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Resolve output/{slug}/ allowing nested probe paths like `_tpl-probe/bi-page`. */
export function cloneOutputDirFor(slug) {
  const parts = String(slug || '')
    .split(/[/\\]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) {
    throw new Error('clone_missing_slug');
  }
  return path.join(config.pipelineRoot, 'output', ...parts);
}

/**
 * Hard gate: cloned output must include scaffold files with real content.
 * @returns {{ ok: true, files: object } | { ok: false, reason: string }}
 */
export function assertCloneOutputComplete(outDir) {
  const required = ['index.html', 'style.css', 'script.js', 'clone-motion.js'];
  const files = {};
  for (const name of required) {
    const fp = path.join(outDir, name);
    if (!fs.existsSync(fp)) {
      return { ok: false, reason: `clone_incomplete: missing ${name}` };
    }
    const bytes = fs.statSync(fp).size;
    files[name] = bytes;
  }
  if (files['index.html'] < 500) {
    return { ok: false, reason: 'clone_incomplete: index.html too small' };
  }
  if (files['style.css'] < 800) {
    return { ok: false, reason: 'clone_incomplete: style.css too small (CSS fetch likely failed)' };
  }
  const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  if (!/\bpage-container\b/i.test(html)) {
    return { ok: false, reason: 'clone_incomplete: no .page-container in index.html' };
  }
  if (!/<section\b/i.test(html)) {
    return { ok: false, reason: 'clone_incomplete: no <section> blocks in index.html' };
  }
  // Protocol-relative leftovers break file:// and some local servers
  if (/src=["']\/\//i.test(html) || /href=["']\/\//i.test(html) || /url\(\s*\/\//i.test(html)) {
    return {
      ok: false,
      reason: 'clone_incomplete: protocol-relative // URLs remain — asset normalize failed'
    };
  }
  return { ok: true, files };
}

/**
 * Fetch live webtemplate and write output/{slug}/{index.html,style.css,script.js,clone-motion.js}.
 * End-to-end: HTML body + linked/inlined CSS (incl. @import) + page JS + motion harness.
 * Keeps live image/banner URLs. Strips header/nav/footer.
 *
 * @param {{ slug: string, sourceUrl: string, pageTitle?: string, onLog?: (line: string) => void }} opts
 * @returns {Promise<{ ok: boolean, reason?: string, files?: string[], outDir?: string, sourceUrl?: string }>}
 */
export async function cloneWebtemplateToOutput(opts) {
  const { slug, sourceUrl, pageTitle, onLog } = opts;
  if (!sourceUrl) {
    return { ok: false, reason: 'clone_missing_source_url: no webtemplate.url on selected template' };
  }
  if (!slug) {
    return { ok: false, reason: 'clone_missing_slug' };
  }

  let html;
  try {
    html = await fetchText(sourceUrl, onLog);
  } catch (err) {
    return {
      ok: false,
      reason:
        `clone_fetch_failed: could not download live webtemplate (${sourceUrl}): ${err.message}. ` +
        'Check network/VPN and that the URL is a public Zoho Analytics marketing page.'
    };
  }

  if (!html || html.length < 200) {
    return { ok: false, reason: `clone_fetch_empty: response too small from ${sourceUrl}` };
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title =
    pageTitle || (titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : String(slug).split(/[/\\]/).pop());

  let bodyHtml = extractMainBody(html);
  bodyHtml = finalizeCloneAssets(bodyHtml, sourceUrl);

  // If we wrapped page-container already in body, avoid double wrap — strip outer page-container
  bodyHtml = bodyHtml.replace(
    /^<div\b[^>]*class=["'][^"']*\bpage-container\b[^"']*["'][^>]*>/i,
    ''
  );

  let styleCss = await collectStylesheets(html, sourceUrl, onLog);
  const scriptJs = await collectScripts(html, sourceUrl, onLog);
  const motionJs = buildCloneMotionJs();

  const outDir = cloneOutputDirFor(slug);
  fs.mkdirSync(outDir, { recursive: true });

  bodyHtml = ensurePeachTocBanner(bodyHtml);
  let indexHtml = buildIndexHtml({ title, bodyHtml, pageUrl: sourceUrl });
  indexHtml = ensurePeachTocBanner(indexHtml);
  indexHtml = restoreScaffoldLinks(indexHtml);
  styleCss = ensureArticleTocCss(styleCss, indexHtml);

  fs.writeFileSync(path.join(outDir, 'index.html'), indexHtml, 'utf8');
  fs.writeFileSync(path.join(outDir, 'style.css'), styleCss, 'utf8');
  fs.writeFileSync(path.join(outDir, 'script.js'), scriptJs, 'utf8');
  fs.writeFileSync(path.join(outDir, 'clone-motion.js'), motionJs, 'utf8');

  // Full finalize pass (CTA CSS · motion tag · asset normalize · TOC gold)
  finalizeCloneOutputFiles({ slug, sourceUrl, onLog });

  const check = assertCloneOutputComplete(outDir);
  if (!check.ok) {
    return { ok: false, reason: check.reason, outDir, sourceUrl };
  }

  const relOut = path.relative(path.join(config.pipelineRoot, 'output'), outDir).replace(/\\/g, '/');
  onLog?.(`Clone written → output/${relOut}/ (index.html · style.css · script.js · clone-motion.js)`);
  onLog?.(`Source: ${sourceUrl}`);
  onLog?.('End-to-end clone OK — live images/banners kept; header/nav/footer stripped.');
  if (hasArticleToc(fs.readFileSync(path.join(outDir, 'index.html'), 'utf8'))) {
    onLog?.('Article TOC: sticky left-tab CSS + peach CTA injected.');
  }

  return {
    ok: true,
    files: ['index.html', 'style.css', 'script.js', 'clone-motion.js'],
    file_bytes: check.files,
    sourceUrl,
    outDir,
    output_path: `output/${relOut}/`
  };
}

export function isCloneStructureMode(mode) {
  return mode === 'clone_webtemplate';
}

/**
 * Re-run asset finalize on an existing clone output (e.g. after copy-fill revise).
 * Also sanitizes live trustedBrandSlider and ensures clone CTA / motion CSS markers.
 * @param {{ slug: string, sourceUrl: string, onLog?: (line: string) => void }} opts
 */
export function finalizeCloneOutputFiles(opts) {
  const { slug, sourceUrl, onLog } = opts;
  let outDir;
  try {
    outDir = cloneOutputDirFor(slug);
  } catch {
    return { ok: false, reason: 'clone_missing_slug' };
  }
  const htmlPath = path.join(outDir, 'index.html');
  const cssPath = path.join(outDir, 'style.css');
  const jsPath = path.join(outDir, 'script.js');

  if (!fs.existsSync(htmlPath)) {
    return { ok: false, reason: 'index.html not found' };
  }

  const pageUrl = sourceUrl || 'https://www.zoho.com/';
  let html = fs.readFileSync(htmlPath, 'utf8');
  let finalized = finalizeCloneAssets(html, pageUrl);
  finalized = restoreScaffoldLinks(finalized);
  finalized = stripExternalScriptTags(finalized);

  // Live trustedBrandSlider is disabled in script.js — hydrate empty sprite shells
  // with absolute zohowebstatic logo <img>s so ANY catalogue clone that ships
  // .za-brandsCounts (white-label, dashboard-examples, finance, …) shows logos.
  // Always re-check after hydrate so a missed/stale write cannot leave 16K shells.
  let tbHydrate = hydrateCloneTrustedBrandsHtml(finalized);
  if (tbHydrate.changed) {
    finalized = tbHydrate.html;
    onLog?.(
      `Clone finalize: Trusted Brands updated (${tbHydrate.reason}) — logos + canonical 22K/4M counts`
    );
  }
  if (needsCloneTrustedBrandsHydrate(finalized)) {
    // Parse edge-case retry (malformed nesting / agent rewrite between passes)
    tbHydrate = hydrateCloneTrustedBrandsHtml(finalized);
    if (tbHydrate.changed) {
      finalized = tbHydrate.html;
      onLog?.(
        `Clone finalize: Trusted Brands retry hydrate (${tbHydrate.reason})`
      );
    }
    if (needsCloneTrustedBrandsHydrate(finalized)) {
      onLog?.(
        'Clone finalize: WARNING — .za-brandsCounts still has empty logo sprites after hydrate; check HTML nesting'
      );
    }
  } else if (/\bza-brandsCounts\b/i.test(finalized)) {
    onLog?.(
      'Clone finalize: Trusted Brands band OK (logos present · counts normalized to 22K/4M)'
    );
  }

  // Ensure scaffold scripts remain at end of body (motion harness AFTER live script.js)
  if (!/<script\s+src=["']\.\/script\.js["']/i.test(finalized)) {
    finalized = finalized.replace(/<\/body>/i, '  <script src="./script.js"></script>\n</body>');
  }
  finalized = ensureCloneMotionScriptTag(finalized);
  finalized = ensurePeachTocBanner(finalized);
  if (finalized !== html) {
    fs.writeFileSync(htmlPath, finalized, 'utf8');
    onLog?.(`Clone finalize: updated index.html (assets · local links · clone-motion.js · article TOC peach CTA · Trusted Brands)`);
  }

  if (fs.existsSync(cssPath)) {
    let css = fs.readFileSync(cssPath, 'utf8');
    let finalizedCss = finalizeCloneAssets(css, pageUrl);
    const needsCloneCss =
      !finalizedCss.includes('act-btn.dwnload-btn') ||
      !finalizedCss.includes('progress-section .step-image.active') ||
      !finalizedCss.includes('za-clone-hiw-safe') ||
      !finalizedCss.includes('Ensure clone scroll transitions') ||
      !finalizedCss.includes('report-slider + ratings two-column') ||
      !finalizedCss.includes('Yellow rating stars') ||
      !finalizedCss.includes('Horizontal clip only on <html>');
    if (needsCloneCss) {
      // Drop older partial clone CTA blocks, then append the full set
      finalizedCss = finalizedCss.replace(
        /\/\* Clone pipeline — CTA visibility[\s\S]*?\.progress-section \.acc-wrap \{[^}]+\}\s*/g,
        ''
      );
      finalizedCss = finalizedCss.replace(
        /\/\* Clone pipeline — CTA visibility[\s\S]*?Ensure clone scroll transitions[\s\S]*?\.hiw-axis::before \{[^}]+\}\s*/g,
        ''
      );
      // Also strip prior hiw-safe-only append without transition block
      finalizedCss = finalizedCss.replace(
        /\/\* za-clone-hiw-safe[\s\S]*?\.hiw-step\.hiw-visible \.hiw-text \{[^}]+\}\s*/g,
        ''
      );
      finalizedCss += `\n${CLONE_PIPELINE_CSS}\n`;
      onLog?.('Clone finalize: appended CTA / sticky / progress / scroll-transition CSS');
    }
    const beforeToc = finalizedCss;
    finalizedCss = ensureArticleTocCss(finalizedCss, finalized);
    if (finalizedCss !== beforeToc) {
      onLog?.('Clone finalize: appended gold article-toc-layout.css (sticky left-tab)');
    }
    // Trusted Brands marquee CSS when live page has .za-brandsCounts (dashboard examples etc.)
    if (
      /\bza-brandsCounts\b/i.test(finalized) &&
      !finalizedCss.includes(CLONE_TB_CSS_MARKER)
    ) {
      finalizedCss += `\n${getCloneTrustedBrandsCss()}\n`;
      onLog?.('Clone finalize: appended Trusted Brands marquee hydrate CSS');
    }
    // branding-section sprite CSS when clone dropped zp-trust-brands-sprite rules
    if (
      needsCloneBrandingSectionCss(finalized, finalizedCss) &&
      !finalizedCss.includes(CLONE_BRANDING_CSS_MARKER)
    ) {
      finalizedCss += `\n${getCloneBrandingSectionCss()}\n`;
      onLog?.('Clone finalize: appended Trusted Brands branding-section sprite CSS');
    }
    if (finalizedCss !== css) {
      fs.writeFileSync(cssPath, finalizedCss, 'utf8');
      onLog?.(`Clone finalize: updated style.css`);
    }
  }

  if (fs.existsSync(jsPath)) {
    let js = fs.readFileSync(jsPath, 'utf8');
    // Strip legacy inlined motion harness from script.js (now in clone-motion.js)
    let next = js
      .replace(/\/\* Clone pipeline — sticky scroll-card stack[\s\S]*?\}\)\(\);\s*/g, '')
      .replace(/\/\* Clone pipeline — spreadsheet progress accordion[\s\S]*?\}\)\(\);\s*/g, '')
      .replace(/\/\* Clone pipeline — how-it-works timeline reveal[\s\S]*?\}\)\(\);\s*/g, '')
      .replace(/\/\* Clone pipeline — data-onscroll[\s\S]*?\}\)\(\);\s*/g, '')
      .replace(/\/\* Clone pipeline — hydrate empty \.report-slider[\s\S]*?\}\)\(\);\s*/g, '');
    next = sanitizeClonedPageScript(next);
    if (next !== js) {
      fs.writeFileSync(jsPath, next, 'utf8');
      onLog?.('Clone finalize: sanitized script.js (null-safe CTA / sticky orphan / no inlined motion)');
    }
  }

  const motionPath = path.join(outDir, 'clone-motion.js');
  fs.writeFileSync(motionPath, buildCloneMotionJs(), 'utf8');
  onLog?.('Clone finalize: wrote clone-motion.js (HIW · zigzag · report-slider · sticky · article TOC · Trusted Brands)');

  return { ok: true, outDir };
}

/** Shared clone CSS appended by collectStylesheets / finalizeCloneOutputFiles */
const CLONE_PIPELINE_CSS = `
/* Clone pipeline — CTA visibility (spreadsheet dwnload-btn + white-label book-btn) */
:root {
  --primary-btn-color: #e42527;
  --color-brand-cta: #e42527;
}
.page-container .act-btn.dwnload-btn,
.page-container .act-btn.book-btn,
.page-container .cta-btn.act-btn {
  display: inline-block !important;
  visibility: visible !important;
  opacity: 1 !important;
  background: var(--primary-btn-color, #e42527);
  color: #fff;
  padding: 13px 30px;
  border-radius: 4px;
  font-size: 17px;
  line-height: 1.5;
  text-transform: uppercase;
  text-decoration: none;
  border: 1px solid transparent;
  cursor: pointer;
}
.page-container .banner-section:has(.dwnload-btn) .cta-btn.act-btn:not(.cal-btn-secondary):not(.vimvideo),
.page-container .za-banner-section:has(.dwnload-btn) .cta-btn.act-btn:not(.cal-btn-secondary):not(.vimvideo) {
  display: none !important;
}
.page-container .act-btn.call-btn,
.page-container .act-btn.banner-outline-btn,
.page-container .cta-btn.cal-btn-secondary,
.page-container .act-btn.cal-btn-secondary {
  display: inline-block !important;
  visibility: visible !important;
  opacity: 1 !important;
  background: transparent !important;
  border: 1.5px solid rgba(0, 0, 0, 0.55) !important;
  color: #000 !important;
  border-radius: 6px;
}
.page-container .banner-section .cta-btn.cal-btn-secondary,
.page-container .za-banner-section .cta-btn.cal-btn-secondary,
.page-container .banner-section .act-btn.banner-outline-btn,
.page-container .za-banner-section .act-btn.banner-outline-btn {
  border-color: rgba(255, 255, 255, 0.6) !important;
  color: #fff !important;
}
.page-container .banner-section .left-wrapper > .act-btn,
.page-container .banner-section .left-wrapper > .cta-btn {
  margin-inline-end: 12px;
  margin-top: 8px;
}
.page-container .za-cta-box {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 20px;
  margin-top: 24px;
}
button:focus, button:focus-visible,
a.act-btn:focus, a.act-btn:focus-visible,
[role="button"]:focus, [role="button"]:focus-visible {
  outline: none;
  box-shadow: none;
}
/*
 * Horizontal clip only on <html>. Do NOT pair overflow-x:clip with
 * overflow-y:visible on the same node — CSS computes oy→auto and kills
 * position:sticky (article left-tab + dashboard scroll-cards).
 */
html {
  overflow-x: clip;
}
body,
.page-container,
.page-clone-root,
.zw-template-inner,
.za-page-wrapper,
main {
  overflow: visible;
}
.sticky-section .scroll-card {
  transition: transform 0.3s ease;
}
.progress-section .step-image {
  display: none;
  opacity: 0;
  transition: opacity 0.35s ease;
}
.progress-section .step-image.active {
  display: block !important;
  opacity: 1 !important;
}
.progress-section .acc-wrap {
  cursor: pointer;
}
/* za-clone-hiw-safe — keep step copy readable after IO adds .hiw-visible */
.how-it-works-section .hiw-step.hiw-visible .hiw-text {
  opacity: 1 !important;
  transform: none !important;
}
/* Ensure clone scroll transitions are visible (IntersectionObserver → .zwe-om) */
.page-container .dashboard-wrapper .main-wrapper .image-wrapper {
  transition: transform 1s ease-in-out;
}
.page-container .dashboard-wrapper .main-wrapper .content-wrapper {
  transition: transform 1s ease-in-out, opacity 1s ease-in-out;
}
.page-container .how-it-works-section .hiw-text {
  transition: opacity 0.65s ease, transform 0.65s ease;
}
.page-container .how-it-works-section .hiw-axis::before {
  transition: border-color 0.5s ease;
}
/* Keep report-slider + ratings two-column (clone) */
.page-container .reported-section .content-wrap {
  display: flex;
  gap: 20px;
  align-items: stretch;
}
.page-container .reported-section .report-slider {
  width: 55%;
  flex: 1 1 55%;
  min-width: 0;
}
.page-container .reported-section .content-wrap .trust-section.rated-section {
  width: 40%;
  flex: 0 0 40%;
  min-height: 320px;
  overflow: auto;
}
.page-container .reported-section .rating-table .rating-sec {
  display: flex;
  align-items: center;
}
@media (max-width: 991px) {
  .page-container .reported-section .content-wrap {
    flex-direction: column;
  }
  .page-container .reported-section .report-slider,
  .page-container .reported-section .content-wrap .trust-section.rated-section {
    width: 100%;
    flex: 1 1 auto;
  }
}
/* Yellow rating stars — live only expands .anim-star under .content-wrap.animated */
.page-container .reported-section .content-wrap.animated .anim-star.svg-sprites.four_half1 {
  width: 90%;
}
.page-container .reported-section .content-wrap.animated .anim-star.svg-sprites.rate1.four_half1 { width: 90%; }
.page-container .reported-section .content-wrap.animated .anim-star.svg-sprites.rate2.four_half1 { width: 88%; }
.page-container .reported-section .content-wrap.animated .anim-star.svg-sprites.rate3.four_half1 { width: 90%; }
.page-container .reported-section .content-wrap.animated .anim-star.svg-sprites.rate4.four_half1 { width: 90%; }
.page-container .reported-section .content-wrap.animated .anim-star.svg-sprites.rate5.four_half1 { width: 93%; }
.page-container .reported-section .content-wrap.animated .anim-star.svg-sprites.rate6.four_half1 { width: 90%; }
.page-container .reported-section .content-wrap.animated .anim-star.svg-sprites.rate7.four_half1 { width: 90%; }
.page-container .reported-section .content-wrap.animated .anim-star.svg-sprites.rate8.four_half1 { width: 90%; }
.page-container .reported-section .content-wrap.animated .anim-star.svg-sprites.rate9.four_half1 { width: 88%; }
`;

const CLONE_STICKY_STACK_JS = `
/* Clone pipeline — sticky scroll-card stack (dashboard movement) */
(function () {
  if (window.__zaCloneStickyInit) return;
  window.__zaCloneStickyInit = true;
  function initStickyStack() {
    var fort = document.querySelector('.sticky-section .each-box-fort');
    if (!fort) return;
    var cards = fort.querySelectorAll('.scroll-card');
    var count = cards.length;
    if (!count) return;
    var starts = [];
    cards.forEach(function (card, i) {
      card.style.top = (i + 1) * 18 + 100 + 'px';
      starts.push(card.getBoundingClientRect().top + window.scrollY);
    });
    function applyScale(index1, amount) {
      var t = index1 !== count ? 1 - (count - index1) * amount : 1;
      cards[index1 - 1].style.transform = 'scale(' + t + ', 1)';
    }
    window.addEventListener('scroll', function () {
      var scrollY = window.scrollY || window.pageYOffset;
      for (var i = 0; i < count; i++) {
        var dist = starts[i] - scrollY;
        var h = cards[i].offsetHeight;
        var cursor = h;
        var n = count > 6 ? 0.0002 : 0.0007;
        while (dist < cursor) {
          applyScale(i + 1, n);
          cursor -= 50;
          n += count > 6 ? 0.0002 : 0.0007;
        }
        if (dist > h + 50) cards[i].style.transform = 'scale(1, 1)';
      }
    }, { passive: true });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initStickyStack);
  } else {
    initStickyStack();
  }
})();
`;

const CLONE_ARTICLE_TOC_JS = `
/* Clone pipeline — article left-tab sticky + scrollspy (cloud-reporting-tools) */
(function () {
  if (window.__zaCloneArticleTocInit) return;
  window.__zaCloneArticleTocInit = true;

  function docTop(el) {
    return el.getBoundingClientRect().top + window.pageYOffset;
  }

  function headerOffset() {
    var header = document.querySelector('.product-header-top');
    return header ? header.offsetHeight : 0;
  }

  function init() {
    var tabs = document.getElementById('tabs');
    var leftTab = document.querySelector('.tabsection .left-tab');
    var rightContent = document.getElementById('right-content');
    if (!tabs || !leftTab || !rightContent) return;

    var isClickScrolling = false;
    var clickScrollTimer = null;
    var ticking = false;

    tabs.querySelectorAll('a[href^="#"]').forEach(function (link) {
      link.addEventListener('click', function (e) {
        var href = link.getAttribute('href');
        if (!href || href.charAt(0) !== '#') return;
        var target = document.querySelector(href);
        if (!target) return;
        e.preventDefault();
        tabs.querySelectorAll('a').forEach(function (a) { a.classList.remove('active'); });
        link.classList.add('active');
        isClickScrolling = true;
        if (clickScrollTimer) clearTimeout(clickScrollTimer);
        window.scrollTo({ top: docTop(target) - 100, behavior: 'smooth' });
        clickScrollTimer = setTimeout(function () { isClickScrolling = false; }, 700);
      });
    });

    function updateStickyNav() {
      if (window.innerWidth <= 1200) {
        leftTab.style.display = 'none';
        return;
      }
      leftTab.style.display = '';
      var tabsection = document.querySelector('.tabsection');
      var contentTop = docTop(rightContent);
      var sectionEnd = tabsection
        ? tabsection.offsetTop + tabsection.offsetHeight - 80
        : Infinity;
      var y = window.pageYOffset;
      if (y >= contentTop - 160 && y < sectionEnd) {
        tabs.classList.add('fixed');
      } else {
        tabs.classList.remove('fixed');
      }
    }

    function updateActiveTab() {
      if (isClickScrolling) return;
      var trigger = window.pageYOffset + headerOffset() + 60;
      var currentId = null;
      tabs.querySelectorAll('a[href^="#"]').forEach(function (a) {
        var id = a.getAttribute('href').slice(1);
        if (!id) return;
        var el = document.getElementById(id);
        if (el && trigger >= docTop(el)) currentId = id;
      });
      if (!currentId) return;
      tabs.querySelectorAll('a').forEach(function (a) {
        a.classList.toggle('active', a.getAttribute('href') === '#' + currentId);
      });
    }

    function onScroll() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        updateStickyNav();
        updateActiveTab();
        ticking = false;
      });
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', updateStickyNav);
    updateStickyNav();
    updateActiveTab();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
`;

const CLONE_HIW_REVEAL_JS = `
/* Clone pipeline — how-it-works: IntersectionObserver → .hiw-visible (slide/fade) */
(function () {
  if (window.__zaCloneHiwRevealInit) return;
  window.__zaCloneHiwRevealInit = true;

  function show(el) {
    if (!el || el.classList.contains('hiw-visible')) return;
    el.classList.add('hiw-visible');
  }

  function initHiw() {
    var steps = document.querySelectorAll('.how-it-works-section .hiw-step');
    if (!steps.length) return;

    if (!('IntersectionObserver' in window)) {
      steps.forEach(show);
      return;
    }

    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        show(entry.target);
        obs.unobserve(entry.target);
      });
    }, {
      root: null,
      // Trigger when ~20% of the step is in the lower viewport (visible transition)
      rootMargin: '0px 0px -12% 0px',
      threshold: [0, 0.15, 0.35]
    });

    // Double-rAF: paint initial opacity:0 / translated state FIRST, then observe
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        steps.forEach(function (step) { obs.observe(step); });
      });
    });

    // Safety only — after many seconds, reveal any still-hidden steps already on screen
    setTimeout(function () {
      steps.forEach(function (step) {
        if (step.classList.contains('hiw-visible')) return;
        var r = step.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) show(step);
      });
    }, 8000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHiw);
  } else {
    initHiw();
  }
})();
`;

const CLONE_SCROLL_REVEAL_JS = `
/* Clone pipeline — [data-onscroll] IntersectionObserver → .zwe-om (zigzag slide-in) */
(function () {
  if (window.__zaCloneScrollRevealInit) return;
  window.__zaCloneScrollRevealInit = true;

  function mark(el) {
    if (!el || el.classList.contains('zwe-om')) return;
    el.classList.add('zwe-ot', 'zwe-om', 'zwe-ob');
  }

  function initScrollReveal() {
    var nodes = document.querySelectorAll('[data-onscroll]');
    if (!nodes.length) return;

    if (!('IntersectionObserver' in window)) {
      nodes.forEach(mark);
      return;
    }

    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        // Prefer observing the animated unit (main-wrapper / section)
        mark(entry.target);
        obs.unobserve(entry.target);
      });
    }, {
      root: null,
      rootMargin: '0px 0px -15% 0px',
      threshold: [0, 0.12, 0.25]
    });

    // Paint initial translate/opacity, then attach observers (enables visible transition)
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        nodes.forEach(function (n) { obs.observe(n); });
      });
    });

    setTimeout(function () {
      nodes.forEach(function (n) {
        if (n.classList.contains('zwe-om')) return;
        var r = n.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 40) mark(n);
      });
    }, 8000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initScrollReveal);
  } else {
    initScrollReveal();
  }
})();
`;

const CLONE_RATING_TABLE_HTML = `<div class="rating-sec"><div class="rating-left"><span data-lazy class="svg-sprites finance-online"></span></div><div class="rating-right"><h5 class="rating-txt"><span class="rating_count"><span class="count">4</span>.<span class="count">4</span></span>/ 5</h5><div class="star-con"><span class="anim-star svg-sprites rate1 four_half1"></span><span class="gray-star svg-sprites"></span></div></div></div><div class="rating-sec"><div class="rating-left"><span data-lazy class="svg-sprites trust-radius"></span></div><div class="rating-right"><h5 class="rating-txt"><span class="count rating_count"><span class="count">8</span>.<span class="count">7</span></span>/ 10</h5><div class="star-con"><span class="anim-star svg-sprites rate2 four_half1"></span><span class="gray-star svg-sprites"></span></div></div></div><div class="rating-sec"><div class="rating-left"><span data-lazy class="svg-sprites pc"></span></div><div class="rating-right"><h5 class="rating-txt"><span class="count rating_count"><span class="count">4</span>.<span class="count">4</span></span>/ 5</h5><div class="star-con"><span class="anim-star svg-sprites rate3 four_half1"></span><span class="gray-star svg-sprites"></span></div></div></div><div class="rating-sec"><div class="rating-left"><span data-lazy class="svg-sprites get-app"></span></div><div class="rating-right"><h5 class="rating-txt"><span class="count rating_count"><span class="count">4</span>.<span class="count">3</span></span>/ 5</h5><div class="star-con"><span class="anim-star svg-sprites rate4 four_half1"></span><span class="gray-star svg-sprites"></span></div></div></div><div class="rating-sec"><div class="rating-left"><span data-lazy class="svg-sprites capterra"></span></div><div class="rating-right"><h5 class="rating-txt"><span class="count rating_count"><span class="count">4</span>.<span class="count">6</span></span>/ 5</h5><div class="star-con"><span class="anim-star svg-sprites rate5 four_half1"></span><span class="gray-star svg-sprites"></span></div></div></div><div class="rating-sec"><div class="rating-left"><span data-lazy class="svg-sprites google-play"></span></div><div class="rating-right"><h5 class="rating-txt"><span class="count rating_count"><span class="count">4</span>.<span class="count">4</span></span>/ 5</h5><div class="star-con"><span class="anim-star svg-sprites rate6 four_half1"></span><span class="gray-star svg-sprites"></span></div></div></div><div class="rating-sec"><div class="rating-left"><span data-lazy class="svg-sprites app-store"></span></div><div class="rating-right"><h5 class="rating-txt"><span class="count rating_count"><span class="count">4</span>.<span class="count">4</span></span>/ 5</h5><div class="star-con"><span class="anim-star svg-sprites rate7 four_half1"></span><span class="gray-star svg-sprites"></span></div></div></div><div class="rating-sec"><div class="rating-left"><span data-lazy class="svg-sprites softeware-suggest"></span></div><div class="rating-right"><h5 class="rating-txt"><span class="count rating_count"><span class="count">4</span>.<span class="count">37</span></span>/ 5</h5><div class="star-con"><span class="anim-star svg-sprites rate8 four_half1"></span><span class="gray-star svg-sprites"></span></div></div></div><div class="rating-sec"><div class="rating-left"><span data-lazy class="svg-sprites gatner"></span></div><div class="rating-right"><h5 class="rating-txt"><span class="count rating_count"><span class="count">8</span>.<span class="count">7</span></span>/ 10</h5><div class="star-con"><span class="anim-star svg-sprites rate9 four_half1"></span><span class="gray-star svg-sprites"></span></div></div></div><div style="clear:both"></div>`;

const CLONE_REPORT_SLIDER_JS = `
/* Clone pipeline — hydrate empty .report-slider + .rating-table (live JS often skips locally) */
(function () {
  if (window.__zaCloneReportSliderInit) return;
  window.__zaCloneReportSliderInit = true;
  var ZOHO = 'https://www.zohowebstatic.com';
  var RATING_HTML = ${JSON.stringify(CLONE_RATING_TABLE_HTML)};
  function absSites(html) {
    return String(html || '').replace(
      /(src|href)=(["'])\\/sites\\//g,
      function (_, attr, q) { return attr + '=' + q + ZOHO + '/sites/'; }
    ).replace(
      /(src|href)=(["'])\\/analytics\\//g,
      function (_, attr, q) { return attr + '=' + q + 'https://www.zoho.com/analytics/'; }
    );
  }
  function ensureReportSlides(slider) {
    if (!slider || slider.querySelector('.aem-report')) return false;
    slider.innerHTML = absSites(
      '<!-- Gartner quotes -->' +
      '<div class="aem-report report3">' +
      '<h3>2026 Gartner® Magic Quadrant™</h3>' +
      '<p>Zoho Analytics has been recognized in the 2026 Gartner® Magic Quadrant™ for ABI Platforms.</p>' +
      '<a href="https://www.zoho.com/analytics/2026-gartner-mq-report.html" target="_blank" class="read-more-link nonlang">Read more</a>' +
      '</div>' +
      '<!-- Barc quotes -->' +
      '<div class="aem-report report1">' +
      '<h3>BARC - The BI &amp; Analytics Survey 24</h3>' +
      '<p>91% of surveyed users recommend Zoho Analytics. Leader in Business Value, Advanced &amp; Predictive Analytics and Ease of Use category in Analysis Focus peer group</p>' +
      '<a href="https://www.zoho.com/analytics/bi-analytics-survey-2024.html" target="_blank" class="read-more-link nonlang">Read more</a>' +
      '</div>' +
      '<!-- Dresner Quotes -->' +
      '<div class="aem-report report1">' +
      '<h3>Dresner Advisory Wisdom of Crowds® Business Intelligence Market Study</h3>' +
      '<p>Zoho yet again rated as a Leader for both customer experience and vendor credibility by Dresner Advisory</p>' +
      '<a href="https://www.zoho.com/analytics/dresner-report-2024.html" target="_blank" class="read-more-link nonlang">Read more</a>' +
      '</div>'
    );
    return true;
  }
  function ensureRatingTable(table) {
    if (!table) return false;
    if (table.querySelector('.rating-sec')) return false;
    table.innerHTML = RATING_HTML;
    return true;
  }
  function animateStars(root) {
    if (!root) return;
    var wrap = root.querySelector('.content-wrap');
    if (!wrap || wrap.classList.contains('animated')) return;
    // Live CSS: .reported-section .content-wrap.animated .anim-star { width: 90% }
    // paint width:0 first, then expand (yellow sprites become visible)
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        wrap.classList.add('animated');
      });
    });
  }
  function initStarReveal(root) {
    if (!root || root.__zaStarObs) return;
    root.__zaStarObs = true;
    function kick() { animateStars(root); }
    if (!('IntersectionObserver' in window)) {
      kick();
      return;
    }
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        kick();
        obs.unobserve(entry.target);
      });
    }, { root: null, rootMargin: '0px 0px -10% 0px', threshold: 0.2 });
    obs.observe(root);
    // Safety if already on screen
    setTimeout(function () {
      var r = root.getBoundingClientRect();
      if (r.top < window.innerHeight && r.bottom > 0) kick();
    }, 1200);
  }
  function initSlick(slider) {
    if (!slider || !slider.querySelector('.aem-report')) return;
    var $ = window.jQuery || window.$;
    if (!$ || !$.fn || !$.fn.slick) return;
    var $el = $(slider);
    try {
      if ($el.hasClass('slick-initialized')) $el.slick('unslick');
    } catch (e) { /* ignore */ }
    $el.slick({
      infinite: true,
      slidesToShow: 1,
      slidesToScroll: 1,
      centerPadding: '60px',
      autoplay: true,
      dots: true,
      arrows: false,
      speed: 1000,
      fade: true,
      adaptiveHeight: true
    });
  }
  function run() {
    var root = document.querySelector('.reported-section');
    var slider = (root && root.querySelector('.report-slider')) ||
      document.querySelector('.report-slider');
    var table = (root && root.querySelector('.rating-table')) ||
      document.querySelector('.rating-table');
    ensureReportSlides(slider);
    ensureRatingTable(table);
    initSlick(slider);
    initStarReveal(root);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(run, 50); });
  } else {
    setTimeout(run, 50);
  }
  // Live zohoanalytics may clear then fail — re-hydrate once
  setTimeout(run, 800);
  setTimeout(run, 2000);
})();
`;

const CLONE_PROGRESS_ACCORDION_JS = `
/* Clone pipeline — spreadsheet progress accordion image swap */
(function () {
  if (window.__zaCloneProgressInit) return;
  window.__zaCloneProgressInit = true;
  function initProgressAcc() {
    var root = document.querySelector('.progress-section');
    if (!root) return;
    var wraps = root.querySelectorAll('.acc-wrap');
    var images = root.querySelectorAll('.step-image');
    if (!wraps.length || !images.length) return;
    var timer = null;
    function show(index) {
      wraps.forEach(function (w, i) { w.classList.toggle('current', i === index); });
      images.forEach(function (img, i) { img.classList.toggle('active', i === index); });
    }
    function next() {
      var cur = root.querySelector('.acc-wrap.current');
      var idx = cur ? Array.prototype.indexOf.call(wraps, cur) : 0;
      show((idx + 1) % wraps.length);
    }
    function start() {
      clearInterval(timer);
      timer = setInterval(next, 8000);
    }
    wraps.forEach(function (wrap, idx) {
      wrap.addEventListener('click', function () {
        clearInterval(timer);
        show(idx);
        start();
      });
    });
    if (!root.querySelector('.acc-wrap.current')) show(0);
    if (!root.querySelector('.step-image.active') && images[0]) {
      images[0].classList.add('active');
    }
    if ('IntersectionObserver' in window) {
      var obs = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) start();
          else clearInterval(timer);
        });
      }, { threshold: 0.1 });
      obs.observe(root);
    } else {
      start();
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initProgressAcc);
  } else {
    initProgressAcc();
  }
})();
`;

