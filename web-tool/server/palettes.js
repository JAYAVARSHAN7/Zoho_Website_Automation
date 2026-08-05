import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const CATALOG_PATH = path.join(config.pipelineRoot, 'z_workflow', 'page-palettes.json');

let _cache = null;
let _cacheMtime = null;

export function loadPagePalettes() {
  try {
    const st = fs.statSync(CATALOG_PATH);
    const mtime = st.mtimeMs;
    if (_cache && _cacheMtime === mtime) return _cache;
    _cache = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
    _cacheMtime = mtime;
  } catch {
    _cache = { version: 1, palettes: [], immutable: { brand_cta: '#e42527' } };
    _cacheMtime = null;
  }
  return _cache;
}

/** Resolve a palette by id, or null when unset / unknown (legacy reference colours). */
export function resolvePalette(paletteId) {
  if (!paletteId) return null;
  const catalog = loadPagePalettes();
  const p = (catalog.palettes || []).find((x) => x.id === paletteId);
  if (!p) return null;
  const brandCta = catalog.immutable?.brand_cta || '#e42527';
  return {
    id: p.id,
    name: p.name,
    label: p.label,
    primary: p.primary,
    secondary: p.secondary,
    tertiary: p.tertiary,
    brand_cta: brandCta,
    design_tokens: {
      '--color-primary': p.primary,
      '--color-secondary': p.secondary,
      '--color-tertiary': p.tertiary,
      '--color-brand-cta': brandCta,
      '--primary-btn-color': brandCta,
      hero_bg: p.secondary,
      value_band_bg: p.primary,
      accent_mid: p.tertiary
    }
  };
}

/**
 * Archetype / gold-snippet theme hexes that must yield to the user palette.
 * Soft fills → --color-secondary; accent borders/bands → --color-primary;
 * mid accents → --color-tertiary.
 * Never remap brand CTA #e42527 or testimonial pastels.
 */
const SOFT_THEME_HEXES = [
  '#fef8eb', // spreadsheet cream cards
  '#fff6e2', // comparison Zoho zebra dark
  '#fffbf3', // comparison Zoho zebra light
  '#fef2f2', // peach heroes (Firebird / mobile)
  '#ffecc9', // Shopify cream hero
  '#fff8e8', // amber soft
  '#e8f4fc', // ocean soft
  '#f5ebff', // violet soft
  '#e6f7f5', // teal soft
  '#e0f7fa', // cyan soft
  '#eef0ff', // indigo soft
  '#fff0f4', // coral soft
  '#eff1f5', // slate soft panel
  '#eff6ff', // azure mono
  '#f0fdf4', // forest mono
  '#fff7ed', // sunset / copper
  '#f0fdfa', // lagoon / seafoam
  '#fdf4ff', // berry
  '#f0f7ff', // sky
  '#fff4e8', // blue-orange soft
  '#fffbeb', // purple-gold / royal
  '#fff1f2', // teal-coral
  '#fdf2f8', // green-magenta
  '#fefce8', // triadic citrus
  '#f5f3ff', // triadic jewel
  '#f0f9ff', // cool glacier
  '#faf5ff', // plum
  '#fafaf9'  // sand
];

const ACCENT_THEME_HEXES = [
  '#eca91c', // spreadsheet Zoho gold column border
  '#d83d3e', // Firebird theme primary (not brand CTA)
  '#1644b3', // gold-snippet check accent
  '#008ef5', // team-dna / Athena blue primary leftovers
  '#03a9f5',
  '#9914ff', // violet dual leftover in --secondary-color
  '#5b6cff'
];

const PEACH_CLOSING_GRADIENT_RE =
  /linear-gradient\(\s*34deg\s*,\s*rgba\(\s*248\s*,\s*243\s*,\s*192\s*,\s*1\s*\)\s*25%\s*,\s*rgba\(\s*255\s*,\s*218\s*,\s*221\s*,\s*1\s*\)\s*56%\s*,\s*rgba\(\s*255\s*,\s*218\s*,\s*221\s*,\s*1\s*\)\s*73%\s*\)/gi;

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceHexIgnoreCase(css, hex, replacement) {
  const bare = hex.replace(/^#/, '');
  const re = new RegExp(`#${escapeRegExp(bare)}\\b`, 'gi');
  return css.replace(re, replacement);
}

function ensureRootToken(css, name, value) {
  const declRe = new RegExp(`(${escapeRegExp(name)}\\s*:\\s*)([^;]+)(;)`, 'i');
  if (declRe.test(css)) {
    return css.replace(declRe, `$1${value}$3`);
  }
  // Insert into first :root block
  return css.replace(/:root\s*\{/, `:root {\n    ${name}: ${value};`);
}

/**
 * Deterministically remap archetype theme colours in style.css to the chosen palette.
 * Returns { css, changed, replacements }.
 */
export function applyPaletteToCss(css, palette) {
  if (!palette?.primary || !css) {
    return { css, changed: false, replacements: [] };
  }

  let out = css;
  const replacements = [];
  const before = css;

  const soft = 'var(--color-secondary)';
  const accent = 'var(--color-primary)';
  const mid = 'var(--color-tertiary)';

  for (const hex of SOFT_THEME_HEXES) {
    const next = replaceHexIgnoreCase(out, hex, soft);
    if (next !== out) {
      replacements.push(`${hex} → ${soft}`);
      out = next;
    }
  }

  for (const hex of ACCENT_THEME_HEXES) {
    // Never touch brand CTA
    if (hex.toLowerCase() === '#e42527') continue;
    const next = replaceHexIgnoreCase(out, hex, accent);
    if (next !== out) {
      replacements.push(`${hex} → ${accent}`);
      out = next;
    }
  }

  // Peach EB-06 closing → soft palette wash (keeps 34deg shape)
  const paletteClosing =
    'linear-gradient(34deg, ' +
    `color-mix(in srgb, var(--color-secondary) 92%, #fff) 25%, ` +
    `color-mix(in srgb, var(--color-primary) 16%, var(--color-secondary)) 56%, ` +
    `color-mix(in srgb, var(--color-primary) 22%, #fff) 73%)`;
  if (PEACH_CLOSING_GRADIENT_RE.test(out)) {
    PEACH_CLOSING_GRADIENT_RE.lastIndex = 0;
    out = out.replace(PEACH_CLOSING_GRADIENT_RE, paletteClosing);
    replacements.push('peach closing gradient → palette wash');
  } else {
    PEACH_CLOSING_GRADIENT_RE.lastIndex = 0;
  }

  // Sync :root theme tokens (and leftover Athena --primary-color / --secondary-color)
  out = ensureRootToken(out, '--color-primary', palette.primary);
  out = ensureRootToken(out, '--color-secondary', palette.secondary);
  out = ensureRootToken(out, '--color-tertiary', palette.tertiary);
  out = ensureRootToken(out, '--primary-color', palette.primary);
  out = ensureRootToken(out, '--secondary-color', palette.tertiary);
  out = ensureRootToken(out, '--primary-bg', palette.secondary);
  out = ensureRootToken(out, '--secondary-bg', palette.secondary);
  out = ensureRootToken(out, '--color-brand-cta', palette.brand_cta || '#e42527');
  out = ensureRootToken(out, '--primary-btn-color', palette.brand_cta || '#e42527');

  // Prefer CSS vars for cream panels / gold borders that agents often hardcode
  // after already having tokens (idempotent if already vars).
  if (!/background:\s*var\(--color-secondary\)/.test(out) && /#fef8eb/i.test(before)) {
    // already remapped above
  }

  const changed = out !== before || replacements.length > 0;
  return { css: out, changed: out !== before, replacements };
}

/**
 * Apply palette remaps to output/{slug}/style.css. No-op without palette.
 * @returns {{ ok: boolean, skipped?: boolean, replacements?: string[], reason?: string }}
 */
export function applyPaletteToOutput(slug, palette) {
  if (!palette?.id) return { ok: true, skipped: true };
  const cssPath = path.join(config.pipelineRoot, 'output', slug, 'style.css');
  if (!fs.existsSync(cssPath)) {
    return { ok: false, reason: `style.css missing for ${slug}` };
  }
  const raw = fs.readFileSync(cssPath, 'utf8');
  const { css, changed, replacements } = applyPaletteToCss(raw, palette);
  if (changed) {
    fs.writeFileSync(cssPath, css, 'utf8');
  }
  return { ok: true, changed, replacements };
}
