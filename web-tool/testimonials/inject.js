// testimonials/inject.js
// Post-compose injection — customer stories CONTENT placeholders (marquee cards).

import fs from 'node:fs';
import {
  buildTestimonialsSnippet,
  stripTestimonialsBlock,
  stripAgentCustomerStories,
  TESTIMONIALS_START_MARKER
} from './testimonials-template.js';

/**
 * Insert before report-slider / #conclusion / FAQ — after mid-page content.
 */
function findInsertPoint(html) {
  const report = html.match(/<!--\s*REPORT SLIDER SECTION/i)
    || html.match(/<section[^>]*class=["'][^"']*\breported-section\b[^"']*["'][^>]*>/i);
  if (report && typeof report.index === 'number') {
    return { index: report.index, placement: 'before-report-slider' };
  }

  const conclusion = html.match(/<section[^>]*\bid=["']conclusion["'][^>]*>/i);
  if (conclusion && typeof conclusion.index === 'number') {
    return { index: conclusion.index, placement: 'before-conclusion' };
  }

  const faq = html.match(/<section[^>]*class=["'][^"']*\bfaq-section\b[^"']*["'][^>]*>/i);
  if (faq && typeof faq.index === 'number') {
    return { index: faq.index, placement: 'before-faq' };
  }

  const bodyClose = html.search(/<\/body>/i);
  if (bodyClose !== -1) {
    return { index: bodyClose, placement: 'before-body-close' };
  }

  return { index: html.length, placement: 'append' };
}

/**
 * Whether this run should receive the testimonials content inject.
 * Skip what-is-BI (header-only). Enable when composite/HTML needs customer stories.
 */
export function shouldInjectTestimonials({ archetype, html, composite }) {
  if (archetype === 'what-is-business-intelligence') return false;

  // Article stacked quote cards — agent composes .za-inner-testimonials (do NOT inject marquee)
  if (archetype === 'embedded-sales-analytics') return false;
  const order = composite?.section_order || [];
  if (order.some((s) => s.class === 'za-inner-testimonials')) return false;
  if (
    /\bza-inner-testimonials\b/i.test(html || '') &&
    !/\btestimonials-section\b/i.test(html || '') &&
    !/\bza-custories-section\b/i.test(html || '')
  ) {
    return false;
  }

  const wants =
    order.some(
      (s) =>
        s.class === 'testimonials-section' ||
        s.class === 'za-custories-section' ||
        (s.type === 'testimonials' && s.class !== 'za-inner-testimonials')
    ) ||
    /za-custories-section|testimonials-section/i.test(html || '');

  // Header-only placeholder_only with no cards intended
  const headerOnly = order.some(
    (s) =>
      (s.class === 'testimonials-section' || s.type === 'testimonials') &&
      s.placeholder_only === true &&
      /header|see all|no card/i.test(String(s.pattern_notes || ''))
  );
  if (headerOnly && archetype === 'what-is-business-intelligence') return false;

  return Boolean(wants);
}

export function injectTestimonialsIntoHtml(html, opts = {}) {
  let cleaned = stripTestimonialsBlock(html);
  cleaned = stripAgentCustomerStories(cleaned);
  const snippet = buildTestimonialsSnippet(opts);
  const { index, placement } = findInsertPoint(cleaned);
  const updated = cleaned.slice(0, index) + '\n' + snippet + '\n' + cleaned.slice(index);
  return { html: updated, placement };
}

export function verifyTestimonialsInject(html) {
  const errors = [];
  const warnings = [];
  if (!html.includes(TESTIMONIALS_START_MARKER)) {
    errors.push('Missing auto-injected testimonials marker comments');
  }
  if (!/class=["'][^"']*\btestimonials-section\b/i.test(html)) {
    errors.push('Missing .testimonials-section');
  }
  const boxes = (html.match(/class=["'][^"']*\bzwc-nav-box\b/g) || []).length;
  if (boxes < 6) {
    errors.push(`Expected ≥6 .zwc-nav-box content cards, found ${boxes}`);
  }
  if (/za-custories-section/i.test(html) && /&nbsp;/.test(html)) {
    warnings.push('Hollow za-custories overall placeholders may still be present');
  }
  if (!/prezohoweb\.zoho\.com/i.test(html)) {
    warnings.push('No prezohoweb photo placeholders in testimonials');
  }
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Inject into output/{slug}/index.html
 */
export function injectTestimonialsFile(htmlPath, opts = {}) {
  if (!fs.existsSync(htmlPath)) {
    return { ok: false, reason: `Missing ${htmlPath}` };
  }
  const raw = fs.readFileSync(htmlPath, 'utf8');
  const { html, placement } = injectTestimonialsIntoHtml(raw, opts);
  fs.writeFileSync(htmlPath, html, 'utf8');
  const verify = verifyTestimonialsInject(html);
  return { ok: verify.ok, placement, verify, reason: verify.errors.join('; ') };
}
