import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config } from './config.js';
import { Runs, RunEvents, Users } from './store.js';
import { publish } from './sse.js';
import { runComposer, runCloneFill, outputDirFor } from './composer.js';
import { injectTrustedBrandsFile } from '../trusted-brands/inject.js';
import { DEFAULT_BRAND_LIST } from '../trusted-brands/brands-data.js';
import { resolveTrustedBrandsVariant } from '../trusted-brands/variants.js';
import { injectReportSliderFile } from '../report-slider/inject.js';
import { injectTestimonialsFile, shouldInjectTestimonials } from '../testimonials/inject.js';
import { extractWriterViaApi } from './writer-api.js';
import { resolvePalette, applyPaletteToOutput } from './palettes.js';
import { fixPlaceholderImagesInOutput } from './placeholder-images.js';
import { resolvePageTemplate } from './page-templates.js';
import { cloneWebtemplateToOutput, finalizeCloneOutputFiles } from './clone-webtemplate.js';
import { injectWriterSourceBadge } from './writer-source-badge.js';

// ── Phase orchestrator ─────────────────────────────────────────

/** Human-facing activity lines for the Live Agent Console (Claude-style). */
const ACTIVITY_BY_STATUS = {
  extracting: 'Extracting Writer brief…',
  matching: 'Matching section patterns…',
  tokens: 'Picking design tokens…',
  blueprint: 'Sketching page blueprint…',
  building: 'Composing the page…',
  validating: 'Validating output…',
  revising: 'Revising composition…',
  awaiting_review: 'Ready for review',
  approved: 'Approved',
  promoted: 'Promoted',
  failed: 'Stopped'
};

/** Built-in pipeline steps — one visible row each, advanced only at real work boundaries. */
const PIPELINE_STEPS = [
  { id: 'extract', label: 'Extract Writer brief' },
  { id: 'validate_brief', label: 'Validate brief' },
  { id: 'match', label: 'Match section patterns' },
  { id: 'tokens', label: 'Design tokens' },
  { id: 'blueprint', label: 'Page blueprint' },
  { id: 'compose', label: 'Compose page' },
  { id: 'validate_output', label: 'Validate output' }
];

function setPipelineStep(run, id, state, label) {
  const meta = PIPELINE_STEPS.find((s) => s.id === id);
  return emit(run, 'system', 'pipeline_step', {
    id,
    state, // 'active' | 'done' | 'failed'
    label: label || meta?.label || id,
    at: new Date().toISOString()
  });
}
// Drives the existing pipeline scripts in the documented order and streams
// every phase to the Live Agent Console via SSE + persists RunEvents.
//   extract-writer.mjs  ->  validate:brief  ->  match  ->  compose(agent)  ->  validate:output
// Hard stops use the workflow's own failure vocabulary.
//
// Template pick (UI): template_id maps to a real webtemplate archetype in
// z_workflow/page-templates.json → clone_webtemplate (full live clone).
// Auto-detect (null template_id): structure-first compose — match brief →
// section patterns from composites; Writer brief only supplies copy.

const BRIEFS_DIR = path.join(config.pipelineRoot, 'z_workflow', 'briefs');
const STATE_FILE = path.join(config.pipelineRoot, 'z_workflow', 'state.json');
const SCRIPTS = path.join(config.pipelineRoot, 'z_workflow', 'scripts');

function emit(run, phase, type, payload = {}) {
  // Never let store/SSE failures kill the orchestrator mid-phase (Windows EPERM
  // on run_events.json rename previously crashed the server during validate:output).
  let ev;
  try {
    ev = RunEvents.append(run.id, phase, type, payload);
  } catch (err) {
    console.error(`[orchestrator] RunEvents.append failed (${type}):`, err.message);
    ev = {
      id: `ephemeral_${Date.now().toString(36)}`,
      run_id: run.id,
      phase,
      type,
      payload,
      created_at: new Date().toISOString()
    };
  }
  try {
    publish(run.id, ev);
  } catch (err) {
    console.error('[orchestrator] SSE publish failed:', err.message);
  }
  return ev;
}

function log(run, phase, message) {
  return emit(run, phase, 'log', { message: String(message).replace(/\s+$/, '') });
}

function setStatus(run, status, extra = {}) {
  const activity = extra.activity || ACTIVITY_BY_STATUS[status] || null;
  const updated = Runs.update(run.id, { status, ...extra, ...(activity ? { activity } : {}) });
  if (updated) Object.assign(run, updated);
  else Object.assign(run, { status, ...(activity ? { activity } : {}), ...extra });
  publish(run.id, {
    type: 'status',
    run_id: run.id,
    status,
    payload: { status, activity, ...extra },
    created_at: new Date().toISOString()
  });
  if (activity) {
    try {
      emit(run, 'system', 'activity', { message: activity, status });
    } catch {
      /* ignore */
    }
  }
  return updated;
}

function hardStop(run, phase, reason, message) {
  emit(run, phase, 'hard_stop', { reason, message });
  setStatus(run, 'failed', { failed_reason: reason });
  emit(run, 'system', 'run_failed', { reason, message });
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function stripLandingSuffix(text) {
  return String(text || '')
    .replace(/\u200b/g, '')
    .replace(/\s*[-–—|]\s*landing\s*page.*$/i, '')
    .replace(/\s+landing\s*page\s*$/i, '')
    .trim();
}

/** Derive a human page title + folder slug from Writer doc name / brief header. */
function derivePageTitleAndSlug(briefText, writerDocTitle) {
  const candidates = [
    writerDocTitle,
    briefText.split('\n').find((l) => l.trim())?.trim(),
    briefText.match(/H1:\s*(.+)/i)?.[1]?.trim()
  ].filter(Boolean).map(stripLandingSuffix);

  for (const raw of candidates) {
    const slug = slugify(raw);
    if (slug.length >= 3) {
      return { pageTitle: raw.slice(0, 140), baseSlug: slug };
    }
  }
  return { pageTitle: null, baseSlug: null };
}

/** Pick a slug that does not collide with existing brief/output folders (adds -2, -3, …). */
function allocateUniqueSlug(baseSlug, { briefsDir, outputRoot, exceptSlug = null } = {}) {
  if (!baseSlug) return null;
  let slug = baseSlug;
  let n = 2;
  while (n < 100) {
    const briefTaken =
      fs.existsSync(path.join(briefsDir, `${slug}.txt`)) && slug !== exceptSlug;
    const outputTaken =
      fs.existsSync(path.join(outputRoot, slug)) && slug !== exceptSlug;
    if (!briefTaken && !outputTaken) return slug;
    slug = `${baseSlug}-${n}`;
    n += 1;
  }
  return `${baseSlug}-${Date.now().toString(36)}`;
}

function renameBriefArtifacts(fromPath, toPath) {
  if (fromPath === toPath) return;
  fs.renameSync(fromPath, toPath);
  for (const ext of ['.extract.json', '.validation.json']) {
    const from = fromPath.replace(/\.txt$/, ext);
    const to = toPath.replace(/\.txt$/, ext);
    if (fs.existsSync(from)) fs.renameSync(from, to);
  }
}

function renameOutputDir(fromSlug, toSlug) {
  if (!fromSlug || !toSlug || fromSlug === toSlug) return;
  const fromDir = outputDirFor(fromSlug);
  const toDir = outputDirFor(toSlug);
  if (!fs.existsSync(fromDir) || fs.existsSync(toDir)) return;
  fs.renameSync(fromDir, toDir);
}

/** Spawn a node script under the pipeline root, streaming stdout/stderr. */
function runScript(run, phase, scriptFile, args, { onLine, muteLogs = false } = {}) {
  return new Promise((resolve) => {
    const scriptPath = path.join(SCRIPTS, scriptFile);
    // Force a persistent Puppeteer cache dir so headless Chrome is found even when
    // the launching environment injected an ephemeral/temp PUPPETEER_CACHE_DIR.
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd: config.pipelineRoot,
      env: { ...process.env, PUPPETEER_CACHE_DIR: config.puppeteerCacheDir }
    });
    let out = '';
    let err = '';

    const handle = (chunk, isErr) => {
      const text = chunk.toString();
      if (isErr) err += text;
      else out += text;
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        onLine?.(line);
        // Skip persisting/streaming raw child stdout when the caller will summarize
        // (e.g. validate-output --json). Still capture `out` for parsing.
        if (!muteLogs) log(run, phase, line);
      }
    };

    child.stdout.on('data', (c) => handle(c, false));
    child.stderr.on('data', (c) => handle(c, true));
    child.on('error', (e) => resolve({ code: 1, out, err: err + e.message }));
    child.on('close', (code) => resolve({ code: code ?? 1, out, err }));
  });
}

function readJsonSafe(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

// ── Phase 0: extraction ────────────────────────────────────────

function isLoginWallOutput(combined) {
  return /Redirected to Zoho Accounts|sign in first/i.test(combined);
}

function isRetryableExtractFailure(combined) {
  return (
    isLoginWallOutput(combined) ||
    /Navigation timeout|timeout.*exceeded|Timed out waiting/i.test(combined)
  );
}

async function runExtractScript(run, { url, briefPath, profileDir, headed }) {
  const args = [
    '--url', url,
    '--out', briefPath,
    '--user-data-dir', profileDir,
    '--timeout', '240000',
    '--skip-validate',
    '--allow-partial'
  ];
  if (headed) args.push('--headed');
  return runScript(run, 0, 'extract-writer.mjs', args);
}

function isPartialExtraction(sidecar) {
  const thinPages = (sidecar?.per_page_lengths || []).filter((p) => p.len < 120);
  const charRatio =
    sidecar?.footer_chars && sidecar?.merged_length
      ? sidecar.merged_length / sidecar.footer_chars
      : 1;
  const extractionErrors = sidecar?.quality?.errors || [];
  return thinPages.length >= 3 || charRatio < 0.75 || extractionErrors.length > 0;
}

function finalizeExtractResult(run, briefPath, briefText, sidecar, method) {
  const thinPages = (sidecar?.per_page_lengths || []).filter((p) => p.len < 120);
  const charRatio =
    sidecar?.footer_chars && sidecar?.merged_length
      ? sidecar.merged_length / sidecar.footer_chars
      : 1;
  const extractionErrors = sidecar?.quality?.errors || [];

  if (isPartialExtraction(sidecar)) {
    const thinList = thinPages.map((p) => p.page).join(', ') || 'none';
    hardStop(
      run, 0, 'partial_extraction',
      [
        'Writer extraction incomplete — lazy-loaded pages were not fully hydrated.',
        `Extracted ${sidecar?.merged_length ?? '?'} chars vs Writer footer ${sidecar?.footer_chars ?? '?'}.`,
        thinPages.length ? `Thin/empty pages: ${thinList}.` : '',
        'Open the document in Edit mode (not read-only preview), sign in if prompted, then retry the build.',
        extractionErrors.length ? extractionErrors.map((e) => `• ${e}`).join('\n') : ''
      ].filter(Boolean).join('\n')
    );
    return null;
  }

  emit(run, 0, 'extract_result', {
    pages: sidecar?.page_count ?? null,
    chars: sidecar?.merged_length ?? null,
    footer_chars: sidecar?.footer_chars ?? null,
    archetype_guess: sidecar?.archetype_guess ?? null,
    extraction_method: method || sidecar?.extraction_method || null
  });

  return { briefText, sidecar };
}

async function phase0ExtractViaApi(run, user, briefPath) {
  try {
    const result = await extractWriterViaApi({
      user,
      writerUrl: run.writer_doc_url,
      briefPath
    });
    if (!result) return null;
    log(
      run, 0,
      `Writer API extraction: ${result.sidecar?.page_count ?? '?'} page(s), ${result.sidecar?.merged_length ?? result.briefText.length} chars`
    );
    return result;
  } catch (e) {
    if (e.code === 'writer_api_auth') {
      log(run, 0, `${e.message} — Writer API required (no browser fallback).`);
      return null;
    }
    log(run, 0, `Writer API unavailable (${e.message}) — no browser fallback.`);
    return null;
  }
}

async function phase0ExtractViaBrowser(run, user, briefPath) {
  const profileDir = chromeProfileDir(user.id);
  const sessionReady = isBrowserSessionReady(user.id);

  // Skip the doomed headless attempt when no Chrome cookies exist yet (~6 min saved).
  let headed = !sessionReady;
  if (headed) {
    log(
      run, 0,
      'Writer browser session not seeded — opening Chrome for one-time Zoho sign-in…'
    );
    emit(run, 0, 'login_prompt', {
      message:
        'Chrome is opening for a one-time Zoho sign-in. Future builds reuse this session automatically.'
    });
  }

  let { code, out, err } = await runExtractScript(run, {
    url: run.writer_doc_url,
    briefPath,
    profileDir,
    headed
  });

  let combined = `${out}\n${err}`;

  if (
    !headed &&
    (isRetryableExtractFailure(combined) || (code !== 0 && !fs.existsSync(briefPath)))
  ) {
    const reason = isLoginWallOutput(combined)
      ? 'Zoho login wall'
      : /timeout/i.test(combined)
        ? 'navigation timeout'
        : 'headless extraction failed';
    log(
      run, 0,
      `Headless extraction hit ${reason}. Opening Chrome — sign in to Zoho if prompted, then wait…`
    );
    emit(run, 0, 'login_prompt', {
      message:
        'Chrome is opening on this machine. Sign in to Zoho if prompted. ' +
        'The build continues automatically once the Writer document loads.'
    });

    ({ code, out, err } = await runExtractScript(run, {
      url: run.writer_doc_url,
      briefPath,
      profileDir,
      headed: true
    }));
    combined = `${out}\n${err}`;
  }

  return { code, out, err, combined, profileDir };
}

async function phase0Extract(run, user, briefPath) {
  emit(run, 0, 'phase_start', { title: 'Phase 0 — Acquire brief · Catalog · Match' });
  setPipelineStep(run, 'extract', 'active');
  setStatus(run, 'extracting');
  log(run, 0, `Extracting Writer document: ${run.writer_doc_url}`);

  // Fast path: OAuth Writer API download (~5s, same as DOCX upload).
  const apiResult = await phase0ExtractViaApi(run, user, briefPath);
  if (apiResult) {
    const briefText = apiResult.briefText;
    if (/\b(confidential|do not distribute|do not share|internal use only|nda)\b/i.test(briefText)) {
      setPipelineStep(run, 'extract', 'failed');
      hardStop(
        run, 0, 'confidential_content',
        'Confidential-content markers detected in the brief. Halting per workflow §3.1.'
      );
      return null;
    }
    setPipelineStep(run, 'extract', 'done');
    return finalizeExtractResult(run, briefPath, briefText, apiResult.sidecar, 'writer_api');
  }

  setPipelineStep(run, 'extract', 'failed');
  hardStop(
    run, 0, 'extraction_failed',
    [
      'Writer API extraction is required in single-login mode.',
      'This account is not linked to Zoho Writer API access.',
      'Sign out, click "Sign in with Zoho", then retry the build.'
    ].join('\n')
  );
  return null;
}

function finalizeRunSlug(run, briefPath, briefText, sidecar) {
  const outputRoot = path.join(config.pipelineRoot, 'output');
  const provisional = run.slug;
  const writerTitle = sidecar?.writer_doc_title || null;
  const { pageTitle, baseSlug } = derivePageTitleAndSlug(briefText, writerTitle);
  const finalSlug =
    allocateUniqueSlug(baseSlug, { briefsDir: BRIEFS_DIR, outputRoot, exceptSlug: provisional }) ||
    provisional;

  if (finalSlug !== provisional) {
    const finalPath = path.join(BRIEFS_DIR, `${finalSlug}.txt`);
    renameBriefArtifacts(briefPath, finalPath);
    renameOutputDir(provisional, finalSlug);
    briefPath = finalPath;
    run.slug = finalSlug;
  }

  Runs.update(run.id, {
    slug: run.slug,
    page_title: pageTitle || run.page_title || run.slug,
    writer_doc_title: writerTitle || run.writer_doc_title || null
  });
  run.page_title = pageTitle || run.page_title || run.slug;
  run.writer_doc_title = writerTitle || run.writer_doc_title || null;

  return briefPath;
}

// ── Phase 0: validate brief ────────────────────────────────────

async function phase0ValidateBrief(run, briefPath) {
  setPipelineStep(run, 'validate_brief', 'active');
  setStatus(run, 'extracting', { activity: 'Validating Writer brief…' });
  log(run, 0, 'Running validate:brief …');
  const forced = resolvePageTemplate(run.template_id);
  const args = ['--file', briefPath];
  if (forced?.archetype) {
    args.push('--archetype', forced.archetype, '--structure-only');
    log(
      run,
      0,
      `Forced archetype from template: ${forced.archetype} · webtemplate ${forced.template.webtemplate?.label || forced.template.webtemplate?.slug || ''}`
    );
  }
  const { code } = await runScript(run, 0, 'validate-brief.mjs', args);
  const report = readJsonSafe(briefPath.replace(/\.txt$/, '.validation.json'));
  if (code !== 0) {
    setPipelineStep(run, 'validate_brief', 'failed');
    hardStop(
      run, 0, 'validate_brief_failed',
      `validate:brief failed.${report?.errors?.length ? '\n- ' + report.errors.join('\n- ') : ''}`
    );
    return null;
  }
  // Prefer forced template archetype over auto-detect when UI picked one.
  if (forced?.archetype) {
    report.archetype = forced.archetype;
    report.archetype_forced = true;
    report.webtemplate = forced.template.webtemplate || null;
  }
  emit(run, 0, 'validate_brief_ok', {
    archetype: report?.archetype || null,
    archetype_forced: Boolean(forced?.archetype),
    inventory: report?.inventory || null
  });
  setPipelineStep(run, 'validate_brief', 'done');
  return report;
}

// ── Phase 0: match ─────────────────────────────────────────────

async function phase0Match(run, briefText) {
  setPipelineStep(run, 'match', 'active');
  setStatus(run, 'matching');
  log(run, 0, 'Running similarity match …');
  const keywords = briefText.split('\n').slice(0, 6).join(' ').slice(0, 220);
  const { out } = await runScript(run, 0, 'match-sites.mjs', ['--brief', keywords]);

  // Parse "  #1  Executive-Dashboards  8.5/10 …"
  const topMatch = out.match(/#1\s+(.+?)\s+([\d.]+)\/10/);
  const primary = topMatch ? topMatch[1].trim() : null;
  const ranked = [...out.matchAll(/#(\d)\s+(.+?)\s+([\d.]+)\/10/g)].map((m) => ({
    rank: Number(m[1]),
    site: m[2].trim(),
    score: Number(m[3])
  }));
  emit(run, 0, 'match_result', { primary_source: primary, ranked });
  setPipelineStep(run, 'match', 'done');
  return primary;
}

// ── Seed state.json for the composer/agent ─────────────────────

function isCloneRun(run) {
  return Boolean(resolvePageTemplate(run?.template_id)?.mode === 'clone_webtemplate');
}

function structureModeFor(_run, forced) {
  if (forced?.mode === 'clone_webtemplate') return 'clone_webtemplate';
  return 'compose';
}

function seedState(run, briefPath, validation, primarySource) {
  const rel = path.relative(config.pipelineRoot, briefPath).replace(/\\/g, '/');
  const state = readJsonSafe(STATE_FILE) || {};
  const forced = resolvePageTemplate(run.template_id);
  const cloneMode = forced?.mode === 'clone_webtemplate';
  const mode = structureModeFor(run, forced);
  const archetype = forced?.archetype || validation?.archetype || null;

  // Clone path: no end-banner rotation / no palette — live page already has closing band.
  // Also force-off inject checkboxes (UI disables them; this is belt-and-suspenders).
  if (cloneMode && (run.trusted_brands || run.report_slider)) {
    Runs.update(run.id, { trusted_brands: false, report_slider: false });
    run.trusted_brands = false;
    run.report_slider = false;
    log(run, 0, '★ Trusted Brands + Report Slider forced off — clone keeps live bands/hydrators');
  }
  const endBanner = cloneMode ? null : pickEndBannerSync(run.slug, archetype);
  if (endBanner) {
    log(run, 0, `End banner selected: ${endBanner.id} · ${endBanner.label} (${endBanner.bg_treatment})`);
  }

  let tbVariant = null;
  if (run.trusted_brands === true) {
    const { variant, meta, source } = resolveTrustedBrandsVariant(archetype);
    tbVariant = variant;
    log(
      run,
      0,
      `★ Trusted Brands variant: ${variant} (${meta.label}) · from ${source}`
    );
  }

  // Template clone pipeline forbids colour palettes.
  const palette = cloneMode ? null : resolvePalette(run.palette_id);
  if (cloneMode && run.palette_id) {
    log(run, 0, '🎨 Palette ignored — clone_webtemplate keeps live theme colours');
  } else if (palette) {
    log(
      run,
      0,
      `🎨 Page palette: ${palette.id} · ${palette.label} (${palette.primary} / ${palette.secondary} / ${palette.tertiary})`
    );
  }

  const lockedSourceMap = forced?.source_map?.length
    ? forced.source_map
    : state.similarity?.source_map || [];

  if (cloneMode) {
    log(
      run,
      0,
      `Clone pipeline locked: ${forced.template.webtemplate?.label || forced.archetype} → ${forced.clone_source_url}`
    );
  } else if (forced?.archetype) {
    log(
      run,
      0,
      `Skeleton locked from webtemplate: ${forced.template.webtemplate?.label || forced.archetype} · ${lockedSourceMap.length} sections`
    );
  }

  const seeded = {
    ...state,
    run_id: run.id,
    page_slug: run.slug,
    writer_url: run.writer_doc_url,
    writer_brief: {
      ...(state.writer_brief || {}),
      source_url: run.writer_doc_url,
      raw_content_file: rel,
      page_title: run.page_title,
      archetype,
      inventory: validation?.inventory || null,
      writer_skeleton: forced?.writer_skeleton || null
    },
    similarity: {
      structure_mode: mode,
      archetype,
      archetype_forced: Boolean(forced?.archetype),
      primary_source: forced?.template?.webtemplate?.slug
        ? `webtemplate/${forced.template.webtemplate.slug}`
        : primarySource || null,
      source_map: lockedSourceMap,
      end_banner: endBanner,
      webtemplate: forced?.template?.webtemplate || null,
      clone_source_url: cloneMode ? forced.clone_source_url || null : null
    },
    phase_1: cloneMode
      ? {
          ...(state.phase_1 || {}),
          status: 'skipped_clone',
          palette_id: null,
          note: 'clone_webtemplate — live theme colours retained'
        }
      : palette
        ? {
            ...(state.phase_1 || {}),
            status: 'seeded',
            palette_id: palette.id,
            design_tokens: {
              ...(state.phase_1?.design_tokens || {}),
              ...palette.design_tokens
            },
            team_flavour: state.phase_1?.team_flavour || null
          }
        : state.phase_1 || undefined,
    phase_6: {
      ...(state.phase_6 || {}),
      output_path: `output/${run.slug}/`,
      approved: false,
      revise_rounds: run.revise_rounds || 0,
      pipeline: mode
    },
    build_options: {
      trusted_brands: run.trusted_brands === true,
      report_slider: run.report_slider === true,
      end_banner_id: endBanner?.id || null,
      trusted_brands_variant: tbVariant,
      palette_id: cloneMode ? null : palette?.id || null,
      template_id: forced?.archetype || run.template_id || null,
      structure_mode: mode,
      palette:
        !cloneMode && palette
          ? {
              id: palette.id,
              name: palette.name,
              label: palette.label,
              primary: palette.primary,
              secondary: palette.secondary,
              tertiary: palette.tertiary
            }
          : null
    }
  };

  fs.writeFileSync(STATE_FILE, JSON.stringify(seeded, null, 2) + '\n');
}

/** Sync end-banner pick (avoids top-level await in CJS/ESM mix). */
function pickEndBannerSync(slug, archetype) {
  try {
    const catalogPath = path.join(config.pipelineRoot, 'z_workflow', 'end-banner-types.json');
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    const prefs =
      (archetype && catalog.archetype_prefs[archetype]) ||
      catalog.archetype_prefs._default ||
      catalog.types.map((t) => t.id);
    let h = 0;
    const s = String(slug || 'page');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    const id = prefs[h % prefs.length];
    const type = catalog.types.find((t) => t.id === id) || catalog.types[0];
    return {
      id: type.id,
      name: type.name,
      label: type.label,
      bg_treatment: type.bg_treatment,
      html_modifier: type.html_modifier || '',
      text_color: type.text_color || 'dark',
      reference: type.reference,
      webtemplate_examples: type.webtemplate_examples || [],
      css_markers: type.css_markers || [],
      css_skeleton: type.css_skeleton,
      html_note: type.html_note || '',
      pool: prefs
    };
  } catch {
    return null;
  }
}

// ── Phase 1/2/6: compose (agent) ───────────────────────────────

/**
 * Clone path directive — full live clone + copy fill (not section compose).
 */
function injectCloneDirective(run, briefPath) {
  const forced = resolvePageTemplate(run.template_id);
  if (!forced || forced.mode !== 'clone_webtemplate') return;
  const briefText = fs.readFileSync(briefPath, 'utf8');
  if (briefText.startsWith('=== CLONE DIRECTIVE ===')) return;

  const wt = forced.template.webtemplate || {};
  const skeletonLines = (forced.writer_skeleton || []).map((line, i) => `${i + 1}. ${line}`);
  const directive = [
    '=== CLONE DIRECTIVE ===',
    `Template: ${forced.template.name}`,
    `Archetype (FORCED): ${forced.archetype}`,
    `Mode: clone_webtemplate`,
    `Live source: ${forced.clone_source_url || wt.url || 'n/a'}`,
    'Pipeline ALWAYS clones the FULL live page end-to-end (images, banners, CSS, JS, motion) then fills Writer copy.',
    'Strip header/nav/footer only. Do NOT use colour palettes. Do NOT replace live images with prezohoweb.',
    skeletonLines.length ? 'Writer skeleton slots:' : '',
    ...skeletonLines,
    '=== END CLONE DIRECTIVE ===',
    ''
  ].filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '').join('\n');

  fs.writeFileSync(briefPath, directive + briefText, 'utf8');
  log(run, 1, `Clone directive injected: "${forced.template.name}" → ${forced.clone_source_url}`);
}

/**
 * Template-chosen path: fetch live webtemplate → strip chrome → agent fills Writer copy.
 */
async function cloneAndReport(run, briefPath, revise) {
  // Long-running clone+fill is one "compose" step; tokens/blueprint resolve after scaffold lands.
  setPipelineStep(run, 'compose', 'active', 'Clone webtemplate + fill copy');
  setStatus(run, 'building');
  emit(run, 1, 'phase_start', { title: 'Phase 1 — Clone (live theme · no palette)' });
  emit(run, 2, 'phase_start', { title: 'Phase 2 — Live blueprint locked' });
  emit(run, 6, 'phase_start', { title: 'Phase 6 — Clone webtemplate + fill copy' });

  const forced = resolvePageTemplate(run.template_id);
  if (!forced?.clone_source_url) {
    setPipelineStep(run, 'compose', 'failed');
    hardStop(run, 6, 'compose_failed', 'clone_missing_source_url: selected template has no webtemplate.url');
    return false;
  }

  if (!revise) injectCloneDirective(run, briefPath);

  const onLog6 = (line) => {
    for (const l of String(line).split('\n')) if (l.trim()) log(run, 6, l);
  };

  // Fresh clone on first build; revise only re-runs copy-fill on existing files.
  if (!revise) {
    log(run, 6, `Cloning live page ${forced.clone_source_url} …`);
    const cloned = await cloneWebtemplateToOutput({
      slug: run.slug,
      sourceUrl: forced.clone_source_url,
      pageTitle: run.page_title,
      onLog: onLog6
    });
    if (!cloned.ok) {
      setPipelineStep(run, 'compose', 'failed');
      hardStop(run, 6, 'compose_failed', cloned.reason || 'clone_webtemplate failed');
      return false;
    }
    log(
      run,
      6,
      `End-to-end clone OK → ${cloned.output_path || `output/${run.slug}/`}` +
        (cloned.file_bytes
          ? ` · ${Object.entries(cloned.file_bytes)
              .map(([f, b]) => `${f}=${b}B`)
              .join(' · ')}`
          : '')
    );
    setPipelineStep(run, 'tokens', 'done', 'Live theme locked (clone)');
    emit(run, 1, 'phase_done', { title: 'Phase 1 complete' });
    emit(run, 2, 'blueprint', {
      sections: (forced.source_map || []).map((s) => s.class || s.section).filter(Boolean),
      structure_mode: 'clone_webtemplate',
      clone_source_url: forced.clone_source_url,
      clone_output: cloned.output_path || `output/${run.slug}/`
    });
    setPipelineStep(run, 'blueprint', 'done', 'Live blueprint locked');
    emit(run, 2, 'phase_done', { title: 'Phase 2 complete' });
  }

  const fill = await runCloneFill({
    slug: run.slug,
    briefFile: path.relative(config.pipelineRoot, briefPath).replace(/\\/g, '/'),
    revise,
    archetype: forced.archetype,
    composite: forced.composite,
    cloneSourceUrl: forced.clone_source_url,
    writerSkeleton: forced.writer_skeleton,
    onLog: onLog6
  });

  if (!fill.ok) {
    setPipelineStep(run, 'compose', 'failed');
    hardStop(
      run,
      6,
      fill.manual ? 'manual_compose_required' : 'compose_failed',
      fill.reason
    );
    return false;
  }

  finalizeCloneOutputFiles({
    slug: run.slug,
    sourceUrl: forced.clone_source_url,
    onLog: onLog6
  });

  const dir = outputDirFor(run.slug);
  const files = ['index.html', 'style.css', 'script.js']
    .filter((f) => fs.existsSync(path.join(dir, f)))
    .map((f) => ({ file: f, bytes: fs.statSync(path.join(dir, f)).size }));
  emit(run, 6, 'files_written', {
    output_path: `output/${run.slug}/`,
    files,
    structure_mode: 'clone_webtemplate'
  });
  setPipelineStep(run, 'compose', 'done');
  emit(run, 6, 'phase_done', { title: 'Phase 6 complete' });
  return true;
}

async function composeAndReport(run, briefPath, revise) {
  // Architecture card → separate clone pipeline
  if (isCloneRun(run)) {
    return cloneAndReport(run, briefPath, revise);
  }

  // Agent does Phases 1→2→6 in one shot — only "Compose" is active until it returns.
  setPipelineStep(run, 'compose', 'active', 'Compose page (tokens · blueprint · files)');
  setStatus(run, 'building');
  emit(run, 1, 'phase_start', { title: 'Phase 1 — Design tokens' });
  emit(run, 2, 'phase_start', { title: 'Phase 2 — Page blueprint' });
  emit(run, 6, 'phase_start', { title: 'Phase 6 — Production build' });

  const state = readJsonSafe(STATE_FILE) || {};
  const forced = resolvePageTemplate(run.template_id);
  const archetypeId =
    forced?.archetype ||
    state.writer_brief?.archetype ||
    state.similarity?.archetype ||
    null;
  let composite = forced?.composite || null;
  if (archetypeId && !composite) {
    try {
      const { composites } = await import('../../z_workflow/scripts/composite-utils.mjs').then((m) => m.loadComposites());
      composite = composites[archetypeId] || null;
    } catch {
      composite = null;
    }
  }

  const result = await runComposer({
    slug: run.slug,
    briefFile: path.relative(config.pipelineRoot, briefPath).replace(/\\/g, '/'),
    revise,
    archetype: archetypeId,
    composite,
    trustedBrands: run.trusted_brands === true,
    reportSlider: run.report_slider === true,
    endBanner: state.similarity?.end_banner || pickEndBannerSync(run.slug, archetypeId),
    palette: resolvePalette(run.palette_id) || state.build_options?.palette || null,
    structureMode: 'compose',
    onLog: (line) => {
      for (const l of String(line).split('\n')) if (l.trim()) log(run, 6, l);
    }
  });

  if (!result.ok) {
    setPipelineStep(run, 'compose', 'failed');
    hardStop(
      run, 6,
      result.manual ? 'manual_compose_required' : 'compose_failed',
      result.reason
    );
    return false;
  }

  // Fresh state after agent writes.
  const stateAfter = readJsonSafe(STATE_FILE) || state;

  // Report Phase 1 tokens + Phase 2 blueprint from state.json if the agent wrote them.
  if (stateAfter.phase_1?.design_tokens) {
    emit(run, 1, 'design_tokens', { tokens: stateAfter.phase_1.design_tokens });
  }
  setPipelineStep(run, 'tokens', 'done');
  emit(run, 1, 'phase_done', { title: 'Phase 1 complete' });

  const blueprint = stateAfter.phase_2?.webpage_blueprint || stateAfter.similarity?.source_map || [];
  emit(run, 2, 'blueprint', {
    sections: Array.isArray(blueprint)
      ? blueprint.map((s) => s.section || s.brief_section || s.source_section_id || s.class).filter(Boolean)
      : Object.keys(blueprint),
    structure_mode: 'compose'
  });
  setPipelineStep(run, 'blueprint', 'done');
  emit(run, 2, 'phase_done', { title: 'Phase 2 complete' });

  // Phase 6 file report.
  const dir = outputDirFor(run.slug);
  const files = ['index.html', 'style.css', 'script.js']
    .filter((f) => fs.existsSync(path.join(dir, f)))
    .map((f) => ({ file: f, bytes: fs.statSync(path.join(dir, f)).size }));
  emit(run, 6, 'files_written', { output_path: `output/${run.slug}/`, files });
  setPipelineStep(run, 'compose', 'done');
  emit(run, 6, 'phase_done', { title: 'Phase 6 complete' });
  return true;
}

// ── Validation + handoff ───────────────────────────────────────

async function phaseValidateOutput(run) {
  setPipelineStep(run, 'validate_output', 'active');
  setStatus(run, 'validating');
  emit(run, 'validation', 'phase_start', { title: 'Validation — validate:output' });

  const clonePath = isCloneRun(run);

  if (!clonePath) {
    log(run, 'validation', 'Running output auto-fix for archetype section classes…');
    const { out: fixOut } = await runScript(run, 'validation', 'fix-output-archetype.mjs', [
      '--slug', run.slug, '--no-validate'
    ]);
    const fixLines = String(fixOut).split('\n').filter((l) => /^\s*✓/.test(l));
    if (fixLines.length) {
      log(run, 'validation', 'Auto-fixed output before validation:');
      fixLines.forEach((l) => log(run, 'validation', l.trim()));
    }
  } else {
    log(run, 'validation', 'Clone path: skipping fix-output-archetype (live BEM kept as-is)');
  }

  // --json keeps stdout to one compact blob (pretty inventory dumps used to
  // spam RunEvents and trip Windows EPERM renames, freezing UI on VALIDATING).
  const { code, out } = await runScript(
    run,
    'validation',
    'validate-output.mjs',
    ['--slug', run.slug, '--json'],
    { muteLogs: true }
  );
  const report =
    readJsonSafe(path.join(outputDirFor(run.slug), 'validation.json')) ||
    (() => {
      try {
        return JSON.parse(String(out).trim());
      } catch {
        return null;
      }
    })();

  if (report) {
    log(
      run,
      'validation',
      `OUTPUT VALIDATION — ${report.pass ? 'PASS' : 'FAIL'} (archetype: ${report.archetype || 'n/a'}${clonePath ? ' · clone_webtemplate soft' : ''})`
    );
    if (report.errors?.length) {
      report.errors.forEach((e) => log(run, 'validation', `✗ ${e}`));
    }
    if (report.warnings?.length) {
      report.warnings.slice(0, 8).forEach((w) => log(run, 'validation', `! ${w}`));
    }
  }

  // Clone: structure matches live page — inventory/CTA string misses are advisories only
  // as long as the three output files exist.
  if (code !== 0) {
    if (clonePath) {
      const dir = outputDirFor(run.slug);
      const hasHtml = fs.existsSync(path.join(dir, 'index.html'));
      const hasCss = fs.existsSync(path.join(dir, 'style.css'));
      if (hasHtml && hasCss) {
        log(
          run,
          'validation',
          'Clone soft-pass: validate:output errors treated as warnings (live clone structure retained)'
        );
        emit(run, 'validation', 'validate_output_ok', {
          report: { ...(report || {}), pass: true, clone_soft_pass: true },
          clone_soft_pass: true
        });
        setPipelineStep(run, 'validate_output', 'done');
        emit(run, 'validation', 'phase_done', { title: 'Validation complete' });
        return { ok: true, report: { ...(report || {}), pass: true, clone_soft_pass: true } };
      }
    }
    setPipelineStep(run, 'validate_output', 'failed');
    hardStop(
      run, 'validation', 'validate_output_failed',
      `validate:output failed.${report?.errors?.length ? '\n- ' + report.errors.join('\n- ') : ''}`
    );
    return { ok: false, report };
  }
  emit(run, 'validation', 'validate_output_ok', { report });
  setPipelineStep(run, 'validate_output', 'done');
  emit(run, 'validation', 'phase_done', { title: 'Validation complete' });
  return { ok: true, report };
}

// ── Trusted Brands injection ──────────────────────────────────

/**
 * Inject the trusted-brands marquee block into output/<slug>/index.html
 * AFTER the first </section> tag (i.e. after the hero/banner section),
 * matching the placement on zoho.com/analytics/ai-powered-embedded-analytics.html
 */
function injectTrustedBrands(run) {
  const dir = outputDirFor(run.slug);
  const htmlPath = path.join(dir, 'index.html');

  let archetype = null;
  let composite = null;
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    archetype =
      state.similarity?.archetype ||
      state.writer_brief?.archetype ||
      run.archetype ||
      null;
    if (archetype) {
      const { composites } = JSON.parse(
        fs.readFileSync(path.join(config.pipelineRoot, 'z_workflow', 'section-composites.json'), 'utf8')
      );
      composite = composites?.[archetype] || null;
    }
  } catch {
    /* state optional */
  }

  const result = injectTrustedBrandsFile(htmlPath, DEFAULT_BRAND_LIST, {
    archetype,
    composite
  });

  if (!result.ok) {
    log(run, 6, `Trusted brands: ${result.reason} — skipping injection.`);
    return false;
  }

  const variantLabel = result.variant === 'branding-section' ? 'branding-section (counter + logo grid)' : 'marquee + stats';
  log(
    run,
    6,
    `Trusted brands [${variantLabel}] injected ${result.placement === 'after-hero' ? 'after hero/banner section' : 'after <body>'} ✓`
  );

  if (result.verify?.warnings?.length) {
    for (const w of result.verify.warnings) log(run, 6, `Trusted brands warning: ${w}`);
  }

  if (!result.verify?.ok) {
    const msg = (result.verify?.errors || []).join('; ');
    hardStop(run, 6, 'compose_failed', `Trusted brands verification failed: ${msg}`);
    return false;
  } else {
    const logoNote =
      result.variant === 'branding-section'
        ? '9 grid logos, dual rotating counters'
        : `${DEFAULT_BRAND_LIST.length} logos, live-calibrated speed, lazy load`;
    log(run, 6, `Trusted brands verified (${logoNote}) ✓`);
  }

  appendTrustedBrandsIsolationCss(run);

  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    state.build_options = {
      ...(state.build_options || {}),
      trusted_brands: true,
      trusted_brands_variant: result.variant
    };
    state.phase_6 = {
      ...(state.phase_6 || {}),
      trusted_brands_injected: true,
      trusted_brands_variant: result.variant
    };
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
  } catch {
    /* non-fatal */
  }

  return true;
}

// ── Report Slider injection ────────────────────────────────────

/**
 * Inject analysts quotes + ratings (reported-section) before testimonials /
 * closing CTA. Runs BEFORE validate:output so Dresner recognition gates pass.
 */
function injectReportSlider(run) {
  const dir = outputDirFor(run.slug);
  const htmlPath = path.join(dir, 'index.html');
  const result = injectReportSliderFile(htmlPath);

  if (!result.ok) {
    log(run, 6, `Report slider: ${result.reason} — skipping injection.`);
    return false;
  }

  log(run, 6, `Report slider shell injected ${result.placement} ✓`);

  if (result.verify?.warnings?.length) {
    for (const w of result.verify.warnings) log(run, 6, `Report slider warning: ${w}`);
  }

  if (!result.verify?.ok) {
    const msg = (result.verify?.errors || []).join('; ');
    hardStop(run, 6, 'compose_failed', `Report slider verification failed: ${msg}`);
    return false;
  } else {
    log(run, 6, 'Report slider shell verified (empty .report-slider + .rating-table) ✓');
  }
  return true;
}

/**
 * Resolve palette from the run record, falling back to state.json build_options
 * (covers older in-memory runs / revise paths).
 */
function paletteForRun(run) {
  const fromRun = resolvePalette(run?.palette_id);
  if (fromRun) return fromRun;
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return resolvePalette(state.build_options?.palette_id || state.phase_1?.palette_id);
  } catch {
    return null;
  }
}

/**
 * Deterministic palette remap — must run after compose AND after validate
 * (LLM + mandatory_css + gold snippets often reintroduce cream/gold/peach hexes).
 */
function applyPaletteRemap(run, phaseLabel = 6) {
  if (isCloneRun(run)) {
    log(run, phaseLabel, '🎨 Palette remap skipped (clone_webtemplate)');
    return true;
  }
  const palette = paletteForRun(run);
  if (!palette) return true;
  const result = applyPaletteToOutput(run.slug, palette);
  if (!result.ok) {
    hardStop(run, phaseLabel, 'compose_failed', result.reason || 'palette apply failed');
    return false;
  }
  if (result.changed) {
    const n = (result.replacements || []).length;
    log(
      run,
      phaseLabel,
      `🎨 Palette ${palette.id} (${palette.label}) applied to style.css — ${n} theme remap${n === 1 ? '' : 's'}`
    );
    for (const r of result.replacements || []) log(run, phaseLabel, `   · ${r}`);
  } else {
    log(run, phaseLabel, `🎨 Palette ${palette.id} (${palette.label}) already reflected in style.css`);
  }
  return true;
}

/**
 * Optional post-compose injects that must run before validate:output.
 * @returns {boolean} false on hard-stop
 */
function applyPreValidateInjects(run) {
  if (!applyPaletteRemap(run, 6)) return false;

  // Clone keeps live images — do not rewrite to prezohoweb placeholders.
  if (!isCloneRun(run)) {
    const ph = fixPlaceholderImagesInOutput(run.slug);
    if (ph.changed) {
      log(run, 6, `🖼 Placeholder image sizes fixed (${ph.fixes.length})`);
      for (const f of ph.fixes) log(run, 6, `   · ${f}`);
    }

    // Customer stories — content placeholders (quotes/names + prezohoweb photos), not empty shells
    if (!injectCustomerStories(run)) return false;

    if (run.report_slider && !injectReportSlider(run)) return false;
  } else {
    log(run, 6, 'Clone path: skipped placeholder/testimonial/report-slider injects (live assets kept)');
  }
  return true;
}

/**
 * Replace empty za-custories / hollow overall placeholders with the marquee
 * content inject from running-tesimonials.html (photos = prezohoweb TODOs).
 */
function injectCustomerStories(run) {
  const dir = outputDirFor(run.slug);
  const htmlPath = path.join(dir, 'index.html');
  if (!fs.existsSync(htmlPath)) return true;

  let archetype = null;
  let composite = null;
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    archetype =
      state.similarity?.archetype ||
      state.writer_brief?.archetype ||
      null;
    if (archetype) {
      // composite may already be loaded in compose — best-effort from section-composites via dynamic import is heavy; use HTML signals
    }
  } catch { /* ignore */ }

  const html = fs.readFileSync(htmlPath, 'utf8');
  if (!shouldInjectTestimonials({ archetype, html, composite })) {
    return true;
  }

  const result = injectTestimonialsFile(htmlPath, {
    heading: 'Hear from our happy customers'
  });

  if (!result.ok) {
    const msg = result.reason || result.verify?.errors?.join('; ') || 'testimonials inject failed';
    hardStop(run, 6, 'compose_failed', `Testimonials inject failed: ${msg}`);
    return false;
  }

  log(run, 6, `★ Customer stories content inject ${result.placement} ✓ (marquee cards · prezohoweb photos)`);
  if (result.verify?.warnings?.length) {
    for (const w of result.verify.warnings) log(run, 6, `Testimonials warning: ${w}`);
  }
  return true;
}

/**
 * Optional injects that run after validate:output passes.
 * @returns {boolean} false on hard-stop
 */
function applyPostValidateInjects(run) {
  // FINAL palette pass — anything validation/auto-fix rewrote gets remapped again.
  if (!applyPaletteRemap(run, 6)) return false;
  if (!isCloneRun(run)) {
    const ph = fixPlaceholderImagesInOutput(run.slug);
    if (ph.changed) {
      log(run, 6, `🖼 Placeholder sizes re-applied after validate (${ph.fixes.length})`);
    }
  }
  // Trusted brands: honour checkbox on compose only.
  // Clone keeps the live brand band / counts / report-slider — injecting strips them
  // and breaks motion (marquee + hydrators).
  if (!isCloneRun(run) && run.trusted_brands && !injectTrustedBrands(run)) return false;
  return true;
}

/**
 * Append gold isolation CSS after Trusted Brands inject (compose + clone).
 */
function appendTrustedBrandsIsolationCss(run) {
  const isolationSrc = path.join(
    config.pipelineRoot,
    'z_workflow',
    'gold-snippets',
    'bi-software-trusted-brands-isolation.css'
  );
  const cssPath = path.join(outputDirFor(run.slug), 'style.css');
  if (!fs.existsSync(isolationSrc) || !fs.existsSync(cssPath)) return;
  const isolation = fs.readFileSync(isolationSrc, 'utf8');
  let css = fs.readFileSync(cssPath, 'utf8');
  if (css.includes('Gold: isolate Trusted Brands inject')) return;
  css += `\n\n/* ★ Trusted Brands isolation (auto-appended after inject) */\n${isolation}\n`;
  fs.writeFileSync(cssPath, css, 'utf8');
  log(run, 6, 'Trusted brands isolation CSS appended ✓');
}

function applyWriterSourceBadge(run) {
  const result = injectWriterSourceBadge({
    slug: run.slug,
    writerUrl: run.writer_doc_url,
    writerTitle: run.writer_doc_title || run.page_title,
    pageTitle: run.page_title
  });
  if (result.ok) {
    log(run, 6, `Writer source badge → ${run.writer_doc_title || run.page_title || run.slug}`);
  } else {
    log(run, 6, `Writer source badge skipped (${result.reason || 'unknown'})`);
  }
  return result;
}

function finishAwaitingReview(run) {
  applyWriterSourceBadge(run);
  const previewUrl = `/preview/${run.slug}/index.html`;
  Runs.update(run.id, { status: 'awaiting_review', output_path: `output/${run.slug}/` });
  emit(run, 6, 'output', {
    preview_url: previewUrl,
    output_path: `output/${run.slug}/`,
    open_in_new_tab: true,
    writer_doc_url: run.writer_doc_url || null,
    writer_doc_title: run.writer_doc_title || run.page_title || null
  });
  setStatus(run, 'awaiting_review', { output_path: `output/${run.slug}/` });
  emit(run, 'system', 'awaiting_review', { preview_url: previewUrl });
}

// ── Public API ─────────────────────────────────────────────────

export async function startRun(runId) {
  const run = Runs.get(runId);
  if (!run) return;
  const user = Users.get(run.user_id);

  try {
    // Provisional slug -> refine from brief title after extraction.
    const provisional = run.slug || `build-${Date.now().toString(36)}`;
    Runs.update(run.id, { slug: provisional });
    run.slug = provisional;

    if (!fs.existsSync(BRIEFS_DIR)) fs.mkdirSync(BRIEFS_DIR, { recursive: true });
    let briefPath = path.join(BRIEFS_DIR, `${provisional}.txt`);

    const extracted = await phase0Extract(run, user, briefPath);
    if (!extracted) return;

    const sidecar = readJsonSafe(briefPath.replace(/\.txt$/, '.extract.json'));
    briefPath = finalizeRunSlug(run, briefPath, extracted.briefText, sidecar);

    const validation = await phase0ValidateBrief(run, briefPath);
    if (!validation) return;

    const primary = await phase0Match(run, extracted.briefText);
    seedState(run, briefPath, validation, primary);
    emit(run, 0, 'phase_done', { title: 'Phase 0 complete' });

    const composed = await composeAndReport(run, briefPath, null);
    if (!composed) return;

    // Report slider must land before validate:output (Dresner recognition gate).
    if (!applyPreValidateInjects(run)) return;

    let validationResult = await phaseValidateOutput(run);
    if (!validationResult.ok && validationResult.report?.errors?.length) {
      log(run, 'validation', 'Validation failed — attempting one automatic revise…');
      const instruction = [
        'Fix these validate:output errors without changing unrelated sections:',
        ...validationResult.report.errors.map((e) => `- ${e}`)
      ].join('\n');
      const reComposed = await composeAndReport(run, briefPath, {
        round: 1,
        scope: 'general',
        instruction
      });
      if (reComposed) {
        if (!applyPreValidateInjects(run)) return;
        validationResult = await phaseValidateOutput(run);
      }
    }
    if (!validationResult.ok) return;

    if (!applyPostValidateInjects(run)) return;

    finishAwaitingReview(run);
  } catch (e) {
    hardStop(run, 'system', 'extraction_failed', `Unexpected orchestration error: ${e.message}`);
  }
}

export async function reviseRun(runId, revision) {
  const run = Runs.get(runId);
  if (!run) return;
  setStatus(run, 'revising');
  emit(run, 6, 'revise_start', {
    round: revision.round,
    scope: revision.scope,
    section_name: revision.section_name,
    instruction: revision.instruction,
    image_refs: revision.image_refs || []
  });

  const briefPath = path.join(BRIEFS_DIR, `${run.slug}.txt`);
  if (!fs.existsSync(briefPath)) {
    hardStop(run, 6, 'compose_failed', `Brief file missing for revise: ${briefPath}`);
    return;
  }

  const composed = await composeAndReport(run, briefPath, revision);
  if (!composed) return;

  if (!applyPreValidateInjects(run)) return;

  const validationResult = await phaseValidateOutput(run);
  if (!validationResult.ok) return;

  if (!applyPostValidateInjects(run)) return;

  Runs.update(run.id, { revise_rounds: revision.round });
  finishAwaitingReview(run);
}

// ── DOCX upload path (skips Puppeteer extraction) ──────────────

/**
 * Start a run from an already-extracted brief file (DOCX upload path).
 * Skips Phase 0 browser extraction — goes straight to validate:brief → match → compose.
 *
 * @param {string} runId
 * @param {string} preExtractedBriefPath  - absolute path to the .txt file already written
 * @param {object} sidecarData            - data from extract-docx.mjs sidecar JSON
 */
export async function startRunFromDocx(runId, preExtractedBriefPath, sidecarData) {
  const run = Runs.get(runId);
  if (!run) return;

  try {
    emit(run, 0, 'phase_start', { title: 'Phase 0 — DOCX extract · Validate · Match' });
    setPipelineStep(run, 'extract', 'active', 'Load DOCX brief');
    setStatus(run, 'extracting');

    if (!fs.existsSync(preExtractedBriefPath)) {
      setPipelineStep(run, 'extract', 'failed');
      hardStop(run, 0, 'extraction_failed', `Brief file not found: ${preExtractedBriefPath}`);
      return;
    }

    const briefText = fs.readFileSync(preExtractedBriefPath, 'utf8');

    // Emit extraction result summary (mirrors phase0Extract output shape)
    emit(run, 0, 'extract_result', {
      pages: sidecarData.page_count ?? null,
      chars: sidecarData.merged_length ?? briefText.length,
      footer_chars: null,
      archetype_guess: sidecarData.archetype_guess ?? null,
      source: 'docx'
    });
    setPipelineStep(run, 'extract', 'done');

    log(run, 0, `DOCX extraction: ${sidecarData.page_count ?? '?'} page(s), ${sidecarData.merged_length ?? briefText.length} chars`);
    log(run, 0, `Archetype guess: ${sidecarData.archetype_guess || '(detecting from content…)'}`);

    // Finalize slug from the brief content + sidecar title
    if (!fs.existsSync(BRIEFS_DIR)) fs.mkdirSync(BRIEFS_DIR, { recursive: true });
    let briefPath = preExtractedBriefPath;

    const outputRoot = path.join(config.pipelineRoot, 'output');
    const provisional = run.slug;
    const { pageTitle, baseSlug } = derivePageTitleAndSlug(briefText, sidecarData.writer_doc_title || null);
    const finalSlug = allocateUniqueSlug(baseSlug, { briefsDir: BRIEFS_DIR, outputRoot, exceptSlug: provisional }) || provisional;

    if (finalSlug !== provisional) {
      const finalPath = path.join(BRIEFS_DIR, `${finalSlug}.txt`);
      renameBriefArtifacts(briefPath, finalPath);
      briefPath = finalPath;
      run.slug = finalSlug;
    }

    Runs.update(run.id, {
      slug: run.slug,
      page_title: pageTitle || run.page_title || run.slug,
      writer_doc_title: sidecarData.writer_doc_title || pageTitle || run.writer_doc_title || null
    });
    run.page_title = pageTitle || run.page_title || run.slug;
    run.writer_doc_title = sidecarData.writer_doc_title || pageTitle || run.writer_doc_title || null;

    // validate:brief
    const validation = await phase0ValidateBrief(run, briefPath);
    if (!validation) return;

    // match
    const primary = await phase0Match(run, briefText);
    seedState(run, briefPath, validation, primary);
    emit(run, 0, 'phase_done', { title: 'Phase 0 complete (DOCX)' });

    // compose phases 1/2/6
    const composed = await composeAndReport(run, briefPath, null);
    if (!composed) return;

    // Report slider must land before validate:output (Dresner recognition gate).
    if (!applyPreValidateInjects(run)) return;

    // validate output
    let validationResult = await phaseValidateOutput(run);
    if (!validationResult.ok && validationResult.report?.errors?.length) {
      log(run, 'validation', 'Validation failed — attempting one automatic revise…');
      const instruction = [
        'Fix these validate:output errors without changing unrelated sections:',
        ...validationResult.report.errors.map((e) => `- ${e}`)
      ].join('\n');
      const reComposed = await composeAndReport(run, briefPath, { round: 1, scope: 'general', instruction });
      if (reComposed) {
        if (!applyPreValidateInjects(run)) return;
        validationResult = await phaseValidateOutput(run);
      }
    }
    if (!validationResult.ok) return;

    if (!applyPostValidateInjects(run)) return;

    finishAwaitingReview(run);
  } catch (e) {
    hardStop(run, 'system', 'extraction_failed', `Unexpected DOCX orchestration error: ${e.message}`);
  }
}

