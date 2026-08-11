/**
 * Page template catalogue — real webtemplate-backed Writer archetypes.
 * Chosen template_id → clone_webtemplate pipeline (end-to-end live clone).
 * null / Auto-detect → structure-first compose.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const CATALOG_PATH = path.join(config.pipelineRoot, 'z_workflow', 'page-templates.json');
const COMPOSITES_PATH = path.join(config.pipelineRoot, 'z_workflow', 'section-composites.json');
const THUMBS_DIR = path.join(config.pipelineRoot, 'web-tool', 'public', 'thumbs');

function thumbUrlFor(templateId) {
  if (!templateId) return null;
  const file = path.join(THUMBS_DIR, `${templateId}.jpg`);
  try {
    if (fs.existsSync(file)) return `/thumbs/${templateId}.jpg`;
  } catch {
    /* ignore */
  }
  return null;
}

let _cache = null;
let _cacheMtime = null;

export function invalidatePageTemplatesCache() {
  _cache = null;
  _cacheMtime = null;
}

export function readCatalogRaw() {
  try {
    const st = fs.statSync(CATALOG_PATH);
    const mtime = st.mtimeMs;
    if (_cache && _cacheMtime === mtime) return _cache;
    _cache = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
    _cacheMtime = mtime;
  } catch {
    _cache = { version: 1, templates: [] };
    _cacheMtime = null;
  }
  return _cache;
}

export function writeCatalogRaw(catalog) {
  const payload = {
    version: catalog?.version || 1,
    description:
      catalog?.description ||
      'Web Page Builder architecture catalogue. Choosing a card runs the clone_webtemplate pipeline (end-to-end live clone).',
    templates: Array.isArray(catalog?.templates) ? catalog.templates : []
  };
  fs.writeFileSync(CATALOG_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  invalidatePageTemplatesCache();
  return payload;
}

export function loadCompositesRaw() {
  try {
    return JSON.parse(fs.readFileSync(COMPOSITES_PATH, 'utf8'));
  } catch {
    return { version: '1.0', description: '', composites: {} };
  }
}

export function writeCompositesRaw(doc) {
  const payload = {
    version: doc?.version || '1.0',
    description: doc?.description || '',
    composites: doc?.composites && typeof doc.composites === 'object' ? doc.composites : {}
  };
  fs.writeFileSync(COMPOSITES_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  invalidatePageTemplatesCache();
  return payload;
}

function loadCompositesSafe() {
  return loadCompositesRaw().composites || {};
}

/** Build source_map entries from composite.section_order for early skeleton lock. */
export function sourceMapFromComposite(composite, webtemplateMeta = null) {
  const order = composite?.section_order || [];
  return order.map((sec, i) => ({
    brief_section: sec.type,
    section: sec.type,
    class: sec.class,
    best: sec.best || webtemplateMeta?.slug || null,
    source_type: sec.source_type || (String(sec.best || '').includes('webtemplate') ? 'webtemplate' : 'reference'),
    source_url: sec.source_url || webtemplateMeta?.url || null,
    layout: sec.layout || null,
    banner_slot: sec.banner_slot || null,
    bg_treatment: sec.bg_treatment || null,
    order: i + 1,
    pattern_notes: sec.pattern_notes || null
  }));
}

/**
 * Resolve a UI template pick to its archetype + composite + skeleton.
 * Catalogue picks with a live webtemplate.url use clone_webtemplate.
 * @param {string|null|undefined} templateId
 * @returns {null | { template, archetype, composite, source_map, writer_skeleton, mode, clone_source_url }}
 */
export function resolvePageTemplate(templateId) {
  if (!templateId) return null;

  const catalog = readCatalogRaw();
  const template = (catalog.templates || []).find((t) => t.id === templateId || t.archetype === templateId);
  if (!template) return null;

  // Catalogue cards need a live webtemplate URL (clone path only).
  if (!template.webtemplate?.url) {
    return null;
  }

  const composites = loadCompositesSafe();
  const archetype = template.archetype || template.id;
  const composite = composites[archetype] || null;
  if (!composite) return null;

  const clone_source_url = template.webtemplate.url;

  return {
    template,
    archetype,
    composite,
    source_map: sourceMapFromComposite(composite, template.webtemplate),
    writer_skeleton: template.writer_skeleton || [],
    mode: 'clone_webtemplate',
    clone_source_url
  };
}

/** Public catalogue for GET /api/templates (UI cards). */
export function loadPageTemplates() {
  const catalog = readCatalogRaw();
  const composites = loadCompositesSafe();

  const templates = (catalog.templates || [])
    .filter((t) => t.webtemplate?.url)
    .map((t) => {
      const composite = composites[t.archetype || t.id] || null;
      const sectionOrder = (composite?.section_order || []).map((s) => ({
        type: s.type,
        class: s.class,
        layout: s.layout || null
      }));
      const sectionLabels =
        t.short_desc ||
        sectionOrder
          .slice(0, 6)
          .map((s) => s.type)
          .join(' · ');

      return {
        id: t.id,
        name: t.name,
        desc: `${sectionLabels} · Full live clone · no palette`,
        kind: t.kind || null,
        url: t.webtemplate?.url || null,
        webtemplate_slug: t.webtemplate?.slug || null,
        webtemplate_label: t.webtemplate?.label || null,
        archetype: t.archetype || t.id,
        mode: 'clone_webtemplate',
        clone_source_url: t.webtemplate?.url || null,
        writer_skeleton: t.writer_skeleton || [],
        section_order: sectionOrder,
        section_count: sectionOrder.length,
        thumb_key: t.thumb_key || t.id,
        thumb_url: thumbUrlFor(t.id),
        auto_registered: Boolean(t.auto_registered),
        registered_at: t.registered_at || null,
        isAuto: false,
        isFresh: false
      };
    });

  return {
    version: catalog.version || 1,
    description: catalog.description || '',
    templates: [
      {
        id: null,
        name: 'Auto-detect',
        desc: 'Compose from brief signals · colour palette allowed',
        url: null,
        isAuto: true,
        mode: 'compose',
        archetype: null,
        writer_skeleton: [],
        section_order: [],
        section_count: 0,
        thumb_key: 'auto'
      },
      ...templates
    ]
  };
}
