// Zoho Web Page Builder — SPA client
const appEl = document.getElementById('app');

const CODE_FILES = ['index.html', 'style.css', 'script.js'];

const state = {
  auth: null,
  writerSession: null,
  loginPrompt: null,
  runs: [],
  view: 'new', // 'new' | 'run' | 'templates'
  activeRunId: null,
  run: null,
  events: [],
  revisions: [],
  approval: null,
  es: null,
  reviseOpen: false,
  reviseScope: 'general',
  building: false,
  selectedTemplate: null,  // null = auto-detect, or a template id string
  selectedPalette: null,   // null = reference colours, or P-01…P-10
  pagePalettes: [],        // loaded from GET /api/palettes
  livePreview: {           // unused — live pages load inside each card iframe
    url: null,
    name: null,
    open: false
  },
  templateIntegration: {
    url: '',
    registering: false,
    lookingUp: false,
    lookup: null,
    result: null,
    error: null
  },
  codeEditor: {
    open: false,
    runId: null,
    activeFile: 'index.html',
    contents: {},
    originals: {},
    loading: false,
    saving: false,
    status: '',
    error: ''
  }
};

// ── Template catalogue (webtemplate archetypes from GET /api/templates) ─
let TEMPLATES = [
  { id: null, name: 'Auto-detect', desc: 'Match Writer brief → best architecture', url: null, isAuto: true, thumb: null }
];

const THUMB_SVGS = {
  spreadsheet: `<svg viewBox="0 0 220 100" xmlns="http://www.w3.org/2000/svg">
    <rect width="220" height="100" fill="#fff8f0"/>
    <rect x="0" y="0" width="220" height="34" fill="#1e3a5f"/>
    <rect x="16" y="10" width="90" height="7" rx="3" fill="#93c5fd"/>
    <rect x="16" y="21" width="36" height="8" rx="4" fill="#e42527"/>
    <rect x="140" y="6" width="64" height="22" rx="4" fill="#334155"/>
    <rect x="12" y="42" width="60" height="20" rx="4" fill="#fef3c7" stroke="#f59e0b" stroke-width=".8"/>
    <rect x="80" y="42" width="60" height="20" rx="4" fill="#fef3c7" stroke="#f59e0b" stroke-width=".8"/>
    <rect x="148" y="42" width="60" height="20" rx="4" fill="#fef3c7" stroke="#f59e0b" stroke-width=".8"/>
    <rect x="12" y="70" width="196" height="22" rx="4" fill="#fff" stroke="#e2e8f0"/>
    <rect x="20" y="78" width="80" height="5" rx="2" fill="#94a3b8"/>
  </svg>`,
  'db-connector': `<svg viewBox="0 0 220 100" xmlns="http://www.w3.org/2000/svg">
    <rect width="220" height="100" fill="#f8fafc"/>
    <rect x="0" y="0" width="220" height="28" fill="#0f172a"/>
    <rect x="16" y="8" width="100" height="6" rx="2" fill="#38bdf8"/>
    <rect x="16" y="17" width="40" height="7" rx="3" fill="#e42527"/>
    <rect x="12" y="36" width="196" height="10" rx="2" fill="#e2e8f0"/>
    <rect x="12" y="52" width="90" height="18" rx="3" fill="#fff" stroke="#cbd5e1"/>
    <rect x="118" y="52" width="90" height="18" rx="3" fill="#fff" stroke="#cbd5e1"/>
    <rect x="12" y="76" width="90" height="18" rx="3" fill="#fff" stroke="#cbd5e1"/>
    <rect x="118" y="76" width="90" height="18" rx="3" fill="#fff" stroke="#cbd5e1"/>
  </svg>`,
  'app-connector': `<svg viewBox="0 0 220 100" xmlns="http://www.w3.org/2000/svg">
    <rect width="220" height="100" fill="#faf5ff"/>
    <rect x="0" y="0" width="220" height="30" fill="#4c1d95"/>
    <rect x="16" y="8" width="110" height="6" rx="2" fill="#e9d5ff"/>
    <rect x="16" y="18" width="44" height="7" rx="3" fill="#e42527"/>
    <rect x="12" y="40" width="50" height="48" rx="4" fill="#fff" stroke="#ddd6fe"/>
    <rect x="18" y="48" width="38" height="4" rx="1" fill="#a78bfa"/>
    <rect x="18" y="56" width="38" height="4" rx="1" fill="#c4b5fd"/>
    <rect x="18" y="64" width="38" height="4" rx="1" fill="#c4b5fd"/>
    <rect x="70" y="40" width="138" height="48" rx="4" fill="#1e1b4b"/>
    <rect x="80" y="50" width="50" height="4" rx="1" fill="#c4b5fd" opacity=".7"/>
    <rect x="80" y="60" width="70" height="4" rx="1" fill="#a78bfa" opacity=".5"/>
  </svg>`,
  'white-label': `<svg viewBox="0 0 220 100" xmlns="http://www.w3.org/2000/svg">
    <rect width="220" height="100" fill="#fff"/>
    <rect x="0" y="0" width="220" height="26" fill="#0c4a6e"/>
    <rect x="16" y="7" width="100" height="6" rx="2" fill="#7dd3fc"/>
    <rect x="16" y="16" width="48" height="6" rx="3" fill="#e42527"/>
    <rect x="12" y="34" width="70" height="56" rx="4" fill="#f0f9ff" stroke="#bae6fd"/>
    <rect x="90" y="34" width="118" height="16" rx="3" fill="#e0f2fe"/>
    <rect x="90" y="54" width="118" height="16" rx="3" fill="#e0f2fe"/>
    <rect x="90" y="74" width="118" height="16" rx="3" fill="#e0f2fe"/>
  </svg>`,
  'mobile-apps': `<svg viewBox="0 0 220 100" xmlns="http://www.w3.org/2000/svg">
    <rect width="220" height="100" fill="#fff7ed"/>
    <rect x="0" y="0" width="220" height="32" fill="#9a3412"/>
    <rect x="16" y="8" width="120" height="7" rx="2" fill="#fed7aa"/>
    <rect x="16" y="19" width="40" height="7" rx="3" fill="#e42527"/>
    <rect x="40" y="42" width="40" height="50" rx="6" fill="#1e293b" stroke="#64748b"/>
    <rect x="46" y="48" width="28" height="30" rx="2" fill="#38bdf8" opacity=".5"/>
    <rect x="140" y="42" width="40" height="50" rx="6" fill="#1e293b" stroke="#64748b"/>
    <rect x="146" y="48" width="28" height="30" rx="2" fill="#22c55e" opacity=".5"/>
  </svg>`,
  dashboard: `<svg viewBox="0 0 220 100" xmlns="http://www.w3.org/2000/svg">
    <rect width="220" height="100" fill="#eff6ff"/>
    <rect x="0" y="0" width="220" height="30" fill="#1e3a5f"/>
    <rect x="16" y="8" width="110" height="6" rx="2" fill="#93c5fd"/>
    <rect x="16" y="18" width="44" height="7" rx="3" fill="#e42527"/>
    <rect x="12" y="40" width="92" height="50" rx="4" fill="#fff" stroke="#bfdbfe"/>
    <rect x="20" y="48" width="40" height="5" rx="1" fill="#3b82f6" opacity=".7"/>
    <rect x="20" y="58" width="76" height="24" rx="2" fill="#dbeafe"/>
    <rect x="116" y="40" width="92" height="22" rx="3" fill="#fff" stroke="#bfdbfe"/>
    <rect x="116" y="68" width="92" height="22" rx="3" fill="#fff" stroke="#bfdbfe"/>
  </svg>`,
  generic: `<svg viewBox="0 0 220 100" xmlns="http://www.w3.org/2000/svg">
    <rect width="220" height="100" fill="#f1f5f9"/>
    <rect x="0" y="0" width="220" height="28" fill="#334155"/>
    <rect x="16" y="8" width="88" height="6" rx="2" fill="#94a3b8"/>
    <rect x="16" y="17" width="36" height="6" rx="3" fill="#e42527"/>
    <rect x="12" y="40" width="196" height="14" rx="3" fill="#fff" stroke="#cbd5e1"/>
    <rect x="12" y="60" width="92" height="28" rx="3" fill="#fff" stroke="#cbd5e1"/>
    <rect x="116" y="60" width="92" height="28" rx="3" fill="#fff" stroke="#cbd5e1"/>
  </svg>`
};

function thumbFor(t) {
  if (t.isAuto) return null;
  return THUMB_SVGS[t.thumb_key] || THUMB_SVGS.generic || THUMB_SVGS.spreadsheet;
}

// ── API helpers ────────────────────────────────
async function api(pathname, opts = {}) {
  const res = await fetch(pathname, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: String(text || '').replace(/\s+/g, ' ').slice(0, 280) };
  }
  if (res.status === 401) {
    // Session expired / not signed in — only force login for auth gate, not register messages
    if (data.error === 'auth_required' && !data.message) {
      state.auth = { authenticated: false };
      renderLogin();
      throw Object.assign(new Error('auth'), { data, status: 401 });
    }
  }
  if (!res.ok) {
    const msg =
      data.message ||
      (data.error && data.error !== 'error' ? String(data.error) : null) ||
      (data.raw ? `HTTP ${res.status}: ${data.raw}` : null) ||
      `HTTP ${res.status}`;
    throw Object.assign(new Error(msg), { data, status: res.status });
  }
  return data;
}

function formatApiError(err, fallback = 'Something went wrong') {
  const msg = err?.data?.message || err?.message || '';
  if (msg && msg !== 'error' && msg !== 'auth') return msg;
  if (err?.data?.error && err.data.error !== 'error') return String(err.data.error);
  if (err?.data?.raw) return `Server error: ${err.data.raw}`;
  if (err?.status) return `${fallback} (HTTP ${err.status})`;
  return fallback;
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function fmtTime(iso) { try { return new Date(iso).toLocaleString(); } catch { return iso; } }
function fmtBytes(n) { return n > 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B'; }

const PHASE_META = {
  0: 'Phase 0 — Acquire brief · Catalog · Match',
  1: 'Phase 1 — Design tokens',
  2: 'Phase 2 — Page blueprint',
  6: 'Phase 6 — Production build',
  validation: 'Validation — validate:output'
};
const HARD_STOP_TITLES = {
  login_wall: 'Zoho login wall',
  extraction_failed: 'Writer extraction failed',
  confidential_content: 'Confidential content detected',
  validate_brief_failed: 'Brief validation failed',
  validate_output_failed: 'Output validation failed',
  manual_compose_required: 'Manual composition required',
  compose_failed: 'Composition failed'
};

// ── Bootstrap ──────────────────────────────────
async function boot() {
  try {
    state.auth = await (await fetch('/auth/status')).json();
    state.writerSession = state.auth.writer_session || null;
  } catch {
    state.auth = { authenticated: false };
  }
  if (!state.auth.authenticated) return renderLogin();
  await refreshWriterSession();
  await loadRuns();
  await loadPalettes();
  await loadTemplates();
  renderShell();
  document.addEventListener('writer-session-ready', () => refreshWriterSessionBanner());
}

async function loadPalettes() {
  try {
    const data = await api('/api/palettes');
    state.pagePalettes = data.palettes || [];
  } catch {
    state.pagePalettes = [];
  }
}

async function loadTemplates() {
  try {
    const data = await api('/api/templates');
    const list = data.templates || [];
    TEMPLATES = list
      .filter((t) => t.isAuto || t.id !== 'firebird-landing')
      .map((t) => ({
      ...t,
      thumb: thumbFor(t)
    }));
  } catch {
    // Keep Auto-detect fallback already in TEMPLATES
  }
}

async function refreshWriterSession() {
  try {
    state.writerSession = await (await fetch('/auth/writer-session/status')).json();
  } catch { /* ignore */ }
}

function renderWriterSessionBanner() {
  const ws = state.writerSession || {};

  if (ws.warmup?.status === 'failed') {
    return `
      <div class="writer-session-banner failed" id="writer-session-banner">
        <span class="ws-dot warn" aria-hidden="true"></span>
        <span>${esc(ws.warmup.error || 'Writer session setup failed.')}</span>
      </div>`;
  }

  if (ws.api_ready) {
    return `
      <div class="writer-session-banner ready" id="writer-session-banner">
        <span class="ws-dot ready" aria-hidden="true"></span>
        <span>Writer API connected — paste a Writer URL and build (fast extraction, no Chrome).</span>
      </div>`;
  }

  const hint = ws.zoho_configured
    ? 'Single-login mode is enabled. Sign out and sign in with Zoho to link Writer API access.'
    : 'Zoho OAuth is not configured on this server. Configure ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET.';

  return `
    <div class="writer-session-banner warn" id="writer-session-banner">
      <span class="ws-dot warn" aria-hidden="true"></span>
      <span>${hint}</span>
    </div>`;
}

async function refreshWriterSessionBanner() {
  await refreshWriterSession();
  if (state.view === 'new') {
    const el = document.getElementById('main-inner');
    if (el) renderNewBuild(el);
  }
}
window.refreshWriterSessionBanner = refreshWriterSessionBanner;

function renderLoginPromptBanner() {
  let el = document.getElementById('login-prompt-banner');
  if (!state.loginPrompt) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'login-prompt-banner';
    el.className = 'login-prompt-banner';
    document.body.prepend(el);
  }
  el.innerHTML = `
    <span class="ws-dot warn" aria-hidden="true"></span>
    <span>${esc(state.loginPrompt)}</span>
  `;
}

async function loadRuns() {
  const { runs } = await api('/api/runs');
  state.runs = runs;
}

// ── Login ──────────────────────────────────────
function renderLogin() {
  const dev = state.auth?.dev_login;
  appEl.innerHTML = `
    <div class="login">
      <div class="login-card">
        <span class="zoho-mark" aria-hidden="true"></span>
        <h1>Web Page Builder</h1>
        <p>Internal tool — sign in with Zoho to build pages from Writer documents.</p>
        <p class="login-sub">Your Zoho login also connects Writer access — no separate sign-in when pasting a URL.</p>
        <a class="btn-zoho" href="/auth/zoho/login">Sign in with Zoho</a>
        ${dev ? `
          <div class="dev-login">
            <input id="dev-email" type="email" placeholder="you@local (dev login)" />
            <button class="build-btn" id="dev-btn">Dev</button>
          </div>
          <p class="dev-note">Zoho OAuth not configured — local dev login enabled.</p>
        ` : ''}
      </div>
    </div>`;
  if (dev) {
    document.getElementById('dev-btn').onclick = async () => {
      const email = document.getElementById('dev-email').value || 'dev@local';
      await api('/auth/dev-login', { method: 'POST', body: { email } });
      boot();
    };
  }
}

// ── Shell ──────────────────────────────────────
function renderShell() {
  appEl.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="topbar-brand">
          <span class="zoho-mark" aria-hidden="true"></span>
          <span class="product-name">Web Page Builder</span>
          <span class="product-badge">Internal</span>
        </div>
        <div class="topbar-actions">
          ${state.writerSession?.api_ready ? '<span class="writer-pill ready" title="Writer API connected">Writer ✓</span>' : ''}
          <span class="topbar-user">${esc(state.auth.user?.display_name || state.auth.user?.email || '')}</span>
          <button class="topbar-signout" id="logout">Sign out</button>
        </div>
      </div>
    </header>
    <div class="shell">
      <aside class="sidebar">
        <div class="sidebar-head">
          <div class="logo">Build history</div>
        </div>
        <button class="new-btn" id="new-build">+ New build</button>
        <button class="tpl-int-btn${state.view === 'templates' ? ' active' : ''}" id="tpl-integration">⧉ Template integration</button>
        <div class="thread-list" id="thread-list"></div>
      </aside>
      <main class="main"><div class="main-inner" id="main-inner"></div></main>
    </div>
    <div id="code-editor-root"></div>`;
  document.getElementById('new-build').onclick = () => {
    closeCodeEditor();
    closeStream();
    state.view = 'new';
    state.activeRunId = null;
    renderMain();
    renderThreads();
  };
  document.getElementById('tpl-integration').onclick = () => {
    closeCodeEditor();
    closeStream();
    state.view = 'templates';
    state.activeRunId = null;
    state.templateIntegration.error = null;
    renderMain();
    renderThreads();
  };
  document.getElementById('logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }); location.reload(); };
  renderLoginPromptBanner();
  renderThreads();
  renderMain();
}

function renderThreads() {
  const el = document.getElementById('thread-list');
  if (!el) return;
  if (!state.runs.length) { el.innerHTML = `<h4>History</h4><div style="padding:8px;color:var(--muted);font-size:12px">No builds yet.</div>`; return; }
  el.innerHTML = `<h4>History</h4>` + state.runs.map((r) => `
    <div class="thread ${r.id === state.activeRunId ? 'active' : ''}" data-id="${r.id}">
      <div class="t-title">${esc(r.page_title || r.slug || 'Untitled build')}</div>
      <div class="t-meta"><span class="chip ${r.status}">${r.status.replace(/_/g, ' ')}</span><span>${fmtTime(r.created_at).split(',')[0]}</span></div>
    </div>`).join('');
  el.querySelectorAll('.thread').forEach((t) => { t.onclick = () => openRun(t.dataset.id); });
}

function renderMain() {
  const el = document.getElementById('main-inner');
  if (state.view === 'new') return renderNewBuild(el);
  if (state.view === 'templates') return renderTemplateIntegration(el);
  return renderRun(el);
}

// ── Template integration (live URL or Writer → clone catalogue) ─
function renderTemplateIntegration(el) {
  const ti = state.templateIntegration;
  const catalogue = TEMPLATES.filter((t) => !t.isAuto && t.id !== 'firebird-landing');
  const stepRows = (ti.result?.steps || []).map((s) => `
    <li class="ti-step ti-step-${esc(s.status)}">
      <span class="ti-step-id">${esc(s.id)}</span>
      <span class="ti-step-status">${esc(s.status)}</span>
      <span class="ti-step-detail">${esc(s.detail || '')}</span>
    </li>`).join('');

  const resultBox = ti.result && ti.result.source !== 'error' ? `
    <div class="ti-result ${ti.result.created ? 'created' : 'existing'}">
      <h3>${ti.result.created ? 'Template registered' : 'Already registered'}</h3>
      <p><strong>${esc(ti.result.template?.name || '')}</strong>
        <code>${esc(ti.result.template?.id || '')}</code></p>
      <p class="ti-muted">
        ${ti.result.input_kind === 'writer' ? 'From Writer Auto-detect · ' : ''}
        Source: ${esc(ti.result.source || '')}
        ${ti.result.composite_summary?.section_count != null
          ? ` · ${ti.result.composite_summary.section_count} sections`
          : ''}
        ${ti.result.writer_match?.id
          ? ` · archetype “${esc(ti.result.writer_match.id)}”`
          : ti.result.writer_match?.name
            ? ` · matched “${esc(ti.result.writer_match.name)}”`
            : ''}
        ${ti.result.writer_match?.kind === 'auto_detect_family'
          ? ` · family clone “${esc(ti.result.writer_match.name || '')}”`
          : ''}
      </p>
      ${ti.result.template?.webtemplate?.url
        ? `<p><a href="${esc(ti.result.template.webtemplate.url)}" target="_blank" rel="noopener">${esc(ti.result.template.webtemplate.url)}</a></p>`
        : ''}
      ${ti.result.clone_probe?.output_path
        ? `<p class="ti-probe">End-to-end clone probe:
            <code>${esc(ti.result.clone_probe.output_path)}</code>
            ${ti.result.clone_probe.ok ? ' · OK' : ''}</p>`
        : ''}
      ${stepRows ? `<ul class="ti-steps">${stepRows}</ul>` : ''}
      <div class="ti-result-actions">
        <button type="button" class="build-btn" id="ti-use-in-build">Use in New build</button>
      </div>
    </div>` : (ti.result?.source === 'error' && stepRows
    ? `<ul class="ti-steps ti-steps-error">${stepRows}</ul>`
    : '');

  el.innerHTML = `
    <div class="ti-page">
      <div class="page-head">
        <h1>Template integration</h1>
        <p class="page-sub">One click registers a clone architecture for New build.
          Paste a <strong>live</strong> Zoho Analytics page URL, or a <strong>Writer</strong> doc URL —
          Writer matching uses the same <strong>Auto-detect</strong> as New build.
          If Auto-detect picks a compose-only archetype (e.g. finance dashboard examples), Template Integration
          maps it to the <strong>family live clone card</strong> (Dashboard Examples → sales.html).
          Registration then runs an <strong>end-to-end live clone probe</strong> and only saves when it succeeds.</p>
      </div>

      <div class="step-section ti-form-section">
        <h3 class="step-title">Template link</h3>
        <p class="ti-hint">Live example: <code>https://www.zoho.com/analytics/what-is-business-intelligence.html</code>
          · or paste a Writer document URL (same Auto-detect → live gold → end-to-end clone → register).</p>
        <div class="ti-url-row">
          <input type="url" id="ti-live-url" class="ti-url-input"
            placeholder="Live .html URL or Writer document URL"
            value="${esc(ti.url)}" ${ti.registering ? 'disabled' : ''} autocomplete="off" />
          <button type="button" class="build-btn" id="ti-register" ${ti.registering ? 'disabled' : ''}>
            ${ti.registering ? 'Cloning &amp; registering…' : 'Register as clone template'}
          </button>
        </div>
        ${ti.error ? `<div class="ti-error" role="alert">${esc(ti.error)}</div>` : ''}
        ${resultBox}
      </div>

      <div class="step-section">
        <h3 class="step-title">Clone catalogue (${catalogue.length})</h3>
        <p class="ti-hint">These cards appear under Select architecture on New build. Picking one runs a full end-to-end live clone (HTML · CSS · JS · images), then fills Writer copy.</p>
        <div class="ti-catalogue-list">
          ${catalogue.map((t) => `
            <div class="ti-cat-row${t.auto_registered || t.thumb_key === 'generic' ? ' ti-cat-new' : ''}">
              <div class="ti-cat-thumb">${t.thumb || thumbFor(t) || ''}</div>
              <div class="ti-cat-body">
                <div class="ti-cat-name">${esc(t.name)}
                  ${t.auto_registered ? '<span class="chip">user-added</span>' : ''}
                </div>
                <div class="ti-cat-meta"><code>${esc(t.id || t.archetype || '')}</code>
                  · ${esc(String(t.section_count || 0))} sections</div>
                ${t.url ? `<a class="ti-cat-url" href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.url)}</a>` : ''}
              </div>
            </div>`).join('') || '<p class="ti-muted">No clone templates yet.</p>'}
        </div>
      </div>
    </div>`;

  const urlInput = document.getElementById('ti-live-url');
  urlInput?.addEventListener('input', () => {
    state.templateIntegration.url = urlInput.value;
    state.templateIntegration.error = null;
  });
  urlInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runTemplateRegister();
    }
  });

  document.getElementById('ti-register')?.addEventListener('click', () => runTemplateRegister());
  document.getElementById('ti-use-in-build')?.addEventListener('click', () => {
    const id = ti.result?.template?.id || ti.result?.card?.id;
    if (id) state.selectedTemplate = id;
    state.view = 'new';
    renderMain();
  });
}

async function runTemplateRegister() {
  const url = String(state.templateIntegration.url || document.getElementById('ti-live-url')?.value || '').trim();
  state.templateIntegration.url = url;
  state.templateIntegration.error = null;
  state.templateIntegration.result = null;
  state.templateIntegration.lookup = null;
  if (!url) {
    state.templateIntegration.error = 'Paste a live page URL or a Writer document URL.';
    return renderMain();
  }
  state.templateIntegration.registering = true;
  renderMain();
  try {
    const data = await api('/api/templates/register', { method: 'POST', body: { url } });
    state.templateIntegration.result = data;
    if (data.template?.webtemplate?.url) state.templateIntegration.url = data.template.webtemplate.url;
    await loadTemplates();
  } catch (err) {
    state.templateIntegration.result = err.data?.steps
      ? { created: false, steps: err.data.steps, template: null, source: 'error' }
      : null;
    state.templateIntegration.error = formatApiError(err, 'Registration failed');
  } finally {
    state.templateIntegration.registering = false;
    renderMain();
  }
}

// ── New build ──────────────────────────────────
function wireCatalogueLiveFrames(root) {
  const frames = root?.querySelectorAll?.('.tpl-live-iframe[data-src]') || [];
  if (!frames.length) return;

  const loadFrame = (iframe) => {
    if (!iframe || iframe.dataset.loaded === '1') return;
    const src = iframe.dataset.src;
    if (!src) return;
    iframe.src = src;
    iframe.dataset.loaded = '1';
  };

  if (!('IntersectionObserver' in window)) {
    frames.forEach(loadFrame);
    return;
  }

  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      loadFrame(entry.target);
      io.unobserve(entry.target);
    });
  }, { root: root.querySelector('#catalogue-grid') || null, rootMargin: '120px 0px', threshold: 0.05 });

  frames.forEach((iframe) => io.observe(iframe));
}

function renderCatalogue() {
  const auto = TEMPLATES.find((t) => t.isAuto) || TEMPLATES[0];
  const clones = TEMPLATES.filter((t) => !t.isAuto && t.id !== 'firebird-landing');

  return `
    <section class="architecture-section" aria-labelledby="architecture-heading">
      <div class="architecture-header">
        <div>
          <h3 class="step-title" id="architecture-heading">2. Select architecture</h3>
          <p class="architecture-sub">Live Zoho pages load inside each card — scroll the site in the box. Click <strong>Use this</strong> to lock the architecture.</p>
        </div>
        <div id="tpl-badge-container">
          <div id="tpl-badge-url"></div>
          <div id="tpl-badge-docx"></div>
        </div>
      </div>

      <div class="architecture-body">
        <div class="catalogue-pane">
          ${auto ? `
          <div class="tpl-card auto-card${state.selectedTemplate === null ? ' selected' : ''}" data-tpl-id="__auto__" role="button" tabindex="0" aria-pressed="${state.selectedTemplate === null ? 'true' : 'false'}">
            <div class="tpl-check" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <div class="tpl-thumb-auto">✨</div>
            <div class="tpl-info">
              <div class="tpl-name-row">
                <div class="tpl-name">${esc(auto.name)}</div>
              </div>
              <div class="tpl-desc">${esc(auto.desc)}</div>
            </div>
          </div>` : ''}

          <div class="catalogue-scroll" id="catalogue-grid" role="listbox" aria-label="Clone architectures">
            <div class="catalogue-grid">
              ${clones.map((t) => `
                <article class="tpl-card tpl-card-live${state.selectedTemplate === t.id ? ' selected' : ''}" data-tpl-id="${esc(t.id)}" role="option" aria-selected="${state.selectedTemplate === t.id ? 'true' : 'false'}">
                  <div class="tpl-check" aria-hidden="true">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                  </div>
                  <div class="tpl-live-box">
                    ${t.url
                      ? `<iframe class="tpl-live-iframe" title="Live ${esc(t.name)}" data-src="${esc(t.url)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"></iframe>
                         <div class="tpl-live-loading" aria-hidden="true">Loading live page…</div>`
                      : `<div class="tpl-thumb">${t.thumb || thumbFor(t) || ''}</div>`}
                  </div>
                  <div class="tpl-info">
                    <div class="tpl-name-row">
                      <div class="tpl-name">${esc(t.name)}</div>
                      ${t.webtemplate_label ? `<span class="tpl-wt-label">${esc(t.webtemplate_label)}</span>` : ''}
                    </div>
                    <div class="tpl-desc">${esc(t.desc)}</div>
                    <button type="button" class="tpl-use-btn" data-tpl-select="${esc(t.id)}">
                      ${state.selectedTemplate === t.id ? 'Selected' : 'Use this'}
                    </button>
                  </div>
                </article>`).join('')}
            </div>
          </div>
        </div>
      </div>
    </section>`;
}

function renderPalettePicker() {
  const palettes = state.pagePalettes || [];
  const cards = [
    {
      id: null,
      label: 'Reference colours',
      desc: 'Keep colours from the matched section',
      scheme: null,
      swatches: ['#c8cfe0', '#e8ecf4', '#9aa3b5']
    },
    ...palettes.map((p) => ({
      id: p.id,
      label: p.label,
      desc: `${p.scheme || 'theme'} · ${p.primary} · ${p.secondary} · ${p.tertiary}`,
      scheme: p.scheme || null,
      swatches: [p.primary, p.secondary, p.tertiary]
    }))
  ];

  return `
    <div class="palette-picker" role="group" aria-label="Page colour palette">
      <div class="palette-picker-head">
        <strong>Colour palette</strong>
        <small>29 options from <a href="https://ixdf.org/literature/topics/color-theory" target="_blank" rel="noopener">IxDF color theory</a> — primary for headings, secondary for backgrounds. New builds only.</small>
      </div>
      <div class="palette-grid" id="palette-grid">
        ${cards.map((c) => `
          <button type="button"
            class="palette-card${state.selectedPalette === c.id ? ' selected' : ''}${c.id === null ? ' palette-auto' : ''}"
            data-palette-id="${c.id ?? '__auto__'}"
            aria-pressed="${state.selectedPalette === c.id ? 'true' : 'false'}"
            title="${esc(c.desc)}">
            <div class="palette-swatches" aria-hidden="true">
              ${c.swatches.map((hex) => `<span class="palette-swatch" style="background:${esc(hex)}"></span>`).join('')}
            </div>
            <span class="palette-name">${esc(c.label)}</span>
            ${c.id ? `<span class="palette-id">${esc(c.id)}${c.scheme ? ` · ${esc(c.scheme)}` : ''}</span>` : ''}
          </button>`).join('')}
      </div>
    </div>`;
}

function renderNewBuild(el) {
  el.innerHTML = `
    <div class="build-hero">
      <div class="build-hero-header">
        <h1>New build</h1>
        <p>Build a landing page from a Zoho Writer doc or by uploading a <strong>.docx</strong> file.</p>
      </div>
      ${renderWriterSessionBanner()}

      <!-- Step 1: Source tabs -->
      <div class="step-section">
        <h3 class="step-title">1. Choose your source</h3>
        <div class="src-tabs" role="tablist">
          <button class="src-tab active" id="tab-url" role="tab" aria-selected="true"  aria-controls="panel-url">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M2 8h12M8 2l6 6-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            Writer URL
          </button>
          <button class="src-tab" id="tab-docx" role="tab" aria-selected="false" aria-controls="panel-docx">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M9 1H4a1 1 0 00-1 1v12a1 1 0 001 1h8a1 1 0 001-1V6L9 1z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 1v5h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            Upload DOCX
          </button>
        </div>

        <!-- Writer URL panel -->
        <div id="panel-url" class="src-panel active" role="tabpanel">
          <div class="url-row">
            <input id="writer-url" type="text" placeholder="https://writer.zoho.com/writer/open/…" />
          </div>
          <div class="field-err" id="url-err"></div>
        </div>

        <!-- DOCX upload panel -->
        <div id="panel-docx" class="src-panel" role="tabpanel" style="display:none">
          <div class="upload-zone" id="upload-zone" tabindex="0" role="button" aria-label="Click or drag a .docx file here">
            <div class="upload-zone-inner">
              <svg class="upload-icon" width="40" height="40" viewBox="0 0 24 24" fill="none">
                <path d="M12 15V3m0 0L8 7m4-4l4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M3 17v2a2 2 0 002 2h14a2 2 0 002-2v-2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
              <p class="upload-hint">Drag &amp; drop a <strong>.docx</strong> file here, or <span class="upload-link">browse</span></p>
              <p class="upload-sub">Extracts text directly from the file — no Puppeteer, no login required</p>
              <p class="upload-filename" id="upload-filename"></p>
            </div>
            <input type="file" id="docx-file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" style="display:none" />
          </div>
          <div class="field-err" id="docx-err"></div>
        </div>
      </div>
    </div>

    ${renderCatalogue()}

    <div class="build-hero build-hero-actions">
      <!-- Step 3: Build Actions -->
      <div class="step-section build-step" style="margin-top:0">
        <h3 class="step-title">3. Build your page</h3>

        ${state.selectedTemplate
          ? `<div class="clone-palette-note" role="status">
              <strong>Clone architecture</strong>
              <small>Full live webtemplate clone · live colours, brands &amp; report slider kept · palette / injects disabled</small>
            </div>`
          : renderPalettePicker()}

        <div class="build-options${state.selectedTemplate ? ' build-options-clone-locked' : ''}" id="build-options" role="group" aria-label="Optional inject blocks" ${state.selectedTemplate ? 'aria-disabled="true"' : ''}>
          <label class="build-option" title="Inject Trusted Brands after hero — variant follows architecture (marquee vs branding-section)">
            <input type="checkbox" id="opt-trusted-brands" ${state.selectedTemplate ? 'disabled' : ''} />
            <span class="build-option-text">
              <strong>★ Trusted Brands</strong>
              <small id="tb-variant-hint">${state.selectedTemplate
                ? 'Off for clone — live brand band / counts stay on the page'
                : 'Variant from architecture: <em>marquee</em> (BI default) or <em>branding-section</em> (Mobile Apps / Shopify — counter LEFT + logo grid)'}</small>
            </span>
          </label>
          <label class="build-option" title="Inject empty analysts quotes + ratings shell before closing CTA">
            <input type="checkbox" id="opt-report-slider" ${state.selectedTemplate ? 'disabled' : ''} />
            <span class="build-option-text">
              <strong>★ Report Slider</strong>
              <small>${state.selectedTemplate
                ? 'Off for clone — live .report-slider / ratings hydrate from cloned JS'
                : 'Black/white placeholder shell before Ready to build… banner'}</small>
            </span>
          </label>
        </div>

        <!-- URL Action Button -->
        <div id="actions-url" class="build-btn-group">
          <button class="build-btn build-btn-brands" id="go-build" title="Start build with selected options">
            Build page
          </button>
        </div>

        <!-- DOCX Action Button -->
        <div id="actions-docx" class="build-btn-group" style="display:none">
          <button class="build-btn build-btn-brands" id="go-build-docx" title="Start build with selected options" disabled>
            Build page
          </button>
        </div>
      </div>
    </div>

    <div class="recent">
      <h3>Recent runs</h3>
      <div id="recent-list"></div>
    </div>`;

  // ── Catalogue selection ─────────────────────
  function updateTemplateBadges() {
    const tpl = TEMPLATES.find((t) => t.id === state.selectedTemplate);
    const badgeHtml = tpl && !tpl.isAuto
      ? `<div class="tpl-active-badge">📐 ${esc(tpl.name)} clone architecture locked <button id="clear-tpl" aria-label="Clear template">✕</button></div>`
      : '';
    const badgeUrl  = document.getElementById('tpl-badge-url');
    const badgeDocx = document.getElementById('tpl-badge-docx');
    if (badgeUrl)  badgeUrl.innerHTML  = badgeHtml;
    if (badgeDocx) badgeDocx.innerHTML = badgeHtml;
    document.querySelectorAll('#clear-tpl').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        state.selectedTemplate = null;
        renderNewBuild(el);
      };
    });
  }

  function syncPaletteSlot() {
    const buildStep = el.querySelector('.build-step');
    if (!buildStep) return;
    const oldPicker = buildStep.querySelector('.palette-picker, .clone-palette-note');
    const wrap = document.createElement('div');
    wrap.innerHTML = state.selectedTemplate
      ? `<div class="clone-palette-note" role="status">
           <strong>Clone architecture</strong>
           <small>Full live webtemplate clone · live colours, brands &amp; report slider kept · palette / injects disabled</small>
         </div>`
      : renderPalettePicker();
    const next = wrap.firstElementChild;
    if (oldPicker && next) oldPicker.replaceWith(next);
    else if (!oldPicker && next) {
      const opts = buildStep.querySelector('.build-options');
      if (opts) buildStep.insertBefore(next, opts);
    }
    document.getElementById('palette-grid')?.addEventListener('click', onPaletteClick);
  }

  /** Clone architecture: force Trusted Brands + Report Slider off (live page already has them). */
  function syncCloneInjectOptions() {
    const opts = document.getElementById('build-options');
    const optTb = document.getElementById('opt-trusted-brands');
    const optRs = document.getElementById('opt-report-slider');
    const tbHint = document.getElementById('tb-variant-hint');
    const rsLabel = optRs?.closest('.build-option')?.querySelector('.build-option-text small');
    const locked = Boolean(state.selectedTemplate);
    if (opts) {
      opts.classList.toggle('build-options-clone-locked', locked);
      opts.setAttribute('aria-disabled', locked ? 'true' : 'false');
    }
    if (optTb) {
      optTb.disabled = locked;
      if (locked) optTb.checked = false;
    }
    if (optRs) {
      optRs.disabled = locked;
      if (locked) optRs.checked = false;
    }
    if (tbHint) {
      tbHint.innerHTML = locked
        ? 'Off for clone — live brand band / counts stay on the page'
        : 'Variant from architecture: <em>marquee</em> (BI default) or <em>branding-section</em> (Mobile Apps / Shopify — counter LEFT + logo grid)';
    }
    if (rsLabel) {
      rsLabel.textContent = locked
        ? 'Off for clone — live .report-slider / ratings hydrate from cloned JS'
        : 'Black/white placeholder shell before Ready to build… banner';
    }
  }

  function onPaletteClick(e) {
    if (state.selectedTemplate) return;
    const card = e.target.closest('.palette-card');
    if (!card) return;
    const raw = card.dataset.paletteId;
    state.selectedPalette = raw === '__auto__' ? null : raw;
    document.querySelectorAll('.palette-card').forEach((c) => {
      const cid = c.dataset.paletteId === '__auto__' ? null : c.dataset.paletteId;
      c.classList.toggle('selected', cid === state.selectedPalette);
      c.setAttribute('aria-pressed', String(cid === state.selectedPalette));
    });
  }

  function selectArchitecture(chosen) {
    state.selectedTemplate = chosen;
    if (chosen) state.selectedPalette = null;
    document.querySelectorAll('.architecture-section .tpl-card').forEach((c) => {
      const cid = c.dataset.tplId === '__auto__' ? null : c.dataset.tplId;
      const on = cid === chosen;
      c.classList.toggle('selected', on);
      c.setAttribute('aria-pressed', String(on));
      if (c.hasAttribute('aria-selected')) c.setAttribute('aria-selected', String(on));
      const useBtn = c.querySelector('.tpl-use-btn');
      if (useBtn) useBtn.textContent = on ? 'Selected' : 'Use this';
    });
    updateTemplateBadges();
    syncPaletteSlot();
    syncCloneInjectOptions();
  }

  document.getElementById('catalogue-grid')?.addEventListener('click', (e) => {
    const useBtn = e.target.closest('.tpl-use-btn');
    if (useBtn) {
      e.preventDefault();
      e.stopPropagation();
      selectArchitecture(useBtn.dataset.tplSelect || null);
      return;
    }
    // Clicks on the live iframe stay inside the iframe — only info bar / chrome select
    if (e.target.closest('.tpl-live-box, .tpl-live-iframe')) return;
  });
  document.querySelector('.architecture-section .tpl-card.auto-card')?.addEventListener('click', () => {
    selectArchitecture(null);
  });
  document.querySelector('.architecture-section .tpl-card.auto-card')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectArchitecture(null);
    }
  });
  if (state.selectedTemplate === 'firebird-landing') {
    state.selectedTemplate = null;
  }
  updateTemplateBadges();
  syncCloneInjectOptions();
  wireCatalogueLiveFrames(el.querySelector('.architecture-section'));

  // Hide loading label once iframe paints
  el.querySelectorAll('.tpl-live-iframe').forEach((iframe) => {
    iframe.addEventListener('load', () => {
      iframe.classList.add('is-loaded');
      iframe.closest('.tpl-live-box')?.querySelector('.tpl-live-loading')?.remove();
    });
  });

  // ── Palette selection (Auto-detect only) ─────────────────
  document.getElementById('palette-grid')?.addEventListener('click', onPaletteClick);

  // ── Tab switching ──────────────────────────────
  const tabUrl  = document.getElementById('tab-url');
  const tabDocx = document.getElementById('tab-docx');
  const panelUrl  = document.getElementById('panel-url');
  const panelDocx = document.getElementById('panel-docx');

  tabUrl.onclick = () => {
    tabUrl.classList.add('active'); tabUrl.setAttribute('aria-selected', 'true');
    tabDocx.classList.remove('active'); tabDocx.setAttribute('aria-selected', 'false');
    panelUrl.style.display = ''; panelDocx.style.display = 'none';
    document.getElementById('actions-url').style.display = '';
    document.getElementById('actions-docx').style.display = 'none';
  };
  tabDocx.onclick = () => {
    tabDocx.classList.add('active'); tabDocx.setAttribute('aria-selected', 'true');
    tabUrl.classList.remove('active'); tabUrl.setAttribute('aria-selected', 'false');
    panelDocx.style.display = ''; panelUrl.style.display = 'none';
    document.getElementById('actions-docx').style.display = '';
    document.getElementById('actions-url').style.display = 'none';
  };

  // ── Writer URL flow ────────────────────────────
  const input    = document.getElementById('writer-url');
  const err      = document.getElementById('url-err');
  const goBuild  = document.getElementById('go-build');
  const optTb    = document.getElementById('opt-trusted-brands');
  const optRs    = document.getElementById('opt-report-slider');

  const readBuildOptions = () => {
    const cloneLocked = Boolean(state.selectedTemplate);
    return {
      // Clone architecture: never send palette / Trusted Brands / Report Slider —
      // live webtemplate already includes brands, counts, and report-slider shells + JS.
      trusted_brands: cloneLocked ? false : Boolean(optTb?.checked),
      report_slider: cloneLocked ? false : Boolean(optRs?.checked),
      palette_id: cloneLocked ? null : (state.selectedPalette || null)
    };
  };

  const startBuild = async () => {
    err.textContent = '';
    const url = input.value.trim();
    if (!/writer\.zoho\./i.test(url)) { err.textContent = 'Enter a valid writer.zoho.* document URL.'; return; }
    const opts = readBuildOptions();
    goBuild.disabled = true;
    goBuild.textContent = 'Starting…';
    try {
      const { run } = await api('/api/runs', {
        method: 'POST',
        body: {
          writer_doc_url: url,
          trusted_brands: opts.trusted_brands,
          report_slider: opts.report_slider,
          template_id: state.selectedTemplate,
          palette_id: opts.palette_id
        }
      });
      state.runs.unshift(run);
      openRun(run.id);
    } catch (e) {
      err.textContent = e.data?.message || 'Failed to start build.';
      goBuild.disabled = false;
      goBuild.textContent = 'Build page';
    }
  };

  goBuild.onclick = () => startBuild();
  input.onkeydown  = (e) => { if (e.key === 'Enter') startBuild(); };

  // ── DOCX upload flow ───────────────────────────
  const zone         = document.getElementById('upload-zone');
  const fileInput    = document.getElementById('docx-file');
  const fileLabel    = document.getElementById('upload-filename');
  const docxErr      = document.getElementById('docx-err');
  const goBuildDocx  = document.getElementById('go-build-docx');

  let selectedFile = null;

  function setFile(f) {
    if (!f || !f.name.toLowerCase().endsWith('.docx')) {
      docxErr.textContent = 'Please select a .docx file.';
      selectedFile = null;
      goBuildDocx.disabled = true;
      fileLabel.textContent = '';
      zone.classList.remove('has-file');
      return;
    }
    selectedFile = f;
    docxErr.textContent = '';
    fileLabel.textContent = `📄 ${f.name} (${(f.size / 1024).toFixed(0)} KB)`;
    zone.classList.add('has-file');
    goBuildDocx.disabled = false;
  }

  zone.onclick = () => fileInput.click();
  zone.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.click(); };
  fileInput.onchange = () => setFile(fileInput.files[0]);

  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('drag-over'); };
  zone.ondragleave = () => zone.classList.remove('drag-over');
  zone.ondrop = (e) => {
    e.preventDefault();
    zone.classList.remove('drag-over');
    setFile(e.dataTransfer.files[0]);
  };

  const startDocxBuild = async () => {
    if (!selectedFile) { docxErr.textContent = 'Choose a .docx file first.'; return; }
    docxErr.textContent = '';
    const opts = readBuildOptions();
    goBuildDocx.disabled = true;
    goBuildDocx.textContent = 'Uploading…';

    try {
      const fd = new FormData();
      fd.append('docx', selectedFile, selectedFile.name);
      fd.append('trusted_brands', opts.trusted_brands ? 'true' : 'false');
      fd.append('report_slider', opts.report_slider ? 'true' : 'false');
      fd.append('doc_title', selectedFile.name.replace(/\.docx$/i, ''));
      if (state.selectedTemplate) fd.append('template_id', state.selectedTemplate);
      if (opts.palette_id) fd.append('palette_id', opts.palette_id);

      const res = await fetch('/api/runs/docx', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw Object.assign(new Error(data.message || 'Upload failed'), { data });

      state.runs.unshift(data.run);
      openRun(data.run.id);
    } catch (e) {
      docxErr.textContent = e.data?.message || e.message || 'Upload failed.';
      goBuildDocx.disabled = false;
      goBuildDocx.textContent = 'Build page';
    }
  };

  goBuildDocx.onclick = () => startDocxBuild();

  // ── Recent runs list ───────────────────────────
  const recent = document.getElementById('recent-list');
  recent.innerHTML = state.runs.slice(0, 6).map((r) => `
    <div class="thread" data-id="${r.id}" style="margin-top:8px">
      <div class="t-title">${esc(r.page_title || r.slug || 'Untitled')}${
        r.trusted_brands ? ' <span class="chip tb-chip">Trusted Brands</span>' : ''}${
        r.report_slider ? ' <span class="chip rs-chip">Report Slider</span>' : ''}${
        r.palette_id ? ` <span class="chip palette-chip">🎨 ${esc(r.palette_id)}</span>` : ''}${
        r.writer_doc_url?.startsWith('docx://') ? ' <span class="chip docx-chip">DOCX</span>' : ''}${
        r.template_id ? ` <span class="chip tpl-chip">📐 ${esc(TEMPLATES.find((t)=>t.id===r.template_id)?.name||r.template_id)}</span>` : ''}</div>
      <div class="t-meta"><span class="chip ${r.status}">${r.status.replace(/_/g, ' ')}</span><span>${fmtTime(r.created_at)}</span></div>
    </div>`).join('') || `<div class="empty">Nothing yet.</div>`;
  recent.querySelectorAll('.thread').forEach((t) => { t.onclick = () => openRun(t.dataset.id); });
}


// ── Open a run (live or replay) ────────────────
async function openRun(id) {
  if (state.codeEditor.open && state.codeEditor.runId !== id) {
    if (!closeCodeEditor()) return;
  }
  closeStream();
  state.view = 'run';
  state.activeRunId = id;
  state.reviseOpen = false;
  const data = await api(`/api/runs/${id}`);
  state.run = data.run; state.events = data.events; state.revisions = data.revisions; state.approval = data.approval;
  renderThreads();
  renderRun(document.getElementById('main-inner'));
  // Stream live if the run is still active.
  const terminal = ['approved', 'promoted', 'failed'].includes(state.run.status);
  connectStream(id);
  if (terminal) { /* stream will just replay history then idle */ }
}

function connectStream(id) {
  const es = new EventSource(`/api/runs/${id}/stream`);
  state.es = es;
  const onEvt = (e) => {
    try {
      const ev = JSON.parse(e.data);
      handleEvent(ev);
    } catch { /* ignore ping */ }
  };
  // Named events + default
  ['log', 'phase_start', 'phase_done', 'hard_stop', 'output', 'status', 'extract_result',
   'validate_brief_ok', 'match_result', 'design_tokens', 'blueprint', 'files_written',
   'validate_output_ok', 'awaiting_review', 'run_failed', 'approved', 'revise_start',
   'revise_requested', 'run_created', 'run_failed', 'login_prompt'].forEach((t) => es.addEventListener(t, onEvt));
  es.onmessage = onEvt;
  es.onerror = () => { /* browser auto-retries */ };
}

function closeStream() { if (state.es) { state.es.close(); state.es = null; } }

function handleEvent(ev) {
  if (ev.type === 'login_prompt') {
    state.loginPrompt = ev.payload?.message || ev.message || 'Sign in to Zoho in the Chrome window.';
    renderLoginPromptBanner();
  }
  if (ev.type === 'status') {
    if (state.run) state.run.status = ev.status;
    const r = state.runs.find((x) => x.id === state.activeRunId); if (r) r.status = ev.status;
    renderThreads();
    // refresh run header + review bar
    if (state.run) { state.run = { ...state.run, ...(ev.payload || {}) }; }
    renderRun(document.getElementById('main-inner'));
    return;
  }
  // Dedup by id
  if (ev.id && state.events.some((e) => e.id === ev.id)) return;
  state.events.push(ev);
  if (state.view === 'run') renderRun(document.getElementById('main-inner'));

  if (ev.type === 'output' && ev.payload?.open_in_new_tab && ev.payload?.preview_url) {
    // Auto-open the generated page in a new tab (once).
    if (!openRun._opened) openRun._opened = new Set();
    if (!openRun._opened.has(ev.payload.preview_url)) {
      openRun._opened.add(ev.payload.preview_url);
      window.open(ev.payload.preview_url, '_blank');
    }
  }
}

// ── Render a run (console + review) ────────────
function groupByPhase(events) {
  const order = [0, 1, 2, 6, 'validation'];
  const groups = new Map();
  for (const key of order) groups.set(String(key), { key, title: PHASE_META[key], logs: [], data: {}, started: false, done: false, failed: false });
  for (const ev of events) {
    const key = String(ev.phase);
    if (!groups.has(key)) continue;
    const g = groups.get(key);
    if (ev.type === 'phase_start') g.started = true;
    if (ev.type === 'phase_done') g.done = true;
    if (ev.type === 'hard_stop') g.failed = true;
    if (ev.type === 'log') g.logs.push(ev);
    if (['extract_result', 'validate_brief_ok', 'match_result', 'design_tokens', 'blueprint', 'files_written', 'validate_output_ok'].includes(ev.type)) {
      g.data[ev.type] = ev.payload;
    }
  }
  return order.map((k) => groups.get(String(k)));
}

function getPreviewUrl(run) {
  if (!run?.slug) return null;
  return `/preview/${run.slug}/index.html`;
}

function hasGeneratedOutput(run) {
  if (state.events.some((e) => e.type === 'output')) return true;
  if (run?.output_path && ['awaiting_review', 'approved', 'revising', 'promoted'].includes(run?.status)) {
    return true;
  }
  return false;
}

function renderRun(el) {
  if (!el || !state.run) return;
  const run = state.run;
  const hardStop = state.events.filter((e) => e.type === 'hard_stop').slice(-1)[0];
  const output = state.events.filter((e) => e.type === 'output').slice(-1)[0];
  const outputReady = hasGeneratedOutput(run);
  const previewUrl = outputReady
    ? (output?.payload?.preview_url || getPreviewUrl(run))
    : null;
  const showOutput = outputReady && run.status !== 'failed' && previewUrl;
  const groups = groupByPhase(state.events);
  const isTerminal = ['approved', 'promoted', 'failed'].includes(run.status);
  const active = !isTerminal && run.status !== 'awaiting_review';

  el.innerHTML = `
    <div class="run-head">
      <div>
        <h2>${esc(run.page_title || run.slug || 'Building…')}</h2>
        <div class="url">${esc(run.writer_doc_url)}</div>
        ${run.trusted_brands ? '<span class="chip tb-chip" title="Trusted Brands inject — variant from architecture (marquee or branding-section)">★ Trusted Brands</span>' : ''}
        ${run.report_slider ? '<span class="chip rs-chip" title="Empty report-slider shell injected before closing Ready to build banner">★ Report Slider</span>' : ''}
        ${run.palette_id ? `<span class="chip palette-chip" title="Page colour palette override">🎨 ${esc((state.pagePalettes.find((p) => p.id === run.palette_id)?.label) || run.palette_id)}</span>` : ''}
        ${run.template_id ? `<span class="chip tpl-chip" title="Built with ${esc(TEMPLATES.find((t)=>t.id===run.template_id)?.name||run.template_id)} template">📐 ${esc(TEMPLATES.find((t)=>t.id===run.template_id)?.name||run.template_id)}</span>` : ''}
      </div>
      <span class="chip ${run.status}">${run.status.replace(/_/g, ' ')}</span>
    </div>
    ${hardStop ? renderHardStop(hardStop) : ''}
    ${showOutput ? renderOutputCard({ payload: { preview_url: previewUrl, output_path: run.output_path || `output/${run.slug}/` } }) : ''}
    <div id="phases">${groups.map(renderPhase).join('')}</div>
    ${state.revisions.length ? renderRevisionLog() : ''}
    ${['awaiting_review', 'approved', 'revising'].includes(run.status) ? renderReviewDock(run, previewUrl) : ''}
  `;
  wireRun(run);
  // Auto-scroll active logs
  el.querySelectorAll('.log').forEach((l) => { l.scrollTop = l.scrollHeight; });
}

function renderPhase(g) {
  if (!g.started && !g.logs.length && !Object.keys(g.data).length) {
    return `<div class="phase collapsed"><div class="phase-head" data-toggle><span class="dot"></span>${esc(g.title)}<span class="caret">▾</span></div><div class="phase-body"><div style="color:var(--muted);font-size:12px">Pending…</div></div></div>`;
  }
  const cls = g.failed ? 'failed' : g.done ? 'done' : 'active';
  let body = '';
  const d = g.data;
  if (d.extract_result) {
    const x = d.extract_result;
    body += `<div style="font-size:13px;margin-bottom:8px">Extracted <b>${x.pages ?? '?'}</b> page(s) · <b>${x.chars ?? '?'}</b> chars${x.footer_chars ? ` / footer ${x.footer_chars}` : ''}${x.archetype_guess ? ` · archetype: <b>${esc(x.archetype_guess)}</b>` : ''}</div>`;
  }
  if (d.validate_brief_ok) {
    body += `<div style="font-size:13px;margin-bottom:8px">Brief valid · archetype <b>${esc(d.validate_brief_ok.archetype || 'n/a')}</b></div>`;
  }
  if (d.match_result) {
    const m = d.match_result;
    body += `<div style="font-size:13px;margin-bottom:8px">Primary source: <b>${esc(m.primary_source || 'n/a')}</b></div>`;
    if (m.ranked?.length) body += `<div class="log" style="max-height:120px">${m.ranked.map((r) => `#${r.rank} ${esc(r.site)} — ${r.score}/10`).join('\n')}</div>`;
  }
  if (d.design_tokens) body += renderTokens(d.design_tokens);
  if (d.blueprint) {
    body += `<ol class="blueprint-list">${(d.blueprint.sections || []).map((s, i) => `<li><span class="num">${i + 1}.</span> ${esc(s)}</li>`).join('')}</ol>`;
  }
  if (d.files_written) {
    body += `<div class="files">${(d.files_written.files || []).map((f) => `<button type="button" class="file-row file-open" data-file="${esc(f.file)}"><span>${esc(f.file)}</span><span>${fmtBytes(f.bytes)}</span></button>`).join('')}</div>`;
  }
  if (d.validate_output_ok) body += `<div style="font-size:13px;color:var(--green)">✓ validate:output passed</div>`;
  if (g.logs.length) {
    body += `<div class="log">${g.logs.map((l) => `<span class="ts">${fmtTime(l.created_at).split(', ')[1] || ''}</span>  ${esc(l.payload.message)}`).join('\n')}</div>`;
  }
  return `<div class="phase ${cls}"><div class="phase-head" data-toggle><span class="dot"></span>${esc(g.title)}<span class="caret">▾</span></div><div class="phase-body">${body || '<div style="color:var(--muted)">…</div>'}</div></div>`;
}

function renderTokens(tokens) {
  const colors = [];
  const walk = (obj) => { for (const [k, v] of Object.entries(obj || {})) { if (typeof v === 'string' && /^#|rgb|hsl/.test(v)) colors.push([k, v]); else if (typeof v === 'object') walk(v); } };
  walk(tokens);
  if (!colors.length) return `<div class="log" style="max-height:140px">${esc(JSON.stringify(tokens, null, 2))}</div>`;
  return `<div class="swatches">${colors.slice(0, 12).map(([k, v]) => `<div class="swatch"><div class="chipc" style="background:${esc(v)}"></div>${esc(k)}</div>`).join('')}</div>`;
}

function renderHardStop(ev) {
  const reason = ev.payload.reason;
  return `<div class="hardstop">
    <div class="hs-title">⛔ Hard stop — ${esc(HARD_STOP_TITLES[reason] || reason)}</div>
    <div class="hs-reason">${esc(reason)}</div>
    <div class="hs-msg">${esc(ev.payload.message || '')}</div>
  </div>`;
}

function renderOutputCard(ev) {
  const url = ev.payload.preview_url;
  const runId = state.run?.id;
  return `<div class="output-card">
    <div>
      <div style="font-weight:600">Page generated</div>
      <div style="color:var(--muted);font-size:12px">${esc(ev.payload.output_path)}</div>
      <div class="output-files-hint">index.html · style.css · script.js + team source CSS — ZIP matches in-tool preview</div>
    </div>
    <div class="oc-actions">
      <button type="button" class="oc-secondary" id="open-code" data-run="${esc(runId)}">Edit code</button>
      <a class="oc-secondary" href="/api/runs/${esc(runId)}/download.zip" download>Download ZIP</a>
      <a class="oc-open" href="${esc(url)}" target="_blank">Open page ↗</a>
    </div>
  </div>`;
}

function renderReviewDock(run, previewUrl) {
  return `<div class="review-dock${state.reviseOpen ? ' revise-open' : ''}">
    ${state.reviseOpen ? renderRevisePanel(run) : ''}
    ${renderReview(run, previewUrl)}
  </div>`;
}

function renderReview(run, previewUrl) {
  const approved = run.status === 'approved';
  const revising = run.status === 'revising';
  const openBtn = previewUrl
    ? `<a class="oc-open review-open" href="${esc(previewUrl)}" target="_blank">Open page ↗</a>`
    : '';
  return `<div class="review-bar">
    ${approved ? `<span class="chip approved">approved</span><span class="review-note">Promote happens later, by the dev team.</span>`
      : revising ? `<span class="chip revising">revising…</span>`
      : `<button class="accept-btn" id="accept">Accept</button>
         <button class="revise-btn" id="revise">Revise ▾</button>
         <span class="review-note">Round ${run.revise_rounds || 0}</span>`}
    <div class="review-bar-end">
      <button type="button" class="revise-btn" id="open-code-review">Edit code</button>
      <a class="revise-btn" href="/api/runs/${esc(run.id)}/download.zip" download>Download ZIP</a>
      ${openBtn}
      ${approved ? `<button class="revise-btn" id="revise">Revise again ▾</button>` : ''}
    </div>
  </div>`;
}

function renderRevisePanel(run) {
  const sections = getSectionOptions();
  return `<div class="revise-panel">
    <div class="tabs">
      <div class="tab ${state.reviseScope === 'general' ? 'active' : ''}" data-scope="general">General revise</div>
      <div class="tab ${state.reviseScope === 'section' ? 'active' : ''}" data-scope="section">Revise specific content</div>
    </div>
    ${state.reviseScope === 'section' ? `<select id="rev-section">${sections.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select>` : ''}
    <textarea id="rev-text" placeholder="${state.reviseScope === 'section' ? 'What should change in this section?' : 'What should change across the page?'}"></textarea>
    <div class="revise-actions">
      <button class="submit-revise" id="rev-submit">Submit revision</button>
      <button class="cancel-revise" id="rev-cancel">Cancel</button>
    </div>
  </div>`;
}

function getSectionOptions() {
  const bp = state.events.filter((e) => e.type === 'blueprint').slice(-1)[0];
  if (bp?.payload?.sections?.length) return bp.payload.sections;
  return ['hero', 'features', 'testimonials', 'steps', 'integrations', 'cta', 'faq'];
}

function renderRevisionLog() {
  return `<div class="phase"><div class="phase-head" data-toggle><span class="dot" style="background:var(--amber)"></span>Revisions (${state.revisions.length})<span class="caret">▾</span></div>
    <div class="phase-body">${state.revisions.map((r) => `<div class="file-row" style="margin-bottom:6px"><span>#${r.round} · ${esc(r.scope)}${r.section_name ? ' · ' + esc(r.section_name) : ''}</span><span style="color:var(--muted)">${fmtTime(r.created_at)}</span></div><div style="font-size:13px;margin:2px 0 12px">${esc(r.instruction)}</div>`).join('')}</div></div>`;
}

function wireRun(run) {
  document.querySelectorAll('[data-toggle]').forEach((h) => { h.onclick = () => h.closest('.phase').classList.toggle('collapsed'); });
  const accept = document.getElementById('accept');
  if (accept) accept.onclick = async () => {
    accept.disabled = true; accept.textContent = 'Accepting…';
    const res = await api(`/api/runs/${run.id}/accept`, { method: 'POST' });
    state.run = res.run;
    const r = state.runs.find((x) => x.id === run.id);
    if (r) Object.assign(r, res.run);
    renderThreads(); renderRun(document.getElementById('main-inner'));
  };
  const revise = document.getElementById('revise');
  if (revise) revise.onclick = () => {
    state.reviseOpen = !state.reviseOpen;
    renderRun(document.getElementById('main-inner'));
    if (state.reviseOpen) {
      const panel = document.querySelector('.revise-panel textarea');
      panel?.focus();
      panel?.closest('.review-dock')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  };
  document.querySelectorAll('.tab').forEach((t) => { t.onclick = () => { state.reviseScope = t.dataset.scope; renderRun(document.getElementById('main-inner')); }; });
  const cancel = document.getElementById('rev-cancel');
  if (cancel) cancel.onclick = () => { state.reviseOpen = false; renderRun(document.getElementById('main-inner')); };
  const submit = document.getElementById('rev-submit');
  if (submit) submit.onclick = async () => {
    const instruction = document.getElementById('rev-text').value.trim();
    if (!instruction) return;
    const scope = state.reviseScope;
    const section_name = scope === 'section' ? document.getElementById('rev-section').value : null;
    submit.disabled = true; submit.textContent = 'Submitting…';
    const { revision } = await api(`/api/runs/${run.id}/revise`, { method: 'POST', body: { scope, section_name, instruction } });
    state.revisions.push(revision);
    state.reviseOpen = false;
    openRun._opened?.clear?.();
    renderRun(document.getElementById('main-inner'));
  };

  const openCode = document.getElementById('open-code');
  if (openCode) openCode.onclick = () => openCodeEditor(run.id);
  const openCodeReview = document.getElementById('open-code-review');
  if (openCodeReview) openCodeReview.onclick = () => openCodeEditor(run.id);
  document.querySelectorAll('.file-open').forEach((btn) => {
    btn.onclick = () => openCodeEditor(run.id, btn.dataset.file);
  });
}

// ── In-tool code editor (HTML / CSS / JS) ──────
function isCodeDirty() {
  const ed = state.codeEditor;
  return CODE_FILES.some((f) => (ed.contents[f] ?? '') !== (ed.originals[f] ?? ''));
}

function closeCodeEditor({ force = false } = {}) {
  if (!force && state.codeEditor.open && isCodeDirty()) {
    if (!confirm('You have unsaved changes. Close anyway?')) return false;
  }
  state.codeEditor.open = false;
  state.codeEditor.runId = null;
  state.codeEditor.contents = {};
  state.codeEditor.originals = {};
  state.codeEditor.status = '';
  state.codeEditor.error = '';
  renderCodeEditor();
  return true;
}

async function openCodeEditor(runId, fileName = 'index.html', { forceReload = false } = {}) {
  const startFile = CODE_FILES.includes(fileName) ? fileName : 'index.html';
  if (state.codeEditor.open && state.codeEditor.runId === runId && !forceReload) {
    state.codeEditor.activeFile = startFile;
    renderCodeEditor();
    return;
  }
  if (state.codeEditor.open && state.codeEditor.runId !== runId && isCodeDirty()) {
    if (!confirm('You have unsaved changes. Switch build anyway?')) return;
  }
  state.codeEditor = {
    open: true,
    runId,
    activeFile: startFile,
    contents: {},
    originals: {},
    loading: true,
    saving: false,
    status: '',
    error: ''
  };
  renderCodeEditor();
  try {
    const results = await Promise.all(
      CODE_FILES.map(async (name) => {
        try {
          const data = await api(`/api/runs/${runId}/files/${encodeURIComponent(name)}`);
          return { name, content: data.content ?? '', ok: true };
        } catch {
          return { name, content: '', ok: false };
        }
      })
    );
    if (state.codeEditor.runId !== runId) return;
    for (const r of results) {
      state.codeEditor.contents[r.name] = r.content;
      state.codeEditor.originals[r.name] = r.content;
    }
    const missing = results.filter((r) => !r.ok).map((r) => r.name);
    state.codeEditor.loading = false;
    state.codeEditor.error = missing.length
      ? `Missing on disk: ${missing.join(', ')} (save will create them)`
      : '';
    renderCodeEditor();
  } catch (err) {
    state.codeEditor.loading = false;
    state.codeEditor.error = err.data?.message || err.message || 'Failed to load files';
    renderCodeEditor();
  }
}

function renderCodeEditor() {
  const root = document.getElementById('code-editor-root');
  if (!root) return;
  const ed = state.codeEditor;
  if (!ed.open) {
    root.innerHTML = '';
    return;
  }
  const run = state.runs.find((r) => r.id === ed.runId) || state.run;
  const title = run?.page_title || run?.slug || 'Generated page';
  const dirty = isCodeDirty();
  const active = ed.activeFile;
  const content = ed.contents[active] ?? '';

  root.innerHTML = `
    <div class="code-editor-overlay" role="dialog" aria-modal="true" aria-label="Edit generated code">
      <div class="code-editor-panel">
        <div class="code-editor-head">
          <div>
            <div class="code-editor-title">Edit code</div>
            <div class="code-editor-sub">${esc(title)} · editable in tool</div>
          </div>
          <div class="code-editor-head-actions">
            <a class="oc-secondary" href="/api/runs/${esc(ed.runId)}/download.zip" download>Download ZIP</a>
            ${getPreviewUrl(run) ? `<a class="oc-secondary" href="${esc(getPreviewUrl(run))}" target="_blank">Preview ↗</a>` : ''}
            <button type="button" class="code-close" id="code-close" title="Close">✕</button>
          </div>
        </div>
        <div class="code-tabs">
          ${CODE_FILES.map((f) => {
            const isDirty = (ed.contents[f] ?? '') !== (ed.originals[f] ?? '');
            return `<button type="button" class="code-tab${f === active ? ' active' : ''}${isDirty ? ' dirty' : ''}" data-file="${f}">${f}${isDirty ? ' •' : ''}</button>`;
          }).join('')}
        </div>
        <div class="code-editor-body">
          ${ed.loading
            ? '<div class="code-loading">Loading files…</div>'
            : '<textarea id="code-textarea" spellcheck="false" autocomplete="off" autocapitalize="off"></textarea>'}
        </div>
        <div class="code-editor-foot">
          <div class="code-status">
            ${ed.error ? `<span class="code-err">${esc(ed.error)}</span>` : ''}
            ${ed.status ? `<span class="code-ok">${esc(ed.status)}</span>` : ''}
            ${!ed.error && !ed.status ? `<span class="code-muted">${dirty ? 'Unsaved changes' : 'All changes saved'} · ${active}</span>` : ''}
          </div>
          <div class="code-foot-actions">
            <button type="button" class="revise-btn" id="code-reload" ${ed.loading || ed.saving ? 'disabled' : ''}>Reload</button>
            <button type="button" class="accept-btn" id="code-save" ${ed.loading || ed.saving || !dirty ? 'disabled' : ''}>
              ${ed.saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </div>
    </div>`;

  document.getElementById('code-close').onclick = () => closeCodeEditor();
  document.querySelectorAll('.code-tab').forEach((tab) => {
    tab.onclick = () => {
      const ta = document.getElementById('code-textarea');
      if (ta) state.codeEditor.contents[state.codeEditor.activeFile] = ta.value;
      state.codeEditor.activeFile = tab.dataset.file;
      state.codeEditor.status = '';
      renderCodeEditor();
    };
  });
  const ta = document.getElementById('code-textarea');
  if (ta) {
    ta.value = content;
    ta.oninput = () => {
      state.codeEditor.contents[state.codeEditor.activeFile] = ta.value;
      state.codeEditor.status = '';
      const foot = root.querySelector('.code-status');
      if (foot && !state.codeEditor.error) {
        foot.innerHTML = `<span class="code-muted">${isCodeDirty() ? 'Unsaved changes' : 'All changes saved'} · ${state.codeEditor.activeFile}</span>`;
      }
      const saveBtn = document.getElementById('code-save');
      if (saveBtn) saveBtn.disabled = !isCodeDirty() || state.codeEditor.saving;
      document.querySelectorAll('.code-tab').forEach((tab) => {
        const f = tab.dataset.file;
        const d = (state.codeEditor.contents[f] ?? '') !== (state.codeEditor.originals[f] ?? '');
        tab.classList.toggle('dirty', d);
        tab.textContent = d ? `${f} •` : f;
      });
    };
  }
  document.getElementById('code-reload').onclick = async () => {
    if (isCodeDirty() && !confirm('Discard unsaved changes and reload from disk?')) return;
    await openCodeEditor(ed.runId, ed.activeFile, { forceReload: true });
  };
  document.getElementById('code-save').onclick = () => saveCodeEditor();
}

async function saveCodeEditor() {
  const ed = state.codeEditor;
  if (!ed.open || !ed.runId || ed.saving) return;
  const ta = document.getElementById('code-textarea');
  if (ta) ed.contents[ed.activeFile] = ta.value;

  const dirtyFiles = CODE_FILES.filter((f) => (ed.contents[f] ?? '') !== (ed.originals[f] ?? ''));
  if (!dirtyFiles.length) return;

  ed.saving = true;
  ed.error = '';
  ed.status = '';
  renderCodeEditor();
  try {
    for (const name of dirtyFiles) {
      await api(`/api/runs/${ed.runId}/files/${encodeURIComponent(name)}`, {
        method: 'PUT',
        body: { content: ed.contents[name] ?? '' }
      });
      ed.originals[name] = ed.contents[name] ?? '';
    }
    ed.saving = false;
    ed.status = `Saved ${dirtyFiles.join(', ')}`;
    renderCodeEditor();
  } catch (err) {
    ed.saving = false;
    ed.error = err.data?.message || err.message || 'Save failed';
    renderCodeEditor();
  }
}

boot();
