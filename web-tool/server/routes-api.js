import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { config } from './config.js';
import { requireAuth } from './auth-zoho.js';
import { Runs, RunEvents, Revisions, Approvals } from './store.js';
import { subscribe } from './sse.js';
import { startRun, reviseRun, startRunFromDocx } from './orchestrator.js';
import { parseMultipart, parseMultipartMulti } from './multipart.js';
import { extractDocx } from '../../z_workflow/scripts/extract-docx.mjs';
import { createZip } from './zip.js';
import { buildDownloadEntries, rewriteSitesUrls } from './download-package.js';
import { loadPagePalettes, resolvePalette } from './palettes.js';
import { loadPageTemplates, resolvePageTemplate } from './page-templates.js';
import { lookupLiveTemplate, registerTemplateFromInput } from './template-register.js';

const OUTPUT_ROOT = path.join(config.pipelineRoot, 'output');
const CODE_FILES = ['index.html', 'style.css', 'script.js'];

function isWriterUrl(url) {
  try {
    const u = new URL(url);
    return /(^|\.)writer\.zoho\.(com|in|eu|com\.au|jp)$/i.test(u.hostname);
  } catch {
    return false;
  }
}

function ownsRun(req, run) {
  return run && req.user && run.user_id === req.user.id;
}

function outputDirForRun(run) {
  if (!run?.slug) return null;
  const dir = path.normalize(path.join(OUTPUT_ROOT, run.slug));
  if (!dir.startsWith(OUTPUT_ROOT)) return null;
  return dir;
}

function resolveCodeFile(run, fileName) {
  if (!CODE_FILES.includes(fileName)) return null;
  const dir = outputDirForRun(run);
  if (!dir) return null;
  const target = path.normalize(path.join(dir, fileName));
  if (!target.startsWith(dir)) return null;
  return target;
}

const REVISE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif'
]);
const REVISE_IMAGE_MAX = 5;
const REVISE_IMAGE_MAX_BYTES = 8_000_000; // per image

function reviseRefsDir(runId) {
  return path.join(config.dataDir, 'revise-refs', runId);
}

function extForMime(mimetype, originalname) {
  const fromName = path.extname(originalname || '').toLowerCase();
  if (/\.(png|jpe?g|webp|gif)$/i.test(fromName)) return fromName.replace(/jpeg/i, 'jpg');
  if (mimetype === 'image/png') return '.png';
  if (mimetype === 'image/webp') return '.webp';
  if (mimetype === 'image/gif') return '.gif';
  return '.jpg';
}

function normalizeMime(mimetype, originalname) {
  const m = String(mimetype || '').toLowerCase();
  if (REVISE_IMAGE_MIMES.has(m)) return m === 'image/jpg' ? 'image/jpeg' : m;
  const ext = path.extname(originalname || '').toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return null;
}

/**
 * Persist revise reference images under web-tool/data/revise-refs/{runId}/.
 * @returns {{ image_refs: object[], error?: string }}
 */
function saveReviseImages(run, round, files) {
  const imageFiles = (files || []).filter((f) =>
    /^(images?|reference|file)$/i.test(f.fieldname || '') || normalizeMime(f.mimetype, f.originalname)
  );
  if (!imageFiles.length) return { image_refs: [] };
  if (imageFiles.length > REVISE_IMAGE_MAX) {
    return { image_refs: [], error: `At most ${REVISE_IMAGE_MAX} reference images are allowed.` };
  }

  const dir = reviseRefsDir(run.id);
  fs.mkdirSync(dir, { recursive: true });
  const image_refs = [];

  for (let i = 0; i < imageFiles.length; i++) {
    const f = imageFiles[i];
    const mime = normalizeMime(f.mimetype, f.originalname);
    if (!mime) {
      return { image_refs: [], error: `Unsupported image type: ${f.originalname || f.mimetype}` };
    }
    if (!f.buffer?.length) {
      return { image_refs: [], error: 'Empty image upload.' };
    }
    if (f.buffer.length > REVISE_IMAGE_MAX_BYTES) {
      return { image_refs: [], error: `Image "${f.originalname}" exceeds 8 MB limit.` };
    }
    const filename = `r${round}-${i + 1}${extForMime(mime, f.originalname)}`;
    const abs = path.join(dir, filename);
    fs.writeFileSync(abs, f.buffer);
    const rel_path = path
      .relative(config.pipelineRoot, abs)
      .split(path.sep)
      .join('/');
    image_refs.push({
      filename,
      originalname: f.originalname || filename,
      mimetype: mime,
      rel_path,
      url: `/api/runs/${run.id}/revise-refs/${encodeURIComponent(filename)}`
    });
  }
  return { image_refs };
}

export function registerApiRoutes(app) {
  const api = express.Router();
  api.use(requireAuth);

  // ── Page colour palettes (new-build picker) ──────────────────
  api.get('/palettes', (_req, res) => {
    res.json(loadPagePalettes());
  });

  // ── Webtemplate archetype catalogue (new-build picker) ───────
  api.get('/templates', (_req, res) => {
    res.json(loadPageTemplates());
  });

  // ── Template integration: lookup live URL (no write) ─────────
  api.get('/templates/lookup', (req, res) => {
    const url = String(req.query?.url || '').trim();
    if (!url) {
      return res.status(400).json({ error: 'invalid_url', message: 'Provide ?url= with a live marketing page URL.' });
    }
    try {
      res.json(lookupLiveTemplate(url));
    } catch (err) {
      const status = err.code === 'writer_url_not_allowed' ? 400 : 400;
      res.status(status).json({ error: err.code || 'lookup_failed', message: err.message });
    }
  });

  // ── Template integration: one-shot register clone architecture ─
  // Accepts live marketing URL OR Writer URL (extract → match live → register).
  api.post('/templates/register', async (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (!url) {
      return res.status(400).json({
        error: 'invalid_url',
        message: 'Paste a live Zoho Analytics page URL or a Writer document URL.'
      });
    }
    try {
      const result = await registerTemplateFromInput(url, {
        user: req.user,
        name: req.body?.name || undefined,
        id: req.body?.id || undefined,
        slug: req.body?.slug || undefined
      });
      return res.json(result);
    } catch (err) {
      console.error('[templates/register]', err?.code || err?.name, err?.message);
      if (err?.stack) console.error(err.stack.split('\n').slice(0, 6).join('\n'));
      const status =
        err.code === 'live_fetch_failed' ||
        err.code === 'no_sections' ||
        err.code === 'clone_probe_failed'
          ? 502
          : err.code === 'writer_api_auth' || err.code === 'auth_required'
            ? 401
            : 400;
      return res.status(status).json({
        error: err.code || 'register_failed',
        message: err.message || 'Registration failed',
        steps: err.steps || undefined,
        candidates: err.candidates || undefined,
        archetype: err.archetype || undefined
      });
    }
  });

  // ── New build ────────────────────────────────────────────────
  api.post('/runs', (req, res) => {
    const { writer_doc_url, trusted_brands, report_slider, template_id, palette_id } = req.body || {};
    if (!writer_doc_url || !isWriterUrl(writer_doc_url)) {
      return res.status(400).json({ error: 'invalid_writer_url', message: 'Provide a writer.zoho.* document URL.' });
    }
    const resolvedTpl = resolvePageTemplate(template_id || null);
    if (template_id && !resolvedTpl) {
      return res.status(400).json({
        error: 'invalid_template_id',
        message: `Unknown template_id "${template_id}". Use a catalogue id from GET /api/templates.`
      });
    }
    // Clone architecture: never accept a colour palette or inject checkboxes —
    // live page already has brands / counts / report-slider; injecting strips them.
    const cloneMode = resolvedTpl?.mode === 'clone_webtemplate';
    const resolvedPalette = cloneMode ? null : resolvePalette(palette_id || null);
    const run = Runs.create({
      user_id: req.user.id,
      writer_doc_url,
      trusted_brands: cloneMode ? false : trusted_brands === true,
      report_slider: cloneMode ? false : report_slider === true,
      template_id: resolvedTpl?.archetype || null,
      palette_id: resolvedPalette?.id || null
    });
    RunEvents.append(run.id, 'system', 'run_created', {
      writer_doc_url,
      trusted_brands: run.trusted_brands,
      report_slider: run.report_slider,
      template_id: run.template_id,
      palette_id: run.palette_id,
      structure_mode: resolvedTpl?.mode || 'compose'
    });
    // Kick off async; console streams via SSE.
    setImmediate(() => startRun(run.id));
    res.status(201).json({ run });
  });

  // ── List my runs (history preview) ───────────────────────────
  api.get('/runs', (req, res) => {
    res.json({ runs: Runs.listByUser(req.user.id) });
  });

  // ── Single run + full transcript ─────────────────────────────
  api.get('/runs/:id', (req, res) => {
    const run = Runs.get(req.params.id);
    if (!ownsRun(req, run)) return res.status(404).json({ error: 'not_found' });
    res.json({
      run,
      events: RunEvents.listByRun(run.id),
      revisions: Revisions.listByRun(run.id),
      approval: Approvals.getByRun(run.id)
    });
  });

  // ── DOCX file upload build ───────────────────────────────
  // POST /api/runs/docx  multipart/form-data  field: "docx"
  // Optional text fields: trusted_brands ("true"), report_slider ("true"), palette_id, doc_title
  api.post('/runs/docx', async (req, res) => {
    try {
      const upload = await parseMultipart(req, { maxBytes: 52_428_800 });

      if (!upload.originalname.toLowerCase().endsWith('.docx')) {
        return res.status(400).json({ error: 'invalid_file_type', message: 'Only .docx files are accepted.' });
      }

      const trusted_brands = upload.fields?.trusted_brands === 'true';
      const report_slider = upload.fields?.report_slider === 'true';
      const template_id = upload.fields?.template_id || null;
      const resolvedTpl = resolvePageTemplate(template_id);
      if (template_id && !resolvedTpl) {
        return res.status(400).json({
          error: 'invalid_template_id',
          message: `Unknown template_id "${template_id}". Use a catalogue id from GET /api/templates.`
        });
      }
      const cloneMode = resolvedTpl?.mode === 'clone_webtemplate';
      const resolvedPalette = cloneMode
        ? null
        : resolvePalette(upload.fields?.palette_id || null);
      const docTitle = upload.fields?.doc_title || path.basename(upload.originalname, '.docx');

      // Write the uploaded buffer to a temp file for extraction
      const tmpDir = path.join(config.dataDir, 'docx-uploads');
      fs.mkdirSync(tmpDir, { recursive: true });
      const tmpDocx = path.join(tmpDir, `upload-${Date.now()}.docx`);
      fs.writeFileSync(tmpDocx, upload.buffer);

      // Create the run record (writer_doc_url is set to a docx:// pseudo-URI)
      const run = Runs.create({
        user_id: req.user.id,
        writer_doc_url: `docx://${upload.originalname}`,
        trusted_brands: cloneMode ? false : trusted_brands,
        report_slider: cloneMode ? false : report_slider,
        template_id: resolvedTpl?.archetype || null,
        palette_id: resolvedPalette?.id || null
      });
      RunEvents.append(run.id, 'system', 'run_created', {
        writer_doc_url: `docx://${upload.originalname}`,
        source: 'docx_upload',
        trusted_brands,
        report_slider,
        template_id: run.template_id,
        palette_id: run.palette_id,
        structure_mode: resolvedTpl?.mode || 'compose'
      });

      // Extract DOCX in-process (fast, no browser) → briefs/<slug>.txt
      const briefsDir = path.join(config.pipelineRoot, 'z_workflow', 'briefs');
      fs.mkdirSync(briefsDir, { recursive: true });
      const provisional = `build-${Date.now().toString(36)}`;
      const briefPath = path.join(briefsDir, `${provisional}.txt`);

      let extractResult;
      try {
        extractResult = extractDocx(tmpDocx, briefPath, { title: docTitle });
      } catch (extractErr) {
        fs.unlinkSync(tmpDocx).catch?.(() => {});
        return res.status(422).json({ error: 'docx_extract_failed', message: extractErr.message });
      }

      // Clean up temp upload
      try { fs.unlinkSync(tmpDocx); } catch { /* ignore */ }

      Runs.update(run.id, { slug: provisional, page_title: docTitle });
      run.slug = provisional;
      run.page_title = docTitle;

      const sidecar = JSON.parse(
        fs.existsSync(extractResult.sidecarPath)
          ? fs.readFileSync(extractResult.sidecarPath, 'utf8')
          : '{}'
      );

      // Kick off async pipeline (skips browser extraction)
      setImmediate(() => startRunFromDocx(run.id, briefPath, sidecar));
      res.status(201).json({ run });

    } catch (e) {
      if (e.message?.includes('boundary') || e.message?.includes('multipart')) {
        return res.status(400).json({ error: 'bad_upload', message: 'Expected multipart/form-data with a "docx" file field.' });
      }
      console.error('DOCX upload error:', e);
      res.status(500).json({ error: 'upload_failed', message: e.message });
    }
  });

  // ── Live event stream (SSE) ──────────────────────────────────
  api.get('/runs/:id/stream', (req, res) => {
    const run = Runs.get(req.params.id);
    if (!ownsRun(req, run)) return res.status(404).end();
    subscribe(run.id, res);
    // Replay history so a late subscriber sees the whole run.
    for (const ev of RunEvents.listByRun(run.id)) {
      res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
    }
  });

  // ── Accept ───────────────────────────────────────────────────
  api.post('/runs/:id/accept', (req, res) => {
    const run = Runs.get(req.params.id);
    if (!ownsRun(req, run)) return res.status(404).json({ error: 'not_found' });
    if (run.status !== 'awaiting_review') {
      return res.status(409).json({ error: 'not_awaiting_review', status: run.status });
    }
    Approvals.create({ run_id: run.id, approved_by: req.user.id });
    Runs.update(run.id, { status: 'approved', approved: true });
    // Reflect approval in the shared state.json (phase_6.approved = true).
    try {
      const stateFile = path.join(config.pipelineRoot, 'z_workflow', 'state.json');
      if (fs.existsSync(stateFile)) {
        const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        if (state.page_slug === run.slug) {
          state.phase_6 = { ...(state.phase_6 || {}), approved: true };
          fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + '\n');
        }
      }
    } catch {
      /* best effort */
    }
    RunEvents.append(run.id, 'system', 'approved', { approved_by: req.user.email });
    // NOTE: promote is intentionally NOT triggered here (dev-team, later).
    res.json({ ok: true, run: Runs.get(run.id) });
  });

  // ── Generated code files (HTML / CSS / JS) ───────────────────
  api.get('/runs/:id/files', (req, res) => {
    const run = Runs.get(req.params.id);
    if (!ownsRun(req, run)) return res.status(404).json({ error: 'not_found' });
    const dir = outputDirForRun(run);
    if (!dir || !fs.existsSync(dir)) {
      return res.status(404).json({ error: 'no_output', message: 'Generated files are not ready yet.' });
    }
    const files = CODE_FILES.map((name) => {
      const full = path.join(dir, name);
      const exists = fs.existsSync(full);
      return {
        name,
        exists,
        bytes: exists ? fs.statSync(full).size : 0,
        mtime: exists ? fs.statSync(full).mtimeMs : null
      };
    });
    res.json({ slug: run.slug, files });
  });

  api.get('/runs/:id/files/:file', (req, res) => {
    const run = Runs.get(req.params.id);
    if (!ownsRun(req, run)) return res.status(404).json({ error: 'not_found' });
    const target = resolveCodeFile(run, req.params.file);
    if (!target) return res.status(400).json({ error: 'invalid_file' });
    if (!fs.existsSync(target)) return res.status(404).json({ error: 'file_missing' });
    const content = fs.readFileSync(target, 'utf8');
    res.json({
      name: req.params.file,
      content,
      bytes: Buffer.byteLength(content, 'utf8'),
      mtime: fs.statSync(target).mtimeMs
    });
  });

  api.put('/runs/:id/files/:file', (req, res) => {
    const run = Runs.get(req.params.id);
    if (!ownsRun(req, run)) return res.status(404).json({ error: 'not_found' });
    const dir = outputDirForRun(run);
    if (!dir || !fs.existsSync(dir)) {
      return res.status(404).json({ error: 'no_output', message: 'Generated files are not ready yet.' });
    }
    const target = resolveCodeFile(run, req.params.file);
    if (!target) return res.status(400).json({ error: 'invalid_file' });
    if (typeof req.body?.content !== 'string') {
      return res.status(400).json({ error: 'content_required' });
    }
    if (Buffer.byteLength(req.body.content, 'utf8') > 5_000_000) {
      return res.status(413).json({ error: 'too_large', message: 'File exceeds 5 MB limit.' });
    }
    fs.writeFileSync(target, req.body.content, 'utf8');
    const bytes = Buffer.byteLength(req.body.content, 'utf8');
    RunEvents.append(run.id, 'system', 'file_edited', {
      file: req.params.file,
      bytes,
      edited_by: req.user.email
    });
    res.json({
      ok: true,
      name: req.params.file,
      bytes,
      mtime: fs.statSync(target).mtimeMs
    });
  });

  // ── Download generated page as ZIP ───────────────────────────
  // Includes source/zohocustom.css + product.css and rewrites HTML
  // links so Live Server matches the authenticated /preview (which
  // mounts ../../source/ → /source on the tool host).
  api.get('/runs/:id/download.zip', (req, res) => {
    const run = Runs.get(req.params.id);
    if (!ownsRun(req, run)) return res.status(404).json({ error: 'not_found' });
    const dir = outputDirForRun(run);
    if (!dir || !fs.existsSync(dir)) {
      return res.status(404).json({ error: 'no_output', message: 'Generated files are not ready yet.' });
    }
    const entries = buildDownloadEntries(dir);
    if (!entries.some((e) => e.name === 'index.html')) {
      return res.status(404).json({ error: 'no_files', message: 'No HTML/CSS/JS files found.' });
    }
    const zip = createZip(entries);
    const safeSlug = String(run.slug || 'page').replace(/[^\w.-]+/g, '-');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.zip"`);
    res.setHeader('Content-Length', zip.length);
    res.send(zip);
  });

  // ── Revise reference images (auth'd preview) ─────────────────
  api.get('/runs/:id/revise-refs/:filename', (req, res) => {
    const run = Runs.get(req.params.id);
    if (!ownsRun(req, run)) return res.status(404).json({ error: 'not_found' });
    const safe = path.basename(String(req.params.filename || ''));
    if (!safe || safe !== req.params.filename) {
      return res.status(400).json({ error: 'invalid_filename' });
    }
    const dir = reviseRefsDir(run.id);
    const target = path.resolve(dir, safe);
    const rel = path.relative(path.resolve(dir), target);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return res.status(400).json({ error: 'invalid_path' });
    }
    if (!fs.existsSync(target)) return res.status(404).json({ error: 'not_found' });
    const ext = path.extname(safe).toLowerCase();
    const type =
      ext === '.png' ? 'image/png'
        : ext === '.webp' ? 'image/webp'
          : ext === '.gif' ? 'image/gif'
            : 'image/jpeg';
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.type(type).sendFile(target);
  });

  // ── Revise (general or section) — optional image references ──
  // Accepts application/json OR multipart/form-data (fields + images[]).
  api.post('/runs/:id/revise', async (req, res) => {
    const run = Runs.get(req.params.id);
    if (!ownsRun(req, run)) return res.status(404).json({ error: 'not_found' });
    if (!['awaiting_review', 'approved'].includes(run.status)) {
      return res.status(409).json({ error: 'not_reviseable', status: run.status });
    }

    try {
      const isMultipart = /multipart\/form-data/i.test(req.headers['content-type'] || '');
      let scope;
      let section_name = null;
      let instruction = '';
      let files = [];

      if (isMultipart) {
        const parsed = await parseMultipartMulti(req, { maxBytes: 45_000_000 });
        scope = parsed.fields.scope;
        section_name = parsed.fields.section_name || null;
        instruction = parsed.fields.instruction || '';
        files = parsed.files || [];
      } else {
        scope = req.body?.scope;
        section_name = req.body?.section_name || null;
        instruction = req.body?.instruction || '';
        // Optional JSON base64 images: [{ name, mime, data }]
        const rawImages = Array.isArray(req.body?.images) ? req.body.images : [];
        for (const img of rawImages) {
          if (!img?.data) continue;
          const b64 = String(img.data).replace(/^data:image\/\w+;base64,/, '');
          files.push({
            fieldname: 'images',
            originalname: img.name || 'reference.png',
            mimetype: img.mime || 'image/png',
            buffer: Buffer.from(b64, 'base64')
          });
        }
      }

      if (!['general', 'section'].includes(scope)) {
        return res.status(400).json({ error: 'invalid_scope' });
      }
      if (scope === 'section' && !section_name) {
        return res.status(400).json({ error: 'section_name_required' });
      }

      const trimmed = String(instruction || '').trim();
      if (!trimmed && !files.length) {
        return res.status(400).json({
          error: 'instruction_required',
          message: 'Add a revise instruction and/or attach a reference image.'
        });
      }

      const round = (run.revise_rounds || 0) + 1;
      const saved = saveReviseImages(run, round, files);
      if (saved.error) {
        return res.status(400).json({ error: 'invalid_image', message: saved.error });
      }

      const finalInstruction = trimmed ||
        'Match the attached visual reference image(s). Apply the layout, spacing, and visual treatment shown.';

      const revision = Revisions.create({
        run_id: run.id,
        round,
        scope,
        section_name: scope === 'section' ? section_name : null,
        instruction: finalInstruction,
        image_refs: saved.image_refs
      });
      RunEvents.append(run.id, 'system', 'revise_requested', revision);
      setImmediate(() => reviseRun(run.id, revision));
      res.status(202).json({ ok: true, revision });
    } catch (e) {
      if (e.message?.includes('boundary') || e.message?.includes('multipart')) {
        return res.status(400).json({
          error: 'bad_upload',
          message: 'Expected multipart/form-data or JSON for revise.'
        });
      }
      if (e.message?.includes('exceeds')) {
        return res.status(413).json({ error: 'too_large', message: e.message });
      }
      console.error('Revise error:', e);
      res.status(500).json({ error: 'revise_failed', message: e.message });
    }
  });

  app.use('/api', api);

  // ── Authenticated static preview of generated pages ──────────
  // HTML is rewritten so ../../source/... → /source/... (tool mount).
  // That mirrors how the ZIP package rewrites links for Live Server.
  app.get('/preview/:slug/*', requireAuth, (req, res) => {
    const slug = req.params.slug;
    const owns = Runs.listByUser(req.user.id).some((r) => r.slug === slug);
    if (!owns) return res.status(403).send('Forbidden');

    const rel = req.params[0] || 'index.html';
    const target = path.normalize(path.join(OUTPUT_ROOT, slug, rel));
    if (!target.startsWith(path.join(OUTPUT_ROOT, slug))) {
      return res.status(400).send('Bad path');
    }
    if (!fs.existsSync(target)) return res.status(404).send('Not found');

    if (/\.html?$/i.test(target)) {
      let html = fs.readFileSync(target, 'utf8');
      html = html
        .replace(/(href\s*=\s*["'])\.\.\/\.\.\/source\//gi, '$1/source/')
        .replace(/(href\s*=\s*["'])\.\.\/source\//gi, '$1/source/');
      res.type('html').send(html);
      return;
    }
    res.sendFile(target);
  });

  // Serve the shared team CSS referenced by generated pages (/source/...).
  // Rewrite root-relative /sites/... URLs so fonts/sprites resolve like production.
  app.get('/source/:file', requireAuth, (req, res) => {
    const file = path.basename(req.params.file);
    if (!['zohocustom.css', 'product.css'].includes(file)) {
      return res.status(404).send('Not found');
    }
    const full = path.join(config.pipelineRoot, 'source', file);
    if (!fs.existsSync(full)) return res.status(404).send('Not found');
    let css = fs.readFileSync(full, 'utf8');
    css = rewriteSitesUrls(css);
    res.type('css').send(css);
  });
}
