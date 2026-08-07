/**
 * Clone hydrate — Trusted Brands (analyse live shell on every catalogue clone)
 *
 * Two live patterns:
 * 1) .za-brandsCounts marquee — live trustedBrandSlider() fills .trust-icon with
 *    <img>s; clone disables that JS → empty .tb-iconN sprites. Hydrate → absolute
 *    zohowebstatic logos + tb-track + 22K/4M.
 * 2) .branding-section grid — live CSS sprites (zp-trust-brands-sprite). If clone
 *    CSS dropped the sprite sheet, tag data-tb-variant + append inject CSS.
 *
 * ★ Trusted Brands inject stays OFF on clone_webtemplate — this keeps the live band.
 */

import { DEFAULT_BRAND_LIST, BRAND_STATS } from './brands-data.js';
import {
  resolveBrandImgPath,
  SLICK_STEP_PX,
  SLICK_STEP_MS,
  COUNT_ANIMATION_MS
} from './marquee-template.js';
import { buildBrandingSectionSnippet } from './branding-section-template.js';

export const CLONE_TB_CSS_MARKER = 'Clone pipeline — Trusted Brands marquee hydrate';
export const CLONE_TB_JS_MARKER = 'Clone pipeline — Trusted Brands marquee init';
export const CLONE_BRANDING_CSS_MARKER =
  'Clone pipeline — Trusted Brands branding-section sprite hydrate';

/** Canonical marquee count endpoints (not live dashboard-examples 16K/3M). */
export const CANONICAL_CUSTOMERS = BRAND_STATS.customers.value; // '22'
export const CANONICAL_USERS = BRAND_STATS.users.value; // '4'

/**
 * Force .za-brandsCounts counters to global endpoint 22K Customers / 4M Users.
 * Live dashboard-examples clones often ship stale 16K/3M from the marketing page.
 * @param {string} html
 * @returns {{ html: string, changed: boolean }}
 */
export function normalizeCloneBrandStats(html) {
  if (!/\bza-brandsCounts\b/i.test(html || '') && !/\bza-cust-counts\b/i.test(html || '')) {
    return { html, changed: false };
  }

  let out = String(html);
  const before = out;

  // <span class="counts" za-thousand-customers …>16</span>K  → 22
  out = out.replace(
    /(<span\b[^>]*\bza-thousand-customers\b[^>]*>)\s*\d+\s*(<\/span>)/gi,
    `$1${CANONICAL_CUSTOMERS}$2`
  );
  out = out.replace(
    /(<span\b[^>]*\bza-thousand-customers\b[^>]*\bdata-target=["'])\d+(["'])/gi,
    `$1${CANONICAL_CUSTOMERS}$2`
  );

  // <span class="counts" za-million-users …>3</span>M  → 4
  out = out.replace(
    /(<span\b[^>]*\bza-million-users\b[^>]*>)\s*\d+\s*(<\/span>)/gi,
    `$1${CANONICAL_USERS}$2`
  );
  out = out.replace(
    /(<span\b[^>]*\bza-million-users\b[^>]*\bdata-target=["'])\d+(["'])/gi,
    `$1${CANONICAL_USERS}$2`
  );

  // branding-section counters (.ec-num)
  out = out.replace(
    /(<span\b[^>]*\bclass=["'][^"']*\bec-num\b[^"']*["'][^>]*\bza-thousand-customers\b[^>]*>)\s*\d+\s*(<\/span>)/gi,
    `$1${CANONICAL_CUSTOMERS}$2`
  );
  out = out.replace(
    /(<span\b[^>]*\bza-thousand-customers\b[^>]*\bclass=["'][^"']*\bec-num\b[^"']*["'][^>]*>)\s*\d+\s*(<\/span>)/gi,
    `$1${CANONICAL_CUSTOMERS}$2`
  );
  out = out.replace(
    /(<span\b[^>]*\bclass=["'][^"']*\bec-num\b[^"']*["'][^>]*\bza-million-users\b[^>]*>)\s*\d+\s*(<\/span>)/gi,
    `$1${CANONICAL_USERS}$2`
  );
  out = out.replace(
    /(<span\b[^>]*\bza-million-users\b[^>]*\bclass=["'][^"']*\bec-num\b[^"']*["'][^>]*>)\s*\d+\s*(<\/span>)/gi,
    `$1${CANONICAL_USERS}$2`
  );

  // Prefer "Users" label next to million counter (live sometimes says Members)
  out = out.replace(
    /(za-million-users[\s\S]{0,120}<p>)Members(<\/p>)/i,
    `$1Users$2`
  );

  return { html: out, changed: out !== before };
}

/**
 * Build doubled logo span list for continuous marquee.
 * @param {Array<{_imgPath:string,_imgWidth?:number}>} brands
 */
export function buildCloneBrandLogoSpans(brands = DEFAULT_BRAND_LIST) {
  const all = [...brands, ...brands];
  return all
    .map(({ _imgPath, _imgWidth }) => {
      const src = resolveBrandImgPath(_imgPath);
      const w = _imgWidth || 100;
      const logoName = String(_imgPath).split('/').pop().replace(/\.[^.]+$/, '');
      const name = logoName.replace(/-/g, ' ');
      return ` <span class="ae-icon"><img src="${src}" width="${w}" height="auto" alt="${name} logo" loading="lazy"></span>`;
    })
    .join('');
}

/**
 * True when .za-brandsCounts exists but logo track has no real <img> logos
 * (empty sprite spans only).
 * @param {string} html
 */
export function needsCloneTrustedBrandsHydrate(html) {
  if (!/\bza-brandsCounts\b/i.test(html || '')) return false;
  const block = extractZaBrandsBlock(html);
  if (!block) return false;
  const trust = block.match(
    /<div\b[^>]*\bclass=["'][^"']*\btrust-icon\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
  );
  if (!trust) return true;
  const inner = trust[1] || '';
  if (/<img\b/i.test(inner)) return false;
  return true;
}

function extractZaBrandsBlock(html) {
  const openRe =
    /<(div|section)\b[^>]*\bclass=["'][^"']*\bza-brandsCounts\b[^"']*["'][^>]*>/i;
  const m = html.match(openRe);
  if (!m || m.index == null) return null;
  const tag = m[1];
  const start = m.index;
  const afterOpen = start + m[0].length;
  const tagRe = new RegExp(`</?${tag}\\b[^>]*>`, 'gi');
  let depth = 1;
  tagRe.lastIndex = afterOpen;
  let tm;
  while ((tm = tagRe.exec(html)) !== null) {
    if (new RegExp(`^</${tag}`, 'i').test(tm[0])) depth -= 1;
    else depth += 1;
    if (depth === 0) {
      return html.slice(start, tm.index + tm[0].length);
    }
  }
  return null;
}

/**
 * Fill empty .za-brandsCounts .trust-icon with absolute logo imgs + tb-track class.
 * @param {string} html
 * @param {Array} [brands]
 * @returns {{ html: string, changed: boolean, reason?: string }}
 */
/**
 * Tag live .branding-section with data-tb-variant so inject CSS selectors apply.
 * @param {string} html
 */
export function ensureBrandingSectionVariantAttr(html) {
  if (!/\bbranding-section\b/i.test(html || '')) {
    return { html, changed: false };
  }
  if (/data-tb-variant=["']branding-section["']/i.test(html)) {
    return { html, changed: false };
  }
  const next = String(html).replace(
    /<(section|div)\b([^>]*\bclass=["'][^"']*\bbranding-section\b[^"']*["'][^>]*)>/i,
    (full, tag, attrs) => {
      if (/data-tb-variant=/i.test(attrs)) return full;
      return `<${tag}${attrs} data-tb-variant="branding-section">`;
    }
  );
  return { html: next, changed: next !== html };
}

/**
 * True when clone HTML has branding-section sprites but CSS lacks the sprite sheet.
 * @param {string} html
 * @param {string} css
 */
export function needsCloneBrandingSectionCss(html, css = '') {
  if (!/\bbranding-section\b/i.test(html || '')) return false;
  if (!/\bzicon-ikea\b/i.test(html || '')) return false;
  return !/zp-trust-brands-sprite/i.test(css || '');
}

/** CSS for live .branding-section clones missing sprite rules (from inject template). */
export function getCloneBrandingSectionCss() {
  const snip = buildBrandingSectionSnippet();
  const m = String(snip).match(/<style>([\s\S]*?)<\/style>/i);
  const body = m ? m[1].trim() : '';
  return `/* ${CLONE_BRANDING_CSS_MARKER} */\n${body}\n`;
}

/**
 * Fill empty brand bands found on the cloned page (marquee and/or branding-section).
 * @param {string} html
 * @param {Array} [brands]
 * @returns {{ html: string, changed: boolean, reason?: string }}
 */
export function hydrateCloneTrustedBrandsHtml(html, brands = DEFAULT_BRAND_LIST) {
  const hasMarquee = /\bza-brandsCounts\b/i.test(html || '');
  const hasBranding = /\bbranding-section\b/i.test(html || '');
  if (!hasMarquee && !hasBranding) {
    return { html, changed: false, reason: 'no_trusted_brands_band' };
  }

  // Always normalize counts to global 22K / 4M endpoint
  const stats = normalizeCloneBrandStats(html);
  let working = stats.html;
  let changed = stats.changed;
  const reasons = [];
  if (stats.changed) reasons.push('normalized_stats_22k_4m');

  if (hasBranding) {
    const tagged = ensureBrandingSectionVariantAttr(working);
    if (tagged.changed) {
      working = tagged.html;
      changed = true;
      reasons.push('branding_section_variant_attr');
    }
  }

  if (!hasMarquee) {
    return {
      html: working,
      changed,
      reason: reasons.length ? reasons.join('+') : 'branding_section_only'
    };
  }

  const block = extractZaBrandsBlock(working);
  if (!block) {
    return {
      html: working,
      changed,
      reason: reasons.length ? reasons.join('+') : 'block_parse_failed'
    };
  }

  const trustRe =
    /(<div\b[^>]*\bclass=["'][^"']*\btrust-icon\b[^"']*["'][^>]*>)([\s\S]*?)(<\/div>)/i;
  const tm = block.match(trustRe);
  if (!tm) {
    return {
      html: working,
      changed,
      reason: reasons.length ? reasons.join('+') : 'no_trust_icon'
    };
  }

  const inner = tm[2] || '';
  if (/<img\b/i.test(inner)) {
    // Ensure tb-track for marquee CSS even when imgs already present
    let nextBlock = block;
    if (!/\btb-track\b/i.test(tm[1])) {
      nextBlock = block.replace(trustRe, (_, open, _inner, close) => {
        const openTracked = open.replace(
          /class=(["'])([^"']*)\1/i,
          (_m, q, cls) => `class=${q}${cls} tb-track${q}`
        );
        return openTracked + _inner + close;
      });
      if (nextBlock !== block) {
        working = working.replace(block, nextBlock);
        changed = true;
        reasons.push('added_tb_track');
      }
    }
    return {
      html: working,
      changed,
      reason: reasons.length ? reasons.join('+') : 'already_has_imgs'
    };
  }

  const logos = buildCloneBrandLogoSpans(brands);
  const nextBlock = block.replace(trustRe, (_, open, _inner, close) => {
    let openTracked = open;
    if (!/\btb-track\b/i.test(open)) {
      openTracked = open.replace(
        /class=(["'])([^"']*)\1/i,
        (_m, q, cls) => `class=${q}${cls} tb-track${q}`
      );
    }
    return `${openTracked}\n${logos}\n${close}`;
  });

  if (nextBlock !== block) {
    working = working.replace(block, nextBlock);
    changed = true;
    reasons.push('hydrated_logos');
  }

  return {
    html: working,
    changed,
    reason: reasons.length ? reasons.join('+') : 'noop'
  };
}

/** CSS required when live sprite / sheet CSS is missing from clone style.css */
export function getCloneTrustedBrandsCss() {
  return `/* ${CLONE_TB_CSS_MARKER} */
.za-brandsCounts {
  position: relative;
  z-index: 1;
}
.za-brandsCounts .brand-wrapper {
  overflow: hidden;
  position: relative;
}
.za-brandsCounts .trusted-icon-wrap,
.za-brandsCounts .trust-icon-wrap {
  overflow: hidden;
  display: flex;
  width: 100%;
  min-height: 100px;
}
.za-brandsCounts .trust-icon,
.za-brandsCounts .tb-track {
  margin: 0 !important;
  padding: 0 !important;
  display: flex !important;
  align-items: center;
  width: max-content !important;
  will-change: transform;
  background: transparent !important;
}
@keyframes za-clone-tb-scroll {
  0% { transform: translate3d(0, 0, 0); }
  100% { transform: translate3d(var(--tb-scroll-end, -50%), 0, 0); }
}
.za-brandsCounts .tb-track.tb-track--playing {
  animation: za-clone-tb-scroll var(--tb-marquee-duration, 90s) linear infinite;
}
.za-brandsCounts .tb-track.tb-track--playing:hover {
  animation-play-state: paused;
}
.za-brandsCounts .trust-icon .ae-icon {
  margin: 0 150px 0 0 !important;
  font-size: 0;
  display: inline-flex !important;
  align-items: center;
  min-height: 100px;
  flex-shrink: 0;
  opacity: 1 !important;
  float: none;
}
.za-brandsCounts .trust-icon .ae-icon img {
  display: block !important;
  max-width: none;
  height: auto;
  object-fit: contain;
  opacity: 1 !important;
  transform: scale(1.15);
}
@media only screen and (max-width: 576px) {
  .za-brandsCounts .trust-icon .ae-icon {
    margin: 0 60px 0 0 !important;
    min-height: 64px;
  }
}
`;
}

/** Marquee + count-up init (same behaviour as inject snippet; scoped to clone). */
export function getCloneTrustedBrandsJs() {
  return `
/* ${CLONE_TB_JS_MARKER} */
(function () {
  if (window.__zaCloneTrustedBrandsInit) return;
  window.__zaCloneTrustedBrandsInit = true;

  var SLICK_STEP_PX = ${SLICK_STEP_PX};
  var SLICK_STEP_MS = ${SLICK_STEP_MS};
  var COUNT_DURATION = ${COUNT_ANIMATION_MS};

  function startMarquee(trustWrap, track) {
    if (!trustWrap || !track || track.classList.contains('tb-track--playing')) return;
    var oneSetWidth = track.scrollWidth / 2;
    if (!oneSetWidth || !isFinite(oneSetWidth)) oneSetWidth = track.scrollWidth || 2400;
    var durationMs = Math.round((oneSetWidth / SLICK_STEP_PX) * SLICK_STEP_MS);
    track.style.setProperty('--tb-scroll-end', '-' + oneSetWidth + 'px');
    track.style.setProperty('--tb-marquee-duration', durationMs + 'ms');
    track.classList.add('tb-track--playing');
  }

  function initMarquee() {
    var trustWrap = document.querySelector('.za-brandsCounts .trusted-icon-wrap')
      || document.querySelector('.za-brandsCounts .trust-icon-wrap');
    var track = document.querySelector('.za-brandsCounts .tb-track')
      || document.querySelector('.za-brandsCounts .trust-icon');
    if (!trustWrap || !track) return;
    if (!track.classList.contains('tb-track')) track.classList.add('tb-track');

    if ('IntersectionObserver' in window) {
      var obs = new IntersectionObserver(function (entries, o) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          startMarquee(trustWrap, track);
          o.disconnect();
        });
      }, { threshold: 0, rootMargin: '0px 0px -10% 0px' });
      obs.observe(trustWrap);
    } else {
      startMarquee(trustWrap, track);
    }
  }

  function animateCount(el, start, end, duration) {
    var startTime = null;
    function step(ts) {
      if (!startTime) startTime = ts;
      var progress = Math.min((ts - startTime) / duration, 1);
      el.textContent = String(Math.floor(progress * (end - start) + start));
      if (progress < 1) window.requestAnimationFrame(step);
    }
    window.requestAnimationFrame(step);
  }

  function initCounts() {
    var countsWrap = document.querySelector('.za-brandsCounts .za-cust-counts[data-onscroll]')
      || document.querySelector('.za-brandsCounts .za-cust-counts');
    if (!countsWrap) return;
    var ran = false;
    function run() {
      if (ran) return;
      ran = true;
      countsWrap.querySelectorAll('.counts').forEach(function (el) {
        var target = parseInt(el.getAttribute('data-target') || el.textContent, 10);
        if (!target || !isFinite(target)) return;
        el.textContent = '1';
        animateCount(el, 1, target, COUNT_DURATION);
      });
    }
    if ('IntersectionObserver' in window) {
      var obs = new IntersectionObserver(function (entries, o) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          run();
          o.disconnect();
        });
      }, { threshold: 0.4 });
      obs.observe(countsWrap);
    } else {
      run();
    }
  }

  function boot() {
    initMarquee();
    initCounts();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
`;
}
