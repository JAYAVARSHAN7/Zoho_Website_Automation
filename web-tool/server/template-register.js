/**
 * One-shot clone-template registration.
 *
 * Input can be:
 *  - Live Zoho Analytics URL → sitemap lookup (or live fetch) → catalogue card
 *  - Writer doc URL → Writer API extract → same Auto-detect as New build
 *    (`resolveArchetype` / validate:brief) → live gold URL → register that
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.js';
import {
  invalidatePageTemplatesCache,
  loadPageTemplates,
  readCatalogRaw,
  writeCatalogRaw,
  loadCompositesRaw,
  writeCompositesRaw
} from './page-templates.js';
import { analyzeLiveWebtemplate } from '../../z_workflow/scripts/audit-webtemplate-sitemap.mjs';
import { extractWriterViaApi } from './writer-api.js';
import { resolveArchetype } from '../../z_workflow/scripts/composite-utils.mjs';
import { cloneWebtemplateToOutput } from './clone-webtemplate.js';

/** Article-TOC / comparison-guide compose gold maps to this live page. */
const ARTICLE_TOC_LIVE_GOLD = 'https://www.zoho.com/analytics/cloud-reporting-tools.html';

/** Probe clones live under output/_tpl-probe/{slug}/ — must succeed before catalogue write. */
function probeSlugFor(slug) {
  return `_tpl-probe/${String(slug || 'page').replace(/^_tpl-probe\//, '')}`;
}

const SITEMAP_PATH = path.join(config.pipelineRoot, 'webtemplate', 'sitemap-categorized.json');

export function isWriterUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return /(^|\.)writer\.zoho\.(com|in|eu|com\.au|jp)$/i.test(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Canonicalize live marketing URLs for sitemap / catalogue matching.
 * Fixes common paste mistakes (spaces / %20 in path → hyphens).
 */
export function normalizeLiveTemplateUrl(raw) {
  let trimmed = String(raw || '').trim();
  if (!trimmed) {
    const err = new Error('Paste a live Zoho Analytics page URL or a Writer document URL.');
    err.code = 'invalid_url';
    throw err;
  }

  // Spaces in path (e.g. "what is business intelligence.html") → hyphens
  trimmed = trimmed.replace(
    /^(https?:\/\/[^/]+)(\/[^?#]*)/i,
    (_, origin, pathname) => origin + pathname.replace(/[\s_]+/g, '-').replace(/-+/g, '-')
  );

  let u;
  try {
    u = new URL(trimmed);
  } catch {
    const err = new Error('Invalid URL. Use a full https:// link.');
    err.code = 'invalid_url';
    throw err;
  }
  if (!/^https?:$/i.test(u.protocol)) {
    const err = new Error('URL must be http(s).');
    err.code = 'invalid_url';
    throw err;
  }
  if (isWriterUrl(trimmed)) {
    const err = new Error('Expected a live marketing page URL, not a Writer document.');
    err.code = 'writer_url_not_allowed';
    throw err;
  }

  // Decode %20 etc. in pathname, then hyphenate leftover spaces
  try {
    u.pathname = decodeURIComponent(u.pathname)
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/\/-+/g, '/');
  } catch {
    /* keep pathname */
  }

  u.hash = '';
  u.search = '';
  if (/^zoho\.com$/i.test(u.hostname)) u.hostname = 'www.zoho.com';
  let href = u.toString();
  if (href.endsWith('/')) href = href.slice(0, -1);
  return href;
}

function slugFromUrl(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    let last = parts[parts.length - 1] || 'page';
    last = last.replace(/\.html?$/i, '');
    if (parts.length >= 2 && parts[parts.length - 2] === 'dashboard-examples') {
      return `dashboard-examples-${last}`;
    }
    return last || 'page';
  } catch {
    return 'page';
  }
}

function titleFromSlug(slug) {
  return String(slug)
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function archetypeIdFromSlug(slug) {
  const base = String(slug || 'page').replace(/-landing$/i, '');
  return `${base}-landing`;
}

function urlsMatch(a, b) {
  try {
    const na = normalizeLiveTemplateUrl(a);
    const nb = normalizeLiveTemplateUrl(b);
    return na.toLowerCase() === nb.toLowerCase();
  } catch {
    return String(a || '').replace(/\/$/, '') === String(b || '').replace(/\/$/, '');
  }
}

let _sitemapCache = null;
let _sitemapMtime = null;

function loadSitemapFlat() {
  try {
    const st = fs.statSync(SITEMAP_PATH);
    if (_sitemapCache && _sitemapMtime === st.mtimeMs) return _sitemapCache;
    const raw = JSON.parse(fs.readFileSync(SITEMAP_PATH, 'utf8'));
    const flat = [];
    for (const [category, entries] of Object.entries(raw)) {
      if (category.startsWith('_') || !Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (entry?.url) flat.push({ ...entry, category });
      }
    }
    _sitemapCache = flat;
    _sitemapMtime = st.mtimeMs;
    return flat;
  } catch {
    _sitemapCache = [];
    _sitemapMtime = null;
    return [];
  }
}

export function findSitemapEntry(url) {
  const normalized = normalizeLiveTemplateUrl(url);
  const flat = loadSitemapFlat();
  return flat.find((e) => urlsMatch(e.url, normalized)) || null;
}

/** Find an existing clone catalogue card for an Auto-detect archetype id. */
export function findCatalogForArchetype(archetypeId) {
  const id = String(archetypeId || '');
  if (!id) return null;
  const catalog = readCatalogRaw();
  return (
    (catalog.templates || []).find(
      (t) =>
        t.id === id ||
        t.archetype === id ||
        t.id === `${id}-landing` ||
        (id.endsWith('-landing') &&
          (t.id === id.replace(/-landing$/, '') || t.archetype === id.replace(/-landing$/, '')))
    ) || null
  );
}

/**
 * Compose-only Auto-detect archetypes (no live URL) → nearest catalogue clone card.
 * New build composes these; Template Integration needs a live page — use the family gold.
 */
const COMPOSE_CLONE_FAMILY = {
  'dashboard-examples-landing-finance': 'dashboard-examples-landing-sales',
  'dashboard-examples-landing-hr': 'dashboard-examples-landing-sales',
  'dashboard-examples-landing': 'dashboard-examples-landing-sales',
  'embedded-sales-analytics': 'cloud-reporting-tools-landing',
  'comparison-guide': 'cloud-reporting-tools-landing'
};

/**
 * When Auto-detect picks a compose-only archetype, resolve the family live clone card.
 * @returns {null | { catalog: object, via: string }}
 */
export function findFamilyCloneCatalog(archetypeId) {
  const id = String(archetypeId || '');
  if (!id) return null;
  const catalog = readCatalogRaw();
  const templates = catalog.templates || [];

  const byId = (want) =>
    templates.find(
      (t) => (t.id === want || t.archetype === want) && t.webtemplate?.url
    ) || null;

  const mapped = COMPOSE_CLONE_FAMILY[id];
  if (mapped) {
    const hit = byId(mapped);
    if (hit) return { catalog: hit, via: `compose family map → ${mapped}` };
  }

  // Any dashboard-examples-* variant → Dashboard Examples sales live page
  if (/^dashboard-examples/i.test(id)) {
    const hit =
      byId('dashboard-examples-landing-sales') ||
      templates.find(
        (t) =>
          t.webtemplate?.url &&
          (t.kind === 'dashboard-examples' ||
            /^dashboard-examples/i.test(t.id || '') ||
            /dashboard-examples/i.test(t.webtemplate?.url || ''))
      );
    if (hit) {
      return {
        catalog: hit,
        via: `dashboard-examples family → ${hit.id}`
      };
    }
  }

  // Article-TOC / comparison / embedded compose golds → cloud-reporting-tools card
  if (
    /comparison-guide|embedded-sales|cloud-reporting|article-toc|cloud-analytics/i.test(id)
  ) {
    const hit = byId('cloud-reporting-tools-landing');
    if (hit) {
      return { catalog: hit, via: `article-TOC family → ${hit.id}` };
    }
    return {
      catalog: {
        id: 'cloud-reporting-tools-landing',
        name: 'Cloud Reporting Tools',
        webtemplate: { url: ARTICLE_TOC_LIVE_GOLD }
      },
      via: `article-TOC live gold → ${ARTICLE_TOC_LIVE_GOLD}`
    };
  }

  return null;
}

function pushUniqueUrl(urls, raw) {
  if (!raw || !/zoho\.com\/analytics/i.test(raw)) return;
  let href = String(raw).trim().replace(/[.,;)"']+$/g, '');
  try {
    href = normalizeLiveTemplateUrl(href);
  } catch {
    return;
  }
  if (!urls.includes(href)) urls.push(href);
}

/**
 * Collect live marketing URLs tied to an archetype composite
 * (clone_source_url, section source_url, hints, Live: *.html).
 */
export function extractLiveUrlsFromComposite(composite) {
  const urls = [];
  if (!composite) return urls;
  pushUniqueUrl(urls, composite.clone_source_url);
  for (const sec of composite.section_order || []) {
    pushUniqueUrl(urls, sec.source_url);
  }
  const blob = [
    composite.writer_page_hints || '',
    ...(composite.section_order || []).map((s) => s.pattern_notes || '')
  ].join('\n');
  for (const m of blob.matchAll(/https?:\/\/(?:www\.)?zoho\.com\/analytics\/[^\s)"']+\.html/gi)) {
    pushUniqueUrl(urls, m[0]);
  }
  for (const m of blob.matchAll(/\bLive:\s*([a-z0-9/_-]+\.html)/gi)) {
    pushUniqueUrl(urls, `https://www.zoho.com/analytics/${m[1].replace(/^\/+/, '')}`);
  }
  // Article-TOC compose gold (embedded sales, comparison guide, …)
  if (
    composite.toc_layout_gold ||
    String(composite.toc_css_snippet || '').includes('article-toc') ||
    /gold-snippets\/article-toc-layout\.css/i.test(blob)
  ) {
    pushUniqueUrl(urls, ARTICLE_TOC_LIVE_GOLD);
  }
  return urls;
}

function liveUrlFromComposite(composite) {
  const urls = extractLiveUrlsFromComposite(composite);
  return urls[0] || null;
}

function archetypeDisplayName(id) {
  return titleFromSlug(String(id || '').replace(/-landing$/i, ''));
}

function headingFromDescription(desc) {
  const m = String(desc || '').match(/heading:\s*"([^"]+)"/i);
  return m ? m[1].trim() : null;
}

function buildWriterSkeleton(sections, pageTopic, name) {
  const fromHeadings = (sections || [])
    .map((s) => headingFromDescription(s.description) || (s.type !== 'general' ? titleFromSlug(s.type) : null))
    .filter(Boolean);
  if (fromHeadings.length) return fromHeadings.slice(0, 14);
  if (pageTopic) return [pageTopic, 'Key sections from live template', 'Closing CTA'];
  return [`${name} hero`, 'Body sections from live template', 'Closing CTA'];
}

function buildShortDesc(sections) {
  const types = (sections || []).map((s) => s.type).filter(Boolean);
  const uniq = [];
  for (const t of types) {
    if (!uniq.includes(t)) uniq.push(t);
  }
  return uniq.slice(0, 7).map((t) => titleFromSlug(t)).join(' · ') || 'Live clone architecture';
}

function buildBriefSignals(name, slug, pageTopic) {
  const signals = new Set();
  if (pageTopic) signals.add(pageTopic.toLowerCase());
  signals.add(name.toLowerCase());
  signals.add(slug.replace(/-/g, ' '));
  for (const part of slug.split('-')) {
    if (part.length > 2) signals.add(part);
  }
  return [...signals].filter(Boolean).slice(0, 12);
}

function synthesizeComposite({ archetype, name, url, slug, sections, pageTopic, source }) {
  const section_order = (sections || []).map((s) => ({
    type: s.type || 'general',
    class: s.class || 'section',
    best: `webtemplate/${slug}`,
    source_type: 'webtemplate',
    source_url: url,
    layout: s.layout || null,
    pattern_notes: s.description || null
  }));

  return {
    description: `${name} — auto-registered clone architecture from live webtemplate`,
    brief_signals: buildBriefSignals(name, slug, pageTopic),
    writer_page_hints: `Clone gold: ${url}. Registered via Template integration (${source}). Structure/classes from live page; copy from Writer brief at build time.`,
    required_strings: [],
    section_inventory_checks: {
      require_testimonials_heading: false,
      require_see_all_testimonials: false,
      require_dresner: false
    },
    section_order,
    cta_strings_required: [],
    auto_registered: true,
    registered_from: source,
    clone_source_url: url
  };
}

function synthesizeCatalogEntry({ id, name, archetype, url, slug, sections, writer_skeleton }) {
  const label = url.split('/').pop() || `${slug}.html`;
  return {
    id,
    name,
    short_desc: buildShortDesc(sections),
    kind: 'product-landing',
    webtemplate: { slug, url, label },
    archetype,
    writer_skeleton: writer_skeleton || [],
    thumb_key: 'generic',
    auto_registered: true,
    registered_at: new Date().toISOString()
  };
}

/**
 * Resolve a Writer doc to the best live clone URL via Writer API + Auto-detect.
 * Same archetype resolver as New build (`resolveArchetype` / validate:brief).
 */
async function resolveLiveUrlFromWriter(writerUrl, user, steps, push) {
  if (!user) {
    const e = new Error('Sign in with Zoho to register from a Writer document.');
    e.code = 'auth_required';
    e.steps = steps;
    throw e;
  }

  push(
    'writer_detect',
    'ok',
    'Writer document URL — extracting brief (Auto-detect match, same as New build)'
  );

  const tmpBrief = path.join(
    os.tmpdir(),
    'zwpb-tpl-reg',
    `brief-${Date.now()}.txt`
  );
  fs.mkdirSync(path.dirname(tmpBrief), { recursive: true });

  let extracted;
  try {
    extracted = await extractWriterViaApi({ user, writerUrl, briefPath: tmpBrief });
  } catch (err) {
    push('writer_extract', 'error', err.message);
    const e = new Error(
      err.code === 'writer_api_auth' || /denied|401|403/i.test(err.message)
        ? 'Writer API access denied — re-sign in with Zoho in the tool, then try again.'
        : `Writer extract failed: ${err.message}`
    );
    e.code = err.code || 'writer_extract_failed';
    e.steps = steps;
    throw e;
  }

  if (!extracted) {
    push('writer_extract', 'error', 'No Writer API tokens');
    const e = new Error('Writer API not ready — Sign in with Zoho (Writer permissions), then try again.');
    e.code = 'writer_api_auth';
    e.steps = steps;
    throw e;
  }

  const briefText = extracted.briefText || '';
  push(
    'writer_extract',
    'ok',
    `Extracted “${extracted.docTitle || 'document'}” · ${briefText.length} chars`
  );

  // Same Auto-detect path as New build Phase 0 (validate:brief → resolveArchetype)
  const resolved = resolveArchetype(briefText);
  if (!resolved?.id) {
    push('auto_detect', 'error', 'No matching archetype in section-composites.json');
    const e = new Error(
      'Auto-detect found no matching architecture for this Writer brief. Paste the live .html template URL instead.'
    );
    e.code = 'no_match';
    e.steps = steps;
    throw e;
  }

  push(
    'auto_detect',
    'ok',
    `Matched archetype “${resolved.id}”` +
      (resolved.score != null ? ` (signal score ${resolved.score})` : '') +
      ' — same as New build Auto-detect'
  );

  const catalogHit = findCatalogForArchetype(resolved.id);
  if (catalogHit?.webtemplate?.url) {
    push(
      'match_live',
      'ok',
      `Catalogue clone card “${catalogHit.name}” → ${catalogHit.webtemplate.url}`
    );
    return {
      liveUrl: catalogHit.webtemplate.url,
      match: {
        kind: 'auto_detect',
        id: resolved.id,
        score: resolved.score,
        name: catalogHit.name,
        url: catalogHit.webtemplate.url,
        catalog_id: catalogHit.id
      },
      docTitle: extracted.docTitle,
      preferredCatalogId: catalogHit.id
    };
  }

  const liveCandidates = extractLiveUrlsFromComposite(resolved.composite);
  let liveUrl = liveCandidates[0] || null;

  // Compose-only Auto-detect (e.g. finance dashboard examples) — New build composes;
  // Template Integration needs a live page, so use the family clone catalogue card.
  if (!liveUrl) {
    const family = findFamilyCloneCatalog(resolved.id);
    if (family?.catalog?.webtemplate?.url) {
      liveUrl = family.catalog.webtemplate.url;
      push(
        'match_live',
        'ok',
        `Compose-only “${resolved.id}” — same Auto-detect as New build; ` +
          `using family clone card “${family.catalog.name}” (${family.via}) → ${liveUrl}`
      );
      return {
        liveUrl,
        match: {
          kind: 'auto_detect_family',
          id: resolved.id,
          score: resolved.score,
          name: family.catalog.name,
          url: liveUrl,
          catalog_id: family.catalog.id,
          compose_archetype: resolved.id
        },
        docTitle: extracted.docTitle,
        preferredCatalogId: family.catalog.id,
        preferredName: family.catalog.name
      };
    }

    push(
      'match_live',
      'error',
      `Archetype “${resolved.id}” has no live clone URL (compose-only). Paste a live .html URL to register a clone card.`
    );
    const e = new Error(
      `Auto-detect matched “${resolved.id}” (${archetypeDisplayName(resolved.id)}), ` +
        'but that architecture has no live page to clone and no family clone card. ' +
        'Paste a live Zoho Analytics .html URL, or use Auto-detect on New build (compose).'
    );
    e.code = 'compose_only_no_live';
    e.steps = steps;
    e.archetype = resolved.id;
    throw e;
  }

  // Never overwrite a curated compose composite with a clone scaffold —
  // register under the live page’s slug id unless catalogue already owns that URL.
  const existingByUrl = (readCatalogRaw().templates || []).find((t) =>
    urlsMatch(t.webtemplate?.url, liveUrl)
  );
  if (existingByUrl) {
    push(
      'match_live',
      'ok',
      `Live gold already registered as “${existingByUrl.name}” (${existingByUrl.id}) → ${liveUrl}`
    );
    return {
      liveUrl,
      match: {
        kind: 'auto_detect',
        id: resolved.id,
        score: resolved.score,
        name: existingByUrl.name,
        url: liveUrl,
        catalog_id: existingByUrl.id
      },
      docTitle: extracted.docTitle,
      preferredCatalogId: existingByUrl.id
    };
  }

  const curatedCompose =
    resolved.composite &&
    !resolved.composite.auto_registered &&
    !resolved.composite.clone_source_url;

  push(
    'match_live',
    'ok',
    `Live gold for “${resolved.id}” → ${liveUrl}` +
      (curatedCompose ? ' (register as live-page card — will not overwrite compose archetype)' : '')
  );

  return {
    liveUrl,
    match: {
      kind: 'auto_detect',
      id: resolved.id,
      score: resolved.score,
      name: archetypeDisplayName(resolved.id),
      url: liveUrl
    },
    docTitle: extracted.docTitle,
    // Keep curated compose ids intact; new cards use live-page slug ids.
    preferredCatalogId: curatedCompose ? undefined : resolved.id,
    preferredName: archetypeDisplayName(resolved.id)
  };
}

/**
 * Unified register entry: live URL or Writer URL.
 */
export async function registerTemplateFromInput(rawUrl, opts = {}) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    const err = new Error('Paste a live Zoho Analytics page URL or a Writer document URL.');
    err.code = 'invalid_url';
    throw err;
  }

  const steps = [];
  const push = (id, status, detail) => {
    steps.push({ id, status, detail: detail || null, at: new Date().toISOString() });
  };

  let liveUrl = trimmed;
  let writerMeta = null;

  if (isWriterUrl(trimmed)) {
    writerMeta = await resolveLiveUrlFromWriter(trimmed, opts.user, steps, push);
    liveUrl = writerMeta.liveUrl;
  }

  const result = await registerLiveTemplate(liveUrl, {
    ...opts,
    prependSteps: steps,
    // Prefer Auto-detect / catalogue names — never Writer doc title as catalogue name
    // (that polluted "Embedded Sales" → sales-analytics.html).
    name:
      opts.name ||
      writerMeta?.preferredName ||
      writerMeta?.match?.name ||
      undefined,
    id: opts.id || writerMeta?.preferredCatalogId || undefined
  });

  if (writerMeta) {
    result.writer_match = writerMeta.match;
    result.writer_doc_title = writerMeta.docTitle || null;
    result.input_kind = 'writer';
  } else {
    result.input_kind = 'live';
  }
  return result;
}

/**
 * Preview match without writing (live URLs only).
 */
export function lookupLiveTemplate(rawUrl) {
  const normalized_url = normalizeLiveTemplateUrl(rawUrl);
  const sitemap = findSitemapEntry(normalized_url);
  const catalog = readCatalogRaw();
  const existing = (catalog.templates || []).find(
    (t) => urlsMatch(t.webtemplate?.url, normalized_url) || t.id === archetypeIdFromSlug(slugFromUrl(normalized_url))
  );

  const slug = slugFromUrl(normalized_url);
  const archetype = archetypeIdFromSlug(slug);
  const name = sitemap?.name || titleFromSlug(slug);

  return {
    normalized_url,
    sitemap_hit: Boolean(sitemap),
    sitemap_entry: sitemap
      ? {
          name: sitemap.name,
          category: sitemap.category,
          section_count: sitemap.section_count || sitemap.sections?.length || 0,
          page_topic: sitemap.page_topic || null
        }
      : null,
    existing_catalogue: existing
      ? { id: existing.id, name: existing.name, archetype: existing.archetype, url: existing.webtemplate?.url }
      : null,
    preview: {
      id: archetype,
      archetype,
      slug,
      name,
      mode: 'clone_webtemplate',
      will_fetch_live: !sitemap
    }
  };
}

/**
 * One-shot register: sitemap hit OR live fetch → composite + catalogue card.
 */
export async function registerLiveTemplate(rawUrl, opts = {}) {
  const steps = Array.isArray(opts.prependSteps) ? [...opts.prependSteps] : [];
  const push = (id, status, detail) => {
    steps.push({ id, status, detail: detail || null, at: new Date().toISOString() });
  };

  const normalized_url = normalizeLiveTemplateUrl(rawUrl);
  push('normalize', 'ok', normalized_url);

  const catalog = readCatalogRaw();
  const compositesDoc = loadCompositesRaw();
  const slug = opts.slug || slugFromUrl(normalized_url);
  const archetype = opts.id || opts.archetype || archetypeIdFromSlug(slug);

  const existingByUrl = (catalog.templates || []).find((t) => urlsMatch(t.webtemplate?.url, normalized_url));
  const existingById = (catalog.templates || []).find((t) => t.id === archetype || t.archetype === archetype);
  if (existingByUrl || existingById) {
    const existing = existingByUrl || existingById;
    push('dedupe', 'ok', `Already registered as ${existing.id}`);
    invalidatePageTemplatesCache();
    return {
      ok: true,
      created: false,
      source: 'existing',
      steps,
      template: existing,
      card: loadPageTemplates().templates.find((t) => t.id === existing.id) || null
    };
  }

  push('dedupe', 'ok', 'No existing catalogue entry');

  // Never clobber a curated compose composite (Auto-detect architectures).
  const priorComposite = compositesDoc.composites?.[archetype];
  if (
    priorComposite &&
    !priorComposite.auto_registered &&
    !priorComposite.clone_source_url
  ) {
    const e = new Error(
      `“${archetype}” is a curated Auto-detect (compose) architecture — refusing to overwrite it with a clone scaffold. Paste a different live URL, or use Auto-detect on New build.`
    );
    e.code = 'curated_archetype_protected';
    e.steps = steps;
    throw e;
  }

  const sitemap = findSitemapEntry(normalized_url);
  let sections = [];
  let pageTopic = '';
  let name = opts.name || '';
  let source = 'sitemap';

  if (sitemap?.sections?.length) {
    sections = sitemap.sections;
    pageTopic = sitemap.page_topic || '';
    name = name || sitemap.name || titleFromSlug(slug);
    push('sitemap', 'ok', `Matched “${sitemap.name}” (${sections.length} sections · ${sitemap.category || 'uncategorized'})`);
  } else {
    push('sitemap', 'miss', 'Not in sitemap-categorized.json — fetching live page');
    try {
      const analysis = await analyzeLiveWebtemplate(normalized_url);
      sections = analysis.sections || [];
      pageTopic = analysis.page_topic || '';
      name = name || pageTopic || titleFromSlug(slug);
      source = 'live_fetch';
      push('live_fetch', 'ok', `Analyzed live HTML · ${sections.length} sections · topic: ${pageTopic || '(none)'}`);
    } catch (err) {
      push('live_fetch', 'error', err.message);
      const e = new Error(
        `Could not read the live page (${err.message}). Check the URL is a public Zoho Analytics marketing page.`
      );
      e.code = 'live_fetch_failed';
      e.steps = steps;
      throw e;
    }
  }

  if (!sections.length) {
    const e = new Error('No <section> blocks found on the page — cannot build a clone architecture.');
    e.code = 'no_sections';
    e.steps = steps;
    throw e;
  }

  // End-to-end clone probe — catalogue card only if full live clone succeeds.
  const probeSlug = probeSlugFor(slug);
  push('clone_probe', 'ok', `Running end-to-end clone → output/${probeSlug}/`);
  const cloned = await cloneWebtemplateToOutput({
    slug: probeSlug,
    sourceUrl: normalized_url,
    pageTitle: name,
    onLog: (line) => {
      const msg = String(line || '').trim();
      if (msg) push('clone_probe', 'ok', msg);
    }
  });
  if (!cloned.ok) {
    push('clone_probe', 'error', cloned.reason || 'clone failed');
    const e = new Error(
      `End-to-end clone failed — template not registered. ${cloned.reason || 'Unknown clone error'}`
    );
    e.code = 'clone_probe_failed';
    e.steps = steps;
    throw e;
  }
  push(
    'clone_probe',
    'ok',
    `Clone OK · ${cloned.output_path || `output/${probeSlug}/`} · ` +
      Object.entries(cloned.file_bytes || {})
        .map(([f, b]) => `${f}=${b}B`)
        .join(' · ')
  );

  const writer_skeleton = buildWriterSkeleton(sections, pageTopic, name);
  const composite = synthesizeComposite({
    archetype,
    name,
    url: normalized_url,
    slug,
    sections,
    pageTopic,
    source
  });
  const entry = synthesizeCatalogEntry({
    id: archetype,
    name,
    archetype,
    url: normalized_url,
    slug,
    sections,
    writer_skeleton
  });

  compositesDoc.composites = compositesDoc.composites || {};
  compositesDoc.composites[archetype] = composite;
  writeCompositesRaw(compositesDoc);
  push('composite', 'ok', `Wrote section-composites.json · ${archetype}`);

  catalog.templates = catalog.templates || [];
  catalog.templates.push(entry);
  writeCatalogRaw(catalog);
  push('catalogue', 'ok', `Wrote page-templates.json · ${entry.id}`);

  invalidatePageTemplatesCache();
  const card = loadPageTemplates().templates.find((t) => t.id === entry.id) || null;

  return {
    ok: true,
    created: true,
    source,
    steps,
    template: entry,
    clone_probe: {
      ok: true,
      slug: probeSlug,
      output_path: cloned.output_path || `output/${probeSlug}/`,
      source_url: normalized_url,
      files: cloned.file_bytes || null
    },
    composite_summary: {
      archetype,
      section_count: sections.length,
      section_types: [...new Set(sections.map((s) => s.type))],
      page_topic: pageTopic || null
    },
    card
  };
}
