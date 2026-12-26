// ============================================================================
// web/assets/swhub.js
// "Engage cloaking device." - Frontend controller for SW-Hub (M3A+ Cloak Mode).
// ============================================================================

// #region 01. API SERVICE LAYER
const SwHubApi = {
  async getJson(url) {
    const res = await fetch(url, { cache: 'no-store' });
    return await res.json();
  },
  async postJson(url, payload = {}) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return await res.json();
  }
};
// #endregion 01. API SERVICE LAYER

// #region 02. STATE & UTILITIES
const SwHubState = {
  health: null,
  lastConn: null,
  modules: [],
  logs: [],
  lastLogLines: [],
  activeModule: null
};

function asArray(val) {
  if (Array.isArray(val)) return val;
  if (val === null || val === undefined) return [];
  return [val];
}

function escHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function nowStamp() {
  return new Date().toLocaleTimeString('en-US', { hour12: false });
}

function setTextIfExists(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function fmtBitsShort(val) {
  if (window.SwHubCharts) return window.SwHubCharts.formatValue(val, 'bits');
  const n = Number(val || 0);
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} Gbps`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)} Mbps`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} Kbps`;
  return `${Math.round(n)} bps`;
}

function formatMetaLink(val, type = 'url') {
  const clean = String(val || '').trim();
  if (!clean) return '<span class="credits-empty">Not specified</span>';
  if (type === 'email') {
    return `<a class="credits-link" href="mailto:${escHtml(clean)}">${escHtml(clean)}</a>`;
  }
  if (/^https?:\/\//i.test(clean)) {
    return `<a class="credits-link" href="${escHtml(clean)}" target="_blank" rel="noopener noreferrer">${escHtml(clean)}</a>`;
  }
  return `<span>${escHtml(clean)}</span>`;
}
// #endregion 02. STATE & UTILITIES

// #region 02B. CLOAK / DEMO MODE ENGINE
const SwHubCloak = {
  enabled: false,
  nodeMap: new Map(),
  ipMap: new Map(),
  descMap: new Map(),
  cpMap: new Map(),
  inputIds: ['disc-caption', 'ifs-node', 'ifs-caption', 'ifs-cp-val'],

  NODE_PREFIXES: ['CORE-RTR', 'DIST-SW', 'EDGE-PE', 'AGG-RTR', 'WAN-GW', 'ACC-SW'],
  DESC_LABELS: ['Uplink-Backbone', 'Transit-Peer', 'Site-Trunk', 'Core-Link', 'Customer-EVC', 'Metro-Ring', 'Edge-Handoff'],
  CP_LABELS: ['Region-Alpha', 'Zone-North', 'Tier-1', 'Cluster-A', 'Site-West', 'Segment-Core', 'Group-Prime', 'Area-East'],
  IP_PREFIXES: ['198.51.100', '203.0.113', '192.0.2'],

  ensureToggleButton() {
    if (document.getElementById('btn-cloak-toggle')) return;
    const connPill = document.getElementById('conn-pill');
    if (!connPill || !connPill.parentNode) return;

    const btn = document.createElement('button');
    btn.id = 'btn-cloak-toggle';
    btn.type = 'button';
    btn.className = 'sw-btn sw-btn-cloak';
    btn.title = 'Toggle Cloak / Demo Mode to sanitize hostnames, IPs, descriptions, and CPs for screenshots or live demos (Alt+Shift+C)';
    btn.innerHTML = '<span class="cloak-dot"></span><span id="cloak-btn-label">Cloak: OFF</span>';
    btn.addEventListener('click', () => this.toggle());
    connPill.parentNode.insertBefore(btn, connPill);
  },

  maskServer(val) {
    if (!this.enabled || !val) return val || '';
    return 'orion-demo.example.local';
  },

  maskWebEngine(val) {
    if (!this.enabled || !val) return val || '';
    return 'ORION-DEMO-WEB01';
  },

  maskPath(val) {
    if (!this.enabled || !val) return val || '';
    return 'C:\\Demo\\SW-Hub';
  },

  maskNode(val) {
    const raw = String(val ?? '').trim();
    if (!this.enabled || !raw) return raw;
    if (!this.nodeMap.has(raw)) {
      const idx = this.nodeMap.size;
      const prefix = this.NODE_PREFIXES[idx % this.NODE_PREFIXES.length];
      const num = String(idx + 1).padStart(2, '0');
      this.nodeMap.set(raw, `${prefix}-${num}`);
    }
    return this.nodeMap.get(raw);
  },

  maskIp(val) {
    const raw = String(val ?? '').trim();
    if (!this.enabled || !raw) return raw;
    if (!this.ipMap.has(raw)) {
      const idx = this.ipMap.size;
      const net = this.IP_PREFIXES[Math.floor(idx / 240) % this.IP_PREFIXES.length];
      const host = (idx % 240) + 10;
      this.ipMap.set(raw, `${net}.${host}`);
    }
    return this.ipMap.get(raw);
  },

  maskInterfaceCaption(val) {
    const raw = String(val ?? '').trim();
    if (!this.enabled || !raw) return raw;

    const sepMatch = raw.match(/^(.*?)(\s+[·-]\s+)(.+)$/);
    if (sepMatch) {
      const portPart = sepMatch[1].trim();
      const sep      = sepMatch[2];
      const descPart = sepMatch[3].trim();
      if (!this.descMap.has(descPart)) {
        const idx = this.descMap.size;
        const lbl = this.DESC_LABELS[idx % this.DESC_LABELS.length];
        const num = String(idx + 1).padStart(2, '0');
        this.descMap.set(descPart, `${lbl}-${num}`);
      }
      return `${portPart}${sep}${this.descMap.get(descPart)}`;
    }

    // Preserve standard physical port names if there is no description
    if (/^(Ten|Gig|Fast|Eth|Po|Vl|Lo|xe-|et-|ge-|ae|Bundle|Port|Management|mgmt)/i.test(raw)) {
      return raw;
    }
    if (!this.descMap.has(raw)) {
      const num = String(this.descMap.size + 1).padStart(2, '0');
      this.descMap.set(raw, `Interface-Demo-${num}`);
    }
    return this.descMap.get(raw);
  },

  maskCpValue(val) {
    const raw = String(val ?? '').trim();
    if (!this.enabled || !raw) return raw;
    if (!this.cpMap.has(raw)) {
      const idx = this.cpMap.size;
      const lbl = this.CP_LABELS[idx % this.CP_LABELS.length];
      const num = String(idx + 1).padStart(2, '0');
      this.cpMap.set(raw, `${lbl}-${num}`);
    }
    return this.cpMap.get(raw);
  },

  maskFreeText(text) {
    let out = String(text ?? '');
    if (!this.enabled || !out) return out;

    // Mask active server names first
    const servers = [SwHubState.health?.orionServer, SwHubState.lastConn?.rawServer, SwHubState.lastConn?.orionWebServer].filter(Boolean);
    for (const s of servers) {
      const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), 'orion-demo.example.local');
    }

    // Mask any known real node names (longest first to prevent partial replacements)
    const nodes = Array.from(this.nodeMap.entries()).sort((a, b) => b[0].length - a[0].length);
    for (const [real, fake] of nodes) {
      if (real.length < 3) continue;
      const esc = real.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), fake);
    }

    // Mask any IPv4 addresses
    out = out.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (ip) => this.maskIp(ip));
    return out;
  },

  getInputRealValue(id) {
    const el = document.getElementById(id);
    if (!el) return '';
    if (this.enabled && el.dataset.cloakedDisplay && el.value === el.dataset.cloakedDisplay) {
      return el.dataset.realVal || '';
    }
    return el.value;
  },

  syncFilterInputs() {
    for (const id of this.inputIds) {
      const el = document.getElementById(id);
      if (!el) continue;

      if (this.enabled) {
        const real = el.value;
        el.dataset.realVal = real;
        if (real.trim()) {
          let masked = this.maskFreeText(real);
          if (masked === real) masked = '[Cloaked Filter]';
          el.dataset.cloakedDisplay = masked;
          el.value = masked;
        } else {
          el.dataset.cloakedDisplay = '';
        }
      } else {
        if (el.dataset.realVal !== undefined && el.value === el.dataset.cloakedDisplay) {
          el.value = el.dataset.realVal;
        }
        delete el.dataset.realVal;
        delete el.dataset.cloakedDisplay;
      }
    }
  },

  toggle(forceState = null) {
    const next = (forceState === null) ? !this.enabled : !!forceState;
    if (next === this.enabled) return;

    this.enabled = next;
    document.body.classList.toggle('cloak-active', this.enabled);

    const btn = document.getElementById('btn-cloak-toggle');
    if (btn) btn.classList.toggle('active', this.enabled);
    setTextIfExists('cloak-btn-label', this.enabled ? 'CLOAK ACTIVE' : 'Cloak: OFF');

    // Seed node/IP maps from current loaded rows before masking free-text inputs/logs
    if (this.enabled) {
      DiscoverUI.rows.forEach(r => { this.maskNode(r.Node); this.maskIp(r.IPAddress); });
      IfSearchUI.rows.forEach(r => { this.maskNode(r.Node); this.maskIp(r.IPAddress); });
    }

    this.syncFilterInputs();
    SwHubUI.renderConnectionUi();
    SwHubUI.rerenderConsole();
    SwHubUI.rerenderLogViewer();
    DiscoverUI.renderTable();
    IfSearchUI.renderCpChips();
    IfSearchUI.renderTable();
    if (IfSearchUI.gridOpen && IfSearchUI.selectedIfIds.size > 0) {
      IfSearchUI.openGraphGrid();
    }

    SwHubUI.log(
      this.enabled
        ? 'Cloak Mode ENABLED: hostnames, IPs, descriptions, and CPs are masked; live Commits locked.'
        : 'Cloak Mode DISABLED: real environment values restored.',
      this.enabled ? 'warn' : 'info'
    );
  }
};
// #endregion 02B. CLOAK / DEMO MODE ENGINE

// #region 03. CORE HUB UI CONTROLLER
const SwHubUI = {
  log(message, level = 'info') {
    const out = document.getElementById('console-output');
    const last = document.getElementById('console-last-msg');
    const rawLine = `[${nowStamp()}] ${message}`;
    const div = document.createElement('div');
    div.className = `console-entry ${level}`;
    div.dataset.rawMsg = rawLine;
    div.textContent = SwHubCloak.enabled ? SwHubCloak.maskFreeText(rawLine) : rawLine;
    out.appendChild(div);
    out.scrollTop = out.scrollHeight;
    last.dataset.rawMsg = message;
    last.textContent = SwHubCloak.enabled ? SwHubCloak.maskFreeText(message) : message;
  },

  rerenderConsole() {
    document.querySelectorAll('#console-output .console-entry').forEach(div => {
      const raw = div.dataset.rawMsg || div.textContent;
      div.dataset.rawMsg = raw;
      div.textContent = SwHubCloak.enabled ? SwHubCloak.maskFreeText(raw) : raw;
    });
    const last = document.getElementById('console-last-msg');
    if (last && last.dataset.rawMsg) {
      last.textContent = SwHubCloak.enabled ? SwHubCloak.maskFreeText(last.dataset.rawMsg) : last.dataset.rawMsg;
    }
  },

  clearConsole() {
    document.getElementById('console-output').innerHTML = '';
    const last = document.getElementById('console-last-msg');
    last.dataset.rawMsg = 'Console cleared.';
    last.textContent = 'Console cleared.';
  },

  toggleConsole() {
    const drawer = document.getElementById('console-drawer');
    const chev = document.getElementById('console-chevron');
    drawer.classList.toggle('collapsed');
    chev.innerHTML = drawer.classList.contains('collapsed') ? '&#9650;' : '&#9660;';
  },

  showView(viewName) {
    document.querySelectorAll('.sw-view').forEach(v => v.classList.remove('active'));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add('active');

    document.querySelectorAll('.sw-sidebar .nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });

    if (viewName === 'logs') this.loadLogs();
  },

  ensureCreditsControls() {
    const verEl = document.getElementById('mod-stage-version');
    if (verEl && !document.getElementById('btn-mod-credits')) {
      const btn = document.createElement('button');
      btn.id = 'btn-mod-credits';
      btn.type = 'button';
      btn.className = 'btn-credits-trigger';
      btn.textContent = 'Info / Credits';
      btn.title = 'View module author, version, links, and attribution';
      btn.addEventListener('click', () => this.openCreditsModal());
      verEl.insertAdjacentElement('afterend', btn);
    }

    if (!document.getElementById('credits-modal')) {
      const modal = document.createElement('div');
      modal.id = 'credits-modal';
      modal.className = 'credits-modal-backdrop hidden';
      modal.innerHTML = `
        <div class="credits-modal-card" role="dialog" aria-modal="true" aria-labelledby="credits-modal-title">
          <div class="credits-modal-header">
            <div>
              <div class="credits-modal-kicker" id="credits-modal-cat">MODULE</div>
              <h3 class="credits-modal-title" id="credits-modal-title">Module Info &amp; Credits</h3>
            </div>
            <button type="button" class="credits-close-btn" onclick="SwHubUI.closeCreditsModal()" title="Close">&times;</button>
          </div>
          <div class="credits-modal-body" id="credits-modal-body"></div>
          <div class="credits-modal-footer">
            <span class="credits-footer-note">Powered by <code>#HUB_META_*</code> header auto-discovery</span>
            <button type="button" class="btn-secondary" onclick="SwHubUI.closeCreditsModal()">Close</button>
          </div>
        </div>
      `;
      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeCreditsModal();
      });
      document.body.appendChild(modal);
    }
  },

  openCreditsModal() {
    const mod = SwHubState.activeModule;
    if (!mod) return;
    this.ensureCreditsControls();

    setTextIfExists('credits-modal-cat', `${mod.category || 'Module'} • v${mod.version || '0.0.0'}`);
    setTextIfExists('credits-modal-title', mod.name || 'Module Info');

    const body = document.getElementById('credits-modal-body');
    const authorHtml  = mod.author  ? `<strong>${escHtml(mod.author)}</strong>` : '<span class="credits-empty">Not specified</span>';
    const updatedHtml = mod.updated ? escHtml(mod.updated) : '<span class="credits-empty">Not specified</span>';
    const creditsHtml = mod.credits ? escHtml(mod.credits) : '<span class="credits-empty">No additional credits listed in header.</span>';

    body.innerHTML = `
      <p class="credits-desc">${escHtml(mod.description || 'No description provided.')}</p>
      <div class="credits-grid">
        <div class="credits-row"><span class="credits-label">Author</span><span class="credits-val">${authorHtml}</span></div>
        <div class="credits-row"><span class="credits-label">Version</span><span class="credits-val mono-cell">v${escHtml(mod.version || '0.0.0')}</span></div>
        <div class="credits-row"><span class="credits-label">Last Updated</span><span class="credits-val">${updatedHtml}</span></div>
        <div class="credits-row"><span class="credits-label">Source File</span><span class="credits-val mono-cell">${escHtml(mod.relativePath || mod.fileName || '')}</span></div>
        <div class="credits-row"><span class="credits-label">THWACK</span><span class="credits-val">${formatMetaLink(mod.thwack, 'url')}</span></div>
        <div class="credits-row"><span class="credits-label">GitHub / URL</span><span class="credits-val">${formatMetaLink(mod.github, 'url')}</span></div>
        <div class="credits-row"><span class="credits-label">Email</span><span class="credits-val">${formatMetaLink(mod.email, 'email')}</span></div>
        <div class="credits-row"><span class="credits-label">Credits</span><span class="credits-val">${creditsHtml}</span></div>
      </div>
      <details class="credits-template-box">
        <summary>Sharing your own module? Optional <code>#HUB_META_*</code> header template</summary>
        <pre class="credits-pre">#HUB_META_NAME: My Custom Module
#HUB_META_CATEGORY: Interfaces
#HUB_META_VERSION: 1.0.0
#HUB_META_DESC: Short description of what this module does.
#HUB_META_AUTHOR: your-handle
#HUB_META_THWACK: https://thwack.solarwinds.com/members/your-handle
#HUB_META_GITHUB: https://github.com/your-user/your-repo
#HUB_META_EMAIL: optional@example.com
#HUB_META_UPDATED: 2026-12-25
#HUB_META_CREDITS: Inspired by the THWACK community.</pre>
      </details>
    `;

    document.getElementById('credits-modal').classList.remove('hidden');
  },

  closeCreditsModal() {
    const modal = document.getElementById('credits-modal');
    if (modal) modal.classList.add('hidden');
  },

  openModule(moduleId) {
    const mod = SwHubState.modules.find(m => m.id === moduleId);
    if (!mod) return;
    SwHubState.activeModule = mod;

    setTextIfExists('mod-stage-cat', mod.category);
    setTextIfExists('mod-stage-title', mod.name);
    setTextIfExists('mod-stage-desc', mod.description || 'No description provided.');
    setTextIfExists('mod-stage-version', `v${mod.version}`);
    setTextIfExists('mod-stage-path', mod.relativePath);
    setTextIfExists('mod-stage-file', mod.fileName);

    this.ensureCreditsControls();

    const isDiscoverIf = (mod.id === 'discover-upinterfaces');
    const isSearchIf   = (mod.id === 'search-interfaces');
    document.getElementById('stage-discover-interfaces').classList.toggle('hidden', !isDiscoverIf);
    document.getElementById('stage-search-interfaces').classList.toggle('hidden', !isSearchIf);
    document.getElementById('stage-generic').classList.toggle('hidden', isDiscoverIf || isSearchIf);

    if (isSearchIf) {
      IfSearchUI.ensureGraphControls();
      IfSearchUI.renderTelemetryColumnPicker();
      IfSearchUI.ensureSchemaLoaded();
    }

    if (!isDiscoverIf && !isSearchIf) {
      const isPreview = /preview/i.test(mod.version || '');
      setTextIfExists('generic-status-tag', isPreview ? 'COMING SOON (PREVIEW)' : 'CLI / CUSTOM MODULE');
      setTextIfExists('generic-file-path', mod.relativePath || '');
      setTextIfExists(
        'generic-banner-title',
        isPreview
          ? `${mod.name} is under construction.`
          : `${mod.name} does not have a custom Web UI stage yet.`
      );
      setTextIfExists(
        'generic-banner-desc',
        mod.description || 'This module is registered via #HUB_META_* headers and is queued for interactive Web UI support.'
      );
    }

    document.querySelectorAll('.sw-view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-module').classList.add('active');

    document.querySelectorAll('.sw-sidebar .nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.moduleId === moduleId);
    });

    this.log(`Opened module stage: [${mod.category}] ${mod.name} (v${mod.version})`);
  },

  // #region 03A. HEALTH & CONNECTION
  renderConnectionUi() {
    const h = SwHubState.health;
    const c = SwHubState.lastConn;

    if (h) {
      const srv = SwHubCloak.maskServer(c?.rawServer || h.orionServer);
      document.getElementById('conn-server').textContent = srv;
      document.getElementById('kpi-server').textContent = srv;

      const rootEl = document.getElementById('sidebar-root-path');
      const displayRoot = SwHubCloak.maskPath(h.hubRoot);
      rootEl.textContent = displayRoot;
      rootEl.title = displayRoot;

      const credText = h.hasSessionCred
        ? 'Session creds active (RAM)'
        : (h.hasVaultedCred ? 'DPAPI vault ready' : 'No vaulted creds found');
      document.getElementById('kpi-cred-status').textContent = credText;
    }

    if (c && c.ok) {
      document.getElementById('conn-mode').textContent = c.effectiveMode;
      document.getElementById('kpi-mode').textContent = `${c.effectiveMode} (${c.configuredMode})`;
      const webName = SwHubCloak.maskWebEngine(c.orionWebServer || 'OK');
      document.getElementById('kpi-web-server').textContent = `Web Engine: ${webName} @ ${c.testedAt}`;
      document.getElementById('kpi-nodes').textContent = Number(c.nodeCount).toLocaleString();
      document.getElementById('kpi-interfaces').textContent = Number(c.interfaceCount).toLocaleString();
    } else if (h) {
      document.getElementById('conn-mode').textContent = h.connectionMode;
      document.getElementById('kpi-mode').textContent = h.connectionMode;
    }
  },

  async loadHealth() {
    const data = await SwHubApi.getJson('/api/health');
    if (!data.ok) return;
    SwHubState.health = data;
    this.renderConnectionUi();
  },

  async testConnection(overrides = null) {
    const dot = document.getElementById('conn-dot');
    dot.className = 'status-dot dot-warn';
    this.log('Testing SWIS connection to Orion...', 'info');

    try {
      const res = await SwHubApi.postJson('/api/connection/test', overrides || {});
      SwHubState.lastConn = res;
      if (res.ok) {
        dot.className = 'status-dot dot-up';
        this.renderConnectionUi();
        this.log(`SWIS Connected: ${res.rawServer} (${res.effectiveMode}) - ${res.nodeCount} nodes, ${res.interfaceCount} interfaces.`, 'ok');

        if (overrides && overrides.server) {
          IfSearchUI.schemaLoaded = false;
          IfSearchUI.valuesCache.clear();
          IfSearchUI.metricCache.clear();
        }
      } else {
        dot.className = 'status-dot dot-down';
        document.getElementById('kpi-web-server').textContent = `Failed @ ${res.testedAt}`;
        this.log(`SWIS Connection Failed: ${res.error}`, 'err');
      }
      return res;
    } catch (err) {
      dot.className = 'status-dot dot-down';
      this.log(`Network error reaching local SW-Hub server: ${err.message}`, 'err');
      return { ok: false, error: err.message };
    }
  },

  openConnModal() {
    const realSrv = SwHubState.lastConn?.rawServer || SwHubState.health?.orionServer || '';
    document.getElementById('input-server').value = SwHubCloak.maskServer(realSrv);
    document.getElementById('input-mode').value = SwHubState.health?.connectionMode || 'Auto';
    document.getElementById('input-user').value = '';
    document.getElementById('input-pass').value = '';
    const fb = document.getElementById('modal-feedback');
    fb.className = 'modal-feedback hidden';
    fb.textContent = '';
    document.getElementById('conn-modal').classList.remove('hidden');
  },

  closeConnModal() {
    document.getElementById('conn-modal').classList.add('hidden');
  },

  async submitConnModal() {
    const fb = document.getElementById('modal-feedback');
    fb.className = 'modal-feedback';
    fb.textContent = 'Testing SWIS connection...';

    let srvInput = document.getElementById('input-server').value.trim();
    if (SwHubCloak.enabled && srvInput === 'orion-demo.example.local') {
      srvInput = SwHubState.lastConn?.rawServer || SwHubState.health?.orionServer || '';
    }

    const payload = {
      server: srvInput,
      mode: document.getElementById('input-mode').value,
      username: document.getElementById('input-user').value.trim(),
      password: document.getElementById('input-pass').value
    };

    const res = await this.testConnection(payload);
    if (res.ok) {
      fb.className = 'modal-feedback ok';
      fb.textContent = SwHubCloak.maskFreeText(res.message);
      await this.loadHealth();
      setTimeout(() => this.closeConnModal(), 650);
    } else {
      fb.className = 'modal-feedback err';
      fb.textContent = SwHubCloak.maskFreeText(res.error || 'Connection failed.');
    }
  },
  // #endregion 03A. HEALTH & CONNECTION

  // #region 03B. MODULES & LOGS
  async loadModules() {
    const data = await SwHubApi.getJson('/api/modules');
    if (!data.ok) return;

    SwHubState.modules = asArray(data.modules);
    document.getElementById('sidebar-mod-count').textContent = SwHubState.modules.length;
    document.getElementById('kpi-modules').textContent = SwHubState.modules.length;

    const sidebarEl = document.getElementById('sidebar-modules');
    const gridEl = document.getElementById('module-card-grid');

    if (SwHubState.modules.length === 0) {
      sidebarEl.innerHTML = '<div class="sidebar-empty">No modules found.</div>';
      gridEl.innerHTML = '<div class="empty-state">No modules with <code>#HUB_META_NAME:</code> found in <code>modules/</code>.</div>';
      return;
    }

    const grouped = {};
    SwHubState.modules.forEach(m => {
      grouped[m.category] = grouped[m.category] || [];
      grouped[m.category].push(m);
    });

    sidebarEl.innerHTML = Object.keys(grouped).sort().map(cat => {
      const buttons = grouped[cat].map(m => {
        const isPreview = /preview/i.test(m.version || '');
        const badgeHtml = isPreview
          ? '<span class="nav-badge nav-badge-preview">SOON</span>'
          : `<span class="nav-badge">v${escHtml(m.version)}</span>`;
        return `
          <button class="nav-item" data-module-id="${escHtml(m.id)}" onclick="SwHubUI.openModule('${escHtml(m.id)}')">
            <span class="nav-label">${escHtml(m.name)}</span>
            ${badgeHtml}
          </button>`;
      }).join('');
      return `<div class="sidebar-cat-label">${escHtml(cat)}</div>${buttons}`;
    }).join('');

    gridEl.innerHTML = SwHubState.modules.map(m => {
      const isPreview = /preview/i.test(m.version || '');
      const cardTag = isPreview
        ? '<span class="sw-tag sw-tag-neutral">COMING SOON</span>'
        : `<span class="sw-tag sw-tag-blue">v${escHtml(m.version)}</span>`;
      const authorMeta = m.author ? `<span class="module-card-author">by ${escHtml(m.author)}</span>` : '';
      return `
        <div class="module-card" onclick="SwHubUI.openModule('${escHtml(m.id)}')">
          <div class="module-card-top">
            <span class="module-card-title">${escHtml(m.name)}</span>
            ${cardTag}
          </div>
          <div class="module-card-desc">${escHtml(m.description || 'No description provided.')}</div>
          <div class="module-card-meta">
            <span>${escHtml(m.category)} ${authorMeta}</span>
            <span>${escHtml(m.fileName)}</span>
          </div>
        </div>`;
    }).join('');

    this.log(`Scanned modules/: ${SwHubState.modules.length} module(s) registered.`, 'ok');
  },

  async loadNodeLookups() {
    try {
      const data = await SwHubApi.getJson('/api/lookups/nodes');
      if (!data.ok) return;
      const vList = document.getElementById('hub-vendors-list');
      const mList = document.getElementById('hub-machinetypes-list');
      if (vList) vList.innerHTML = asArray(data.vendors).map(v => `<option value="${escHtml(v)}"></option>`).join('');
      if (mList) mList.innerHTML = asArray(data.machineTypes).map(m => `<option value="${escHtml(m)}"></option>`).join('');
      this.log(`Loaded live lookups: ${asArray(data.vendors).length} vendors, ${asArray(data.machineTypes).length} machine types.`, 'ok');
    } catch (err) {
      this.log(`Node lookups load skipped: ${err.message}`, 'warn');
    }
  },

  async loadLogs() {
    const data = await SwHubApi.getJson('/api/logs');
    if (!data.ok) return;

    SwHubState.logs = asArray(data.logs);
    document.getElementById('sidebar-log-count').textContent = SwHubState.logs.length;

    const listEl = document.getElementById('log-file-list');
    if (SwHubState.logs.length === 0) {
      listEl.innerHTML = '<div class="empty-state">No log files in logs/ yet.</div>';
      return;
    }

    listEl.innerHTML = SwHubState.logs.map(l => `
      <div class="log-item" data-log="${escHtml(l.name)}" onclick="SwHubUI.viewLog('${escHtml(l.name)}', this)">
        <div class="log-item-name">${escHtml(l.name)}</div>
        <div class="log-item-meta">${escHtml(l.modified)} &bull; ${escHtml(l.sizeKB)} KB</div>
      </div>`).join('');
  },

  rerenderLogViewer() {
    const pre = document.getElementById('log-viewer-content');
    if (!pre || SwHubState.lastLogLines.length === 0) return;
    pre.innerHTML = SwHubState.lastLogLines.map(line => {
      const displayLine = SwHubCloak.enabled ? SwHubCloak.maskFreeText(line) : line;
      const safe = escHtml(displayLine);
      if (line.includes('[SUCCESS]')) return `<span class="log-line-success">${safe}</span>`;
      if (line.includes('[WARN]'))    return `<span class="log-line-warn">${safe}</span>`;
      if (line.includes('[ERROR]'))   return `<span class="log-line-error">${safe}</span>`;
      return safe;
    }).join('\n') || '(Empty log file)';
  },

  async viewLog(fileName, el) {
    document.querySelectorAll('.log-item').forEach(i => i.classList.remove('active'));
    if (el) el.classList.add('active');

    document.getElementById('log-viewer-title').textContent = fileName;
    const pre = document.getElementById('log-viewer-content');
    pre.textContent = 'Loading log...';

    const data = await SwHubApi.getJson(`/api/logs?file=${encodeURIComponent(fileName)}`);
    if (!data.ok) {
      SwHubState.lastLogLines = [];
      pre.textContent = data.error || 'Failed to read log.';
      return;
    }

    SwHubState.lastLogLines = asArray(data.lines);
    this.rerenderLogViewer();
  },
  // #endregion 03B. MODULES & LOGS

  async refreshAll() {
    await this.loadHealth();
    await Promise.all([this.loadModules(), this.loadLogs()]);
  },

  async shutdownServer() {
    if (!confirm('Stop the local SW-Hub PowerShell web server?')) return;
    try {
      await SwHubApi.postJson('/api/shutdown');
      document.getElementById('conn-dot').className = 'status-dot dot-down';
      this.log('SW-Hub web server stopped cleanly.', 'warn');
    } catch (_) {
      this.log('Server connection closed.', 'warn');
    }
  }
};
// #endregion 03. CORE HUB UI CONTROLLER

// #region 04A. MODULE CONTROLLER - INTERFACE DISCOVERY (M2)
const DiscoverUI = {
  rows: [],
  visibleRows: [],
  selectedKeys: new Set(),
  lastClickedIdx: null,
  sortField: 'Node',
  sortAsc: true,

  clearFilters() {
    ['disc-caption', 'disc-vendor', 'disc-model', 'disc-firmware', 'disc-table-filter'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.value = '';
        delete el.dataset.realVal;
        delete el.dataset.cloakedDisplay;
      }
    });
    this.rows = [];
    this.selectedKeys.clear();
    this.lastClickedIdx = null;
    document.getElementById('disc-scan-meta').innerHTML = 'Enter at least one filter (use <code>%</code> as wildcard) and click Run Dry-Run Discovery.';
    this.renderTable();
  },

  async receiveNodesHandoff(nodeNames, autoScan = true) {
    const unique = Array.from(new Set(nodeNames.filter(Boolean)));
    if (unique.length === 0) return;

    const expr = unique.map(n => `^${n}$`).join(' OR ');

    ['disc-vendor', 'disc-model', 'disc-firmware', 'disc-table-filter'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const capEl = document.getElementById('disc-caption');
    if (capEl) {
      if (SwHubCloak.enabled) {
        const maskedExpr = unique.map(n => `^${SwHubCloak.maskNode(n)}$`).join(' OR ');
        capEl.dataset.realVal = expr;
        capEl.dataset.cloakedDisplay = maskedExpr;
        capEl.value = maskedExpr;
      } else {
        capEl.value = expr;
      }
    }

    SwHubUI.openModule('discover-upinterfaces');
    SwHubUI.log(`Handoff received from Interface Explorer: ${unique.length} unique node(s) loaded into Discovery.`, 'ok');

    if (autoScan) {
      await this.runScan();
    }
  },

  async runScan() {
    const payload = {
      captionLike:  SwHubCloak.getInputRealValue('disc-caption').trim(),
      vendor:       document.getElementById('disc-vendor').value.trim(),
      modelLike:    document.getElementById('disc-model').value.trim(),
      firmwareLike: document.getElementById('disc-firmware').value.trim()
    };

    const btn  = document.getElementById('btn-disc-scan');
    const meta = document.getElementById('disc-scan-meta');
    btn.disabled = true;
    btn.textContent = 'Scanning Orion...';
    meta.textContent = 'Running SNMP discovery via Orion (Dry-Run)...';
    SwHubUI.log(`Running Dry-Run interface discovery (${JSON.stringify(payload)})...`);

    try {
      const data = await SwHubApi.postJson('/api/modules/discover-interfaces/scan', payload);
      if (!data.ok) {
        meta.textContent = `Scan error: ${SwHubCloak.maskFreeText(data.error)}`;
        SwHubUI.log(`Discovery scan failed: ${data.error}`, 'err');
        return;
      }

      this.rows = asArray(data.results);
      this.selectedKeys.clear();
      this.lastClickedIdx = null;

      const srvName = SwHubCloak.maskServer(data.server);
      meta.textContent = `Scanned ${data.nodeCount} node(s) on ${srvName} in ${(data.elapsedMs / 1000).toFixed(1)}s - found ${this.rows.length} new Up/Up interface(s) with descriptions.`;
      SwHubUI.log(`Dry-Run complete: ${this.rows.length} interface(s) across ${data.nodeCount} node(s).`, 'ok');
      this.renderTable();
      SwHubUI.loadLogs();
    } catch (err) {
      meta.textContent = `Network error: ${err.message}`;
      SwHubUI.log(`Discovery request failed: ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Run Dry-Run Discovery';
    }
  },

  sortBy(field) {
    if (this.sortField === field) {
      this.sortAsc = !this.sortAsc;
    } else {
      this.sortField = field;
      this.sortAsc = true;
    }
    this.renderTable();
  },

  getFilteredAndSorted() {
    const q = (document.getElementById('disc-table-filter').value || '').trim().toLowerCase();
    let list = this.rows.filter(r => {
      if (!q) return true;
      const node = SwHubCloak.maskNode(r.Node);
      const ip   = SwHubCloak.maskIp(r.IPAddress);
      const cap  = SwHubCloak.maskInterfaceCaption(r.Caption);
      return (
        String(node).toLowerCase().includes(q) ||
        String(ip).toLowerCase().includes(q) ||
        String(r.Vendor || '').toLowerCase().includes(q) ||
        String(cap).toLowerCase().includes(q) ||
        String(r.ifIndex || '').includes(q) ||
        String(r.Status || '').toLowerCase().includes(q)
      );
    });

    const f = this.sortField;
    const dir = this.sortAsc ? 1 : -1;
    list.sort((a, b) => {
      const av = a[f] ?? '';
      const bv = b[f] ?? '';
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
    return list;
  },

  renderTable() {
    this.visibleRows = this.getFilteredAndSorted();
    const tbody = document.getElementById('disc-tbody');

    document.querySelectorAll('#disc-table th.sortable').forEach(th => {
      th.classList.remove('sort-asc', 'sort-desc');
      if (th.dataset.sort === this.sortField) {
        th.classList.add(this.sortAsc ? 'sort-asc' : 'sort-desc');
      }
    });

    document.getElementById('disc-count-badge').textContent = `${this.visibleRows.length} / ${this.rows.length} shown`;
    this.updateSelectionBadges();

    if (this.visibleRows.length === 0) {
      const msg = this.rows.length === 0
        ? 'No unmonitored Up/Up interfaces with descriptions found.'
        : 'No rows match the current table filter.';
      tbody.innerHTML = `<tr><td colspan="8" class="empty-state">${msg}</td></tr>`;
      document.getElementById('disc-master-check').checked = false;
      return;
    }

    tbody.innerHTML = '';
    let selectableVisible = 0;
    let selectedVisible = 0;

    this.visibleRows.forEach((r, idx) => {
      const isAdded = (r.Status === 'ADDED');
      const isSel   = !isAdded && this.selectedKeys.has(r.Key);
      if (!isAdded) {
        selectableVisible++;
        if (isSel) selectedVisible++;
      }

      const tr = document.createElement('tr');
      if (isAdded) tr.classList.add('row-added');
      else if (r.Status === 'FAILED') tr.classList.add('row-failed');
      else if (isSel) tr.classList.add('row-selected');

      const pillClass   = isAdded ? 'pill-added' : (r.Status === 'FAILED' ? 'pill-failed' : 'pill-dry');
      const statusTitle = r.Message ? ` title="${escHtml(SwHubCloak.maskFreeText(r.Message))}"` : '';
      const dispNode    = SwHubCloak.maskNode(r.Node);
      const dispIp      = SwHubCloak.maskIp(r.IPAddress);
      const dispCap     = SwHubCloak.maskInterfaceCaption(r.Caption);

      tr.innerHTML = `
        <td class="col-check">
          <input type="checkbox" class="row-check" ${isSel ? 'checked' : ''} ${isAdded ? 'disabled' : ''} />
        </td>
        <td><span class="sw-pill ${pillClass}"${statusTitle}>${escHtml(r.Status || 'DRY-RUN')}</span></td>
        <td><strong>${escHtml(dispNode)}</strong></td>
        <td class="mono-cell">${escHtml(dispIp)}</td>
        <td>${escHtml(r.Vendor)}</td>
        <td class="mono-cell">${escHtml(r.ifIndex)}</td>
        <td class="caption-cell">${escHtml(dispCap)}</td>
        <td><span class="sw-pill pill-up">Up / Up</span></td>
      `;

      if (!isAdded) {
        tr.addEventListener('click', (e) => this.handleRowClick(e, idx));
      }
      tbody.appendChild(tr);
    });

    document.getElementById('disc-master-check').checked = (selectableVisible > 0 && selectedVisible === selectableVisible);
  },

  handleRowClick(e, idx) {
    const row = this.visibleRows[idx];
    if (!row || row.Status === 'ADDED') return;

    const isCheckbox = (e.target.type === 'checkbox');
    const targetState = isCheckbox ? e.target.checked : !this.selectedKeys.has(row.Key);

    if (e.shiftKey && this.lastClickedIdx !== null) {
      const start = Math.min(this.lastClickedIdx, idx);
      const end   = Math.max(this.lastClickedIdx, idx);
      for (let i = start; i <= end; i++) {
        const r = this.visibleRows[i];
        if (r && r.Status !== 'ADDED') {
          if (targetState) this.selectedKeys.add(r.Key);
          else this.selectedKeys.delete(r.Key);
        }
      }
    } else {
      if (targetState) this.selectedKeys.add(row.Key);
      else this.selectedKeys.delete(row.Key);
    }

    this.lastClickedIdx = idx;
    this.renderTable();
  },

  selectAllVisible() {
    this.visibleRows.forEach(r => {
      if (r.Status !== 'ADDED') this.selectedKeys.add(r.Key);
    });
    this.renderTable();
  },

  deselectAllVisible() {
    this.visibleRows.forEach(r => this.selectedKeys.delete(r.Key));
    this.renderTable();
  },

  toggleMasterCheck(el) {
    if (el.checked) this.selectAllVisible();
    else this.deselectAllVisible();
  },

  updateSelectionBadges() {
    const count = this.selectedKeys.size;
    document.getElementById('disc-selected-badge').textContent = `${count} selected`;
    const btn = document.getElementById('btn-disc-commit');
    if (SwHubCloak.enabled) {
      btn.disabled = true;
      btn.textContent = `Commit Locked (Cloak Mode)`;
    } else {
      btn.disabled = (count === 0);
      btn.textContent = `Commit Selected (${count})`;
    }
  },

  async commitSelected() {
    if (SwHubCloak.enabled) {
      alert('Live commits are locked while Cloak / Demo Mode is active.');
      return;
    }

    const selectedRows = this.rows.filter(r => this.selectedKeys.has(r.Key) && r.Status !== 'ADDED');
    if (selectedRows.length === 0) return;

    const targetServer = SwHubState.lastConn?.rawServer || SwHubState.health?.orionServer || 'Orion';
    const nodeTotal = new Set(selectedRows.map(r => r.NodeID)).size;

    const ok = confirm(
      `COMMIT ${selectedRows.length} interface(s) across ${nodeTotal} node(s) to "${targetServer}"?\n\n` +
      `Orion will add these interfaces with default pollers.`
    );
    if (!ok) return;

    const btn  = document.getElementById('btn-disc-commit');
    const meta = document.getElementById('disc-scan-meta');
    btn.disabled = true;
    btn.textContent = 'Committing...';
    SwHubUI.log(`Committing ${selectedRows.length} selected interface(s) to ${targetServer}...`, 'warn');

    try {
      const payload = {
        selected: selectedRows.map(r => ({
          nodeId: r.NodeID,
          ifIndex: r.ifIndex,
          node: r.Node,
          caption: r.Caption
        }))
      };

      const data = await SwHubApi.postJson('/api/modules/discover-interfaces/commit', payload);
      if (!data.ok) {
        SwHubUI.log(`Commit failed: ${data.error}`, 'err');
        alert(`Commit failed: ${data.error}`);
        return;
      }

      const resultByKey = new Map(asArray(data.results).map(r => [r.Key, r]));
      this.rows.forEach(r => {
        if (resultByKey.has(r.Key)) {
          const updated = resultByKey.get(r.Key);
          r.Status  = updated.Status;
          r.Message = updated.Message;
          if (r.Status === 'ADDED') this.selectedKeys.delete(r.Key);
        }
      });

      meta.textContent = `Commit finished on ${data.server} in ${(data.elapsedMs / 1000).toFixed(1)}s - Added: ${data.addedCount}, Failed: ${data.failedCount}.`;
      SwHubUI.log(`Commit complete: ${data.addedCount} added, ${data.failedCount} failed.`, data.failedCount > 0 ? 'warn' : 'ok');

      this.renderTable();
      SwHubUI.loadLogs();
      SwHubUI.testConnection();
    } catch (err) {
      SwHubUI.log(`Commit network error: ${err.message}`, 'err');
    } finally {
      this.updateSelectionBadges();
    }
  }
};
// #endregion 04A. MODULE CONTROLLER - INTERFACE DISCOVERY (M2)

// #region 04B. MODULE CONTROLLER - INTERFACE EXPLORER, TELEMETRY & GRAPHING (M3A+)
const TELEMETRY_COLUMN_DEFS = [
  { key: 'Inbps',          label: 'Rx (Live)',     type: 'bits',  defaultOn: true },
  { key: 'Outbps',         label: 'Tx (Live)',     type: 'bits',  defaultOn: true },
  { key: 'InPercentUtil',  label: 'Rx Util %',     type: 'pct',   defaultOn: true },
  { key: 'OutPercentUtil', label: 'Tx Util %',     type: 'pct',   defaultOn: true },
  { key: 'StatCollection', label: 'Poll',          type: 'poll',  defaultOn: true },
  { key: 'ErrorsThisHour', label: 'Err (1h)',      type: 'warn0', defaultOn: false },
  { key: 'ErrorsToday',    label: 'Err (Today)',   type: 'warn0', defaultOn: false },
  { key: 'DiscardsToday',  label: 'Disc (Today)',  type: 'warn0', defaultOn: false },
  { key: 'InBandwidth',    label: 'Speed',         type: 'bits',  defaultOn: false },
  { key: 'TypeDescription',label: 'Type',          type: 'text',  defaultOn: false }
];

const IfSearchUI = {
  schema: [],
  schemaLoaded: false,
  valuesCache: new Map(),
  cpFilters: [],
  selectedCpCols: new Set(),
  selectedTelemetryCols: new Set(TELEMETRY_COLUMN_DEFS.filter(c => c.defaultOn).map(c => c.key)),
  rows: [],
  visibleRows: [],
  includedCpFields: [],
  sortField: 'Node',
  sortAsc: true,

  // Graphing & cross-module state
  selectedIfIds: new Set(),
  lastClickedIdx: null,
  expandedIfIds: new Set(),
  gridOpen: false,
  graphMinutes: 4320,
  graphMetric: 'bandwidth',
  graphFitMode: 'auto',
  hideFlatlinedGraphs: false,
  metricCache: new Map(),

  ensureGraphControls() {
    if (document.getElementById('ifs-graph-toolbar')) return;
    const thead = document.getElementById('ifs-thead');
    const tableWrap = thead ? thead.closest('.table-wrap') || thead.closest('table') : null;
    if (!tableWrap) return;

    const bar = document.createElement('div');
    bar.id = 'ifs-graph-toolbar';
    bar.className = 'ifs-graph-toolbar';
    bar.innerHTML = `
      <div class="ifs-graph-bar-group">
        <button type="button" id="btn-ifs-graph-selected" class="btn-primary" disabled onclick="IfSearchUI.openGraphGrid()">
          Graph Selected (0)
        </button>
        <button type="button" id="btn-ifs-send-disc" class="btn-handoff" disabled onclick="IfSearchUI.sendSelectedNodesToDiscovery()" title="Jump to Interface Discovery with the unique nodes from your selected rows pre-populated">
          Send to Discovery (0 nodes)
        </button>
        <button type="button" id="btn-ifs-clear-sel" class="btn-secondary" onclick="IfSearchUI.clearGraphSelection()">
          Clear Selection
        </button>
      </div>
      <div class="ifs-graph-bar-group">
        <label class="ifs-graph-label">Metric:
          <select id="ifs-graph-metric" class="ifs-graph-select" onchange="IfSearchUI.onGraphOptionsChange()">
            <option value="bandwidth" selected>Bandwidth (bps)</option>
            <option value="utilization">Utilization %</option>
            <option value="errors">Errors</option>
            <option value="discards">Discards</option>
            <option value="packets">Packets</option>
          </select>
        </label>
        <label class="ifs-graph-label">Timeframe:
          <select id="ifs-graph-minutes" class="ifs-graph-select" onchange="IfSearchUI.onGraphOptionsChange()">
            <option value="60">1 Hour</option>
            <option value="360">6 Hours</option>
            <option value="1440">24 Hours</option>
            <option value="4320" selected>3 Days (Default)</option>
            <option value="10080">7 Days</option>
            <option value="20160">14 Days</option>
            <option value="43200">30 Days</option>
          </select>
        </label>
        <label class="ifs-graph-label" title="Aligns chart buckets with each interface's StatCollection polling interval to prevent disconnected dots.">Polling Fit:
          <select id="ifs-graph-fit" class="ifs-graph-select" onchange="IfSearchUI.onGraphFitChange()">
            <option value="auto" selected>Auto-Fit (Polling-Aware)</option>
            <option value="raw">Raw (Connect All)</option>
            <option value="5">5-Min Buckets</option>
            <option value="15">15-Min Buckets</option>
            <option value="30">30-Min Buckets</option>
            <option value="60">1-Hour Buckets</option>
          </select>
        </label>
        <label class="ifs-inline-toggle" title="In Graph Grid, hide interfaces whose peak traffic over the selected timeframe is under 1 Kbps (or zero for errors/discards/packets)">
          <input type="checkbox" id="ifs-hide-flatlined" onchange="IfSearchUI.onHideFlatlinedChange(this)" />
          <span>Hide Flatlined</span>
        </label>
      </div>
    `;

    const gridPanel = document.createElement('div');
    gridPanel.id = 'ifs-graph-grid-panel';
    gridPanel.className = 'ifs-graph-grid-panel hidden';
    gridPanel.innerHTML = `
      <div class="ifs-grid-header">
        <div>
          <strong id="ifs-grid-title">Multi-Interface Graph Grid</strong>
          <span class="ifs-grid-sub" id="ifs-grid-sub"></span>
        </div>
        <button type="button" class="btn-secondary" onclick="IfSearchUI.closeGraphGrid()">Close Graph Grid</button>
      </div>
      <div id="ifs-grid-combined"></div>
      <div id="ifs-grid-cards" class="ifs-grid-cards"></div>
    `;

    tableWrap.parentNode.insertBefore(bar, tableWrap);
    tableWrap.parentNode.insertBefore(gridPanel, tableWrap);
  },

  renderTelemetryColumnPicker() {
    const grid = document.getElementById('ifs-tel-col-grid');
    if (!grid) return;
    setTextIfExists('ifs-tel-col-count', this.selectedTelemetryCols.size);
    grid.innerHTML = TELEMETRY_COLUMN_DEFS.map(c => {
      const checked = this.selectedTelemetryCols.has(c.key) ? 'checked' : '';
      return `
        <label class="cp-col-item">
          <input type="checkbox" value="${escHtml(c.key)}" ${checked} onchange="IfSearchUI.toggleTelemetryCol(this)" />
          <span>${escHtml(c.label)}</span>
        </label>`;
    }).join('');
  },

  toggleTelemetryCol(el) {
    if (el.checked) this.selectedTelemetryCols.add(el.value);
    else this.selectedTelemetryCols.delete(el.value);
    setTextIfExists('ifs-tel-col-count', this.selectedTelemetryCols.size);
    this.renderTable();
  },

  selectAllTelemetryCols() {
    TELEMETRY_COLUMN_DEFS.forEach(c => this.selectedTelemetryCols.add(c.key));
    this.renderTelemetryColumnPicker();
    this.renderTable();
  },

  resetDefaultTelemetryCols() {
    this.selectedTelemetryCols = new Set(TELEMETRY_COLUMN_DEFS.filter(c => c.defaultOn).map(c => c.key));
    this.renderTelemetryColumnPicker();
    this.renderTable();
  },

  clearTelemetryCols() {
    this.selectedTelemetryCols.clear();
    this.renderTelemetryColumnPicker();
    this.renderTable();
  },

  async ensureSchemaLoaded() {
    if (!this.schemaLoaded) {
      await this.loadSchema(false);
    }
  },

  async loadSchema(force = false) {
    if (force) this.valuesCache.clear();
    const badge = document.getElementById('ifsearch-schema-badge');
    badge.textContent = 'Loading CPs...';
    SwHubUI.log('Loading live Interface Custom Property schema from Orion...');

    try {
      const data = await SwHubApi.getJson('/api/cp/schema?entity=Interfaces');
      if (!data.ok) {
        badge.textContent = 'Schema error';
        SwHubUI.log(`Failed to load Interface CP schema: ${data.error}`, 'err');
        return;
      }

      this.schema = asArray(data.fields);
      this.schemaLoaded = true;
      badge.textContent = `${this.schema.length} Interface CPs loaded`;

      const sel = document.getElementById('ifs-cp-field');
      sel.innerHTML = '<option value="">-- Select Interface CP --</option>' +
        this.schema.map(cp => {
          const tag = cp.IsRestricted ? ' [Dropdown]' : '';
          return `<option value="${escHtml(cp.Field)}">${escHtml(cp.Field)} (${escHtml(cp.DataType)}${tag})</option>`;
        }).join('');

      if (this.selectedCpCols.size === 0) {
        this.schema.slice(0, 4).forEach(cp => this.selectedCpCols.add(cp.Field));
      }

      this.renderCpColumnPicker();
      SwHubUI.log(`Loaded ${this.schema.length} Interface Custom Properties from ${data.server}.`, 'ok');
    } catch (err) {
      badge.textContent = 'Schema error';
      SwHubUI.log(`CP schema network error: ${err.message}`, 'err');
    }
  },

  renderCpColumnPicker() {
    const grid = document.getElementById('ifs-cp-col-grid');
    document.getElementById('ifs-col-count').textContent = this.selectedCpCols.size;

    if (this.schema.length === 0) {
      grid.innerHTML = '<div class="empty-state">No Interface Custom Properties found in Orion.</div>';
      return;
    }

    grid.innerHTML = this.schema.map(cp => {
      const checked = this.selectedCpCols.has(cp.Field) ? 'checked' : '';
      return `
        <label class="cp-col-item" title="${escHtml(cp.Description || cp.DataType)}">
          <input type="checkbox" value="${escHtml(cp.Field)}" ${checked} onchange="IfSearchUI.toggleCpCol(this)" />
          <span>${escHtml(cp.Field)}</span>
        </label>`;
    }).join('');
  },

  toggleCpCol(el) {
    if (el.checked) this.selectedCpCols.add(el.value);
    else this.selectedCpCols.delete(el.value);
    document.getElementById('ifs-col-count').textContent = this.selectedCpCols.size;
  },

  selectAllCpCols() {
    this.schema.forEach(cp => this.selectedCpCols.add(cp.Field));
    this.renderCpColumnPicker();
  },

  clearCpCols() {
    this.selectedCpCols.clear();
    this.renderCpColumnPicker();
  },

  async onCpFieldChange() {
    const field = document.getElementById('ifs-cp-field').value;
    const hint  = document.getElementById('ifs-cp-hint');
    const dl    = document.getElementById('ifs-cp-datalist');
    dl.innerHTML = '';

    if (!field) {
      hint.textContent = 'Select an Interface Custom Property to see its data type and live value suggestions.';
      return;
    }

    const def = this.schema.find(c => c.Field === field);
    hint.textContent = `Loading live values for ${field}...`;

    try {
      let valData = this.valuesCache.get(field);
      if (!valData) {
        valData = await SwHubApi.getJson(`/api/cp/values?entity=Interfaces&field=${encodeURIComponent(field)}`);
        if (valData.ok) this.valuesCache.set(field, valData);
      }

      if (valData && valData.ok) {
        const vals = asArray(valData.values);
        dl.innerHTML = vals.map(v => `<option value="${escHtml(v)}"></option>`).join('');
        const descPart = def?.Description ? ` | ${def.Description}` : '';
        hint.textContent = `${field} (${def?.DataType || 'text'}) - ${vals.length} suggestion(s) loaded (${valData.configuredCount} configured, ${valData.liveDistinctCount} live in Orion)${descPart}`;
      } else {
        hint.textContent = `Could not load values for ${field}: ${valData?.error || 'Unknown error'}`;
      }
    } catch (err) {
      hint.textContent = `Error loading values for ${field}: ${err.message}`;
    }
  },

  onCpOpChange() {
    const op = document.getElementById('ifs-cp-op').value;
    const valInput = document.getElementById('ifs-cp-val');
    const noVal = (op === 'BLANK' || op === 'NOT_BLANK');
    valInput.disabled = noVal;
    if (noVal) valInput.value = '';
  },

  addCpFilter() {
    const field = document.getElementById('ifs-cp-field').value;
    const op    = document.getElementById('ifs-cp-op').value;
    const val   = SwHubCloak.getInputRealValue('ifs-cp-val').trim();

    if (!field) {
      alert('Select an Interface Custom Property first.');
      return;
    }
    if ((op === 'LIKE' || op === 'EQ') && !val) {
      alert('Enter or select a value for this Custom Property filter (or choose Is Blank / Is Not Blank).');
      return;
    }

    this.cpFilters.push({ Field: field, Operator: op, Value: val });
    this.selectedCpCols.add(field);
    this.renderCpColumnPicker();
    this.renderCpChips();
    const valEl = document.getElementById('ifs-cp-val');
    valEl.value = '';
    delete valEl.dataset.realVal;
    delete valEl.dataset.cloakedDisplay;
  },

  removeCpFilter(idx) {
    this.cpFilters.splice(idx, 1);
    this.renderCpChips();
  },

  renderCpChips() {
    setTextIfExists('ifs-cp-filter-count', this.cpFilters.length);
    const container = document.getElementById('ifs-cp-chips');
    if (this.cpFilters.length === 0) {
      container.innerHTML = '';
      return;
    }

    container.innerHTML = this.cpFilters.map((f, idx) => {
      const dispVal = SwHubCloak.maskCpValue(f.Value);
      const label = (f.Operator === 'BLANK')
        ? `${f.Field} IS BLANK`
        : (f.Operator === 'NOT_BLANK')
          ? `${f.Field} IS NOT BLANK`
          : `${f.Field} ${f.Operator} "${dispVal}"`;
      return `
        <span class="cp-chip">
          <span>${escHtml(label)}</span>
          <button onclick="IfSearchUI.removeCpFilter(${idx})" title="Remove filter">&times;</button>
        </span>`;
    }).join('');
  },

  clearAll() {
    ['ifs-node', 'ifs-caption', 'ifs-vendor', 'ifs-cp-val', 'ifs-table-filter'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.value = '';
        delete el.dataset.realVal;
        delete el.dataset.cloakedDisplay;
      }
    });
    document.getElementById('ifs-status').value = '';
    const hideIdleEl = document.getElementById('ifs-hide-idle');
    if (hideIdleEl) hideIdleEl.checked = false;
    this.cpFilters = [];
    this.rows = [];
    this.selectedIfIds.clear();
    this.expandedIfIds.clear();
    this.closeGraphGrid();
    this.renderCpChips();
    document.getElementById('ifs-status-meta').textContent = 'Filters cleared.';
    this.renderTable();
  },

  async runSearch() {
    this.ensureGraphControls();
    const btn  = document.getElementById('btn-ifs-search');
    const meta = document.getElementById('ifs-status-meta');
    btn.disabled = true;
    btn.textContent = 'Querying Orion...';
    meta.textContent = 'Querying Orion.NPM.Interfaces with live telemetry & Custom Properties...';

    const hideIdle = document.getElementById('ifs-hide-idle')?.checked || false;

    const payload = {
      nodeCaptionLike:      SwHubCloak.getInputRealValue('ifs-node').trim(),
      interfaceCaptionLike: SwHubCloak.getInputRealValue('ifs-caption').trim(),
      vendor:               document.getElementById('ifs-vendor').value.trim(),
      statusFilter:         document.getElementById('ifs-status').value,
      minLiveBps:           hideIdle ? 1000 : 0,
      maxRows:              Number(document.getElementById('ifs-max').value) || 250,
      cpFilters:            this.cpFilters,
      includeCpFields:      Array.from(this.selectedCpCols)
    };

    try {
      const data = await SwHubApi.postJson('/api/modules/search-interfaces/query', payload);
      if (!data.ok) {
        meta.textContent = `Search error: ${SwHubCloak.maskFreeText(data.error)}`;
        SwHubUI.log(`Interface search failed: ${data.error}`, 'err');
        return;
      }

      this.rows = asArray(data.results);
      this.includedCpFields = asArray(data.includedCpFields);
      this.selectedIfIds.clear();
      this.expandedIfIds.clear();
      this.lastClickedIdx = null;
      this.closeGraphGrid();

      const srvName  = SwHubCloak.maskServer(data.server);
      const idleNote = hideIdle ? ' (idle < 1 Kbps hidden)' : '';
      meta.textContent = `Returned ${this.rows.length} interface(s) from ${srvName} in ${(data.elapsedMs / 1000).toFixed(2)}s${idleNote}.`;
      SwHubUI.log(`Interface Explorer returned ${this.rows.length} row(s) with ${this.includedCpFields.length} CP column(s).`, 'ok');
      this.renderTable();
    } catch (err) {
      meta.textContent = `Network error: ${err.message}`;
      SwHubUI.log(`Interface search network error: ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Search Interfaces';
    }
  },

  sortBy(field) {
    if (this.sortField === field) this.sortAsc = !this.sortAsc;
    else { this.sortField = field; this.sortAsc = true; }
    this.renderTable();
  },

  getCellValue(row, field) {
    if (field.startsWith('CP:')) {
      const cpName = field.slice(3);
      return row.CustomProps ? (row.CustomProps[cpName] ?? '') : '';
    }
    return row[field] ?? '';
  },

  getDisplayCellValue(row, field) {
    const raw = this.getCellValue(row, field);
    if (!SwHubCloak.enabled) return raw;
    if (field === 'Node')      return SwHubCloak.maskNode(raw);
    if (field === 'IPAddress') return SwHubCloak.maskIp(raw);
    if (field === 'Caption')   return SwHubCloak.maskInterfaceCaption(raw);
    if (field.startsWith('CP:')) return SwHubCloak.maskCpValue(raw);
    return raw;
  },

  getSelectedUniqueNodes() {
    const nodes = new Set();
    for (const r of this.rows) {
      if (this.selectedIfIds.has(Number(r.InterfaceID)) && r.Node) {
        nodes.add(r.Node);
      }
    }
    return Array.from(nodes);
  },

  updateGraphSelectionBadge() {
    const graphBtn   = document.getElementById('btn-ifs-graph-selected');
    const handoffBtn = document.getElementById('btn-ifs-send-disc');
    const count      = this.selectedIfIds.size;

    if (graphBtn) {
      graphBtn.disabled = (count === 0);
      graphBtn.textContent = `Graph Selected (${count})`;
    }
    if (handoffBtn) {
      const uniqueNodes = this.getSelectedUniqueNodes();
      handoffBtn.disabled = (uniqueNodes.length === 0);
      handoffBtn.textContent = `Send to Discovery (${uniqueNodes.length} node${uniqueNodes.length === 1 ? '' : 's'})`;
    }
  },

  async sendSelectedNodesToDiscovery() {
    const nodes = this.getSelectedUniqueNodes();
    if (nodes.length === 0) return;
    await DiscoverUI.receiveNodesHandoff(nodes, true);
  },

  clearGraphSelection() {
    this.selectedIfIds.clear();
    this.lastClickedIdx = null;
    this.renderTable();
  },

  toggleMasterGraphCheck(el) {
    if (el.checked) {
      this.visibleRows.slice(0, 25).forEach(r => this.selectedIfIds.add(Number(r.InterfaceID)));
    } else {
      this.visibleRows.forEach(r => this.selectedIfIds.delete(Number(r.InterfaceID)));
    }
    this.renderTable();
  },

  handleCheckClick(e, idx, interfaceId) {
    e.stopPropagation();
    const id = Number(interfaceId);
    const targetState = e.target.checked;

    if (e.shiftKey && this.lastClickedIdx !== null) {
      const start = Math.min(this.lastClickedIdx, idx);
      const end   = Math.max(this.lastClickedIdx, idx);
      for (let i = start; i <= end; i++) {
        const r = this.visibleRows[i];
        if (r) {
          if (targetState) this.selectedIfIds.add(Number(r.InterfaceID));
          else this.selectedIfIds.delete(Number(r.InterfaceID));
        }
      }
    } else {
      if (targetState) this.selectedIfIds.add(id);
      else this.selectedIfIds.delete(id);
    }

    this.lastClickedIdx = idx;
    this.renderTable();
  },

  async fetchInterfaceMetrics(ids) {
    const metric  = this.graphMetric;
    const minutes = this.graphMinutes;
    const missing = ids.filter(id => !this.metricCache.has(`${id}:${metric}:${minutes}`));

    if (missing.length > 0) {
      SwHubUI.log(`Fetching ${metric} metrics (${minutes}m) for ${missing.length} interface(s)...`);
      const data = await SwHubApi.postJson('/api/modules/search-interfaces/metrics', {
        interfaceIds: missing,
        minutes,
        metric
      });
      if (!data.ok) {
        SwHubUI.log(`Metrics query failed: ${data.error}`, 'err');
        throw new Error(data.error || 'Metrics query failed');
      }
      asArray(data.interfaces).forEach(item => {
        this.metricCache.set(`${item.interfaceId}:${metric}:${minutes}`, item);
      });
      SwHubUI.log(`Loaded ${metric} metrics in ${(data.elapsedMs / 1000).toFixed(2)}s.`, 'ok');
    }

    return ids.map(id => this.metricCache.get(`${id}:${metric}:${minutes}`)).filter(Boolean);
  },

  isItemFlatlined(item) {
    const pts = item.points || [];
    if (pts.length === 0) return true;
    const threshold = (this.graphMetric === 'bandwidth') ? 1000 : 0.01;
    let peak = 0;
    for (const p of pts) {
      for (let i = 1; i < p.length; i++) {
        const v = Number(p[i] || 0);
        if (v > peak) peak = v;
      }
    }
    return peak < threshold;
  },

  async toggleInlineGraph(interfaceId) {
    const id = Number(interfaceId);
    if (this.expandedIfIds.has(id)) {
      this.expandedIfIds.delete(id);
      this.renderTable();
      return;
    }

    this.expandedIfIds.add(id);
    this.renderTable();
    await this.renderInlineChartSlot(id);
  },

  async renderInlineChartSlot(interfaceId) {
    const slot = document.getElementById(`ifs-inline-chart-${interfaceId}`);
    if (!slot) return;
    slot.innerHTML = '<div class="swhub-chart-loading">Loading polling-aware metrics from Orion...</div>';

    try {
      const items = await this.fetchInterfaceMetrics([interfaceId]);
      if (items.length === 0) {
        slot.innerHTML = '<div class="swhub-chart-empty">No metric data returned for this interface.</div>';
        return;
      }
      window.SwHubCharts.renderChart(slot, items[0], {
        metric:  this.graphMetric,
        minutes: this.graphMinutes,
        fitMode: this.graphFitMode,
        height:  230
      });
    } catch (err) {
      slot.innerHTML = `<div class="swhub-chart-empty">Error: ${escHtml(SwHubCloak.maskFreeText(err.message))}</div>`;
    }
  },

  async openGraphGrid() {
    const ids = Array.from(this.selectedIfIds).slice(0, 25);
    if (ids.length === 0) return;

    this.gridOpen = true;
    const panel     = document.getElementById('ifs-graph-grid-panel');
    const combEl    = document.getElementById('ifs-grid-combined');
    const cardsEl   = document.getElementById('ifs-grid-cards');
    const metricDef = window.SwHubCharts.METRIC_DEFS[this.graphMetric];

    panel.classList.remove('hidden');
    combEl.innerHTML  = '';
    cardsEl.innerHTML = '<div class="swhub-chart-loading">Querying Orion time-series data...</div>';

    try {
      const allItems = await this.fetchInterfaceMetrics(ids);
      let items = allItems;
      let skipped = 0;

      if (this.hideFlatlinedGraphs) {
        items = allItems.filter(it => !this.isItemFlatlined(it));
        skipped = allItems.length - items.length;
      }

      const tfStr    = this.graphMinutes >= 1440 ? `${this.graphMinutes / 1440}d` : `${this.graphMinutes / 60}h`;
      const skipNote = skipped > 0 ? ` • ${skipped} flatlined hidden` : '';
      setTextIfExists('ifs-grid-title', `Graph Grid — ${metricDef.label} (${items.length} shown)`);
      setTextIfExists('ifs-grid-sub', `Timeframe: ${tfStr} • Fit: ${this.graphFitMode}${skipNote}`);

      if (items.length === 0) {
        cardsEl.innerHTML = '<div class="swhub-chart-empty">All selected interfaces were flatlined for this timeframe/metric. Uncheck "Hide Flatlined" to view them.</div>';
        return;
      }

      if (this.graphMetric === 'bandwidth' && items.length >= 2) {
        const combined = window.SwHubCharts.buildCombinedBandwidth(items, this.graphFitMode);
        combEl.innerHTML = `
          <div class="ifs-graph-card ifs-graph-card-combined">
            <div class="ifs-graph-card-head">
              <strong>${escHtml(combined.node)}</strong>
              <span class="ifs-graph-card-sub">${escHtml(combined.caption)}</span>
            </div>
            <div id="ifs-combined-chart-slot"></div>
          </div>
        `;
        window.SwHubCharts.renderChart(document.getElementById('ifs-combined-chart-slot'), combined, {
          metric:  'bandwidth',
          minutes: this.graphMinutes,
          fitMode: 'raw',
          height:  240
        });
      }

      cardsEl.innerHTML = items.map(it => {
        const dispNode = SwHubCloak.maskNode(it.node);
        const dispCap  = SwHubCloak.maskInterfaceCaption(it.caption);
        return `
          <div class="ifs-graph-card">
            <div class="ifs-graph-card-head">
              <strong>${escHtml(dispNode)}</strong>
              <span class="ifs-graph-card-sub">${escHtml(dispCap)}</span>
            </div>
            <div id="ifs-grid-chart-${it.interfaceId}"></div>
          </div>
        `;
      }).join('');

      items.forEach(it => {
        const target = document.getElementById(`ifs-grid-chart-${it.interfaceId}`);
        if (target) {
          window.SwHubCharts.renderChart(target, it, {
            metric:  this.graphMetric,
            minutes: this.graphMinutes,
            fitMode: this.graphFitMode,
            height:  215
          });
        }
      });
    } catch (err) {
      cardsEl.innerHTML = `<div class="swhub-chart-empty">Error loading Graph Grid: ${escHtml(SwHubCloak.maskFreeText(err.message))}</div>`;
    }
  },

  closeGraphGrid() {
    this.gridOpen = false;
    const panel = document.getElementById('ifs-graph-grid-panel');
    if (panel) panel.classList.add('hidden');
  },

  async onGraphOptionsChange() {
    this.graphMetric  = document.getElementById('ifs-graph-metric').value;
    this.graphMinutes = Number(document.getElementById('ifs-graph-minutes').value) || 4320;
    await this.rerenderOpenGraphs();
  },

  async onGraphFitChange() {
    this.graphFitMode = document.getElementById('ifs-graph-fit').value;
    await this.rerenderOpenGraphs();
  },

  async onHideFlatlinedChange(el) {
    this.hideFlatlinedGraphs = !!el.checked;
    if (this.gridOpen && this.selectedIfIds.size > 0) {
      await this.openGraphGrid();
    }
  },

  async rerenderOpenGraphs() {
    if (this.gridOpen && this.selectedIfIds.size > 0) {
      await this.openGraphGrid();
    }
    for (const id of this.expandedIfIds) {
      await this.renderInlineChartSlot(id);
    }
  },

  renderTelemetryCell(row, colDef) {
    const val = row[colDef.key];
    if (colDef.type === 'bits') {
      return `<td class="mono-cell">${escHtml(fmtBitsShort(val))}</td>`;
    }
    if (colDef.type === 'pct') {
      const n = Number(val || 0);
      const cls = n >= 80 ? 'tel-warn-high' : (n >= 50 ? 'tel-warn-med' : '');
      return `<td class="mono-cell ${cls}">${n.toFixed(1)}%</td>`;
    }
    if (colDef.type === 'poll') {
      return `<td class="mono-cell">${val ? `${val}m` : '9m'}</td>`;
    }
    if (colDef.type === 'warn0') {
      const n = Number(val || 0);
      const cls = n > 0 ? 'tel-warn-high' : 'cp-cell-empty';
      return `<td class="mono-cell ${cls}">${n.toLocaleString()}</td>`;
    }
    return `<td>${escHtml(val || '-')}</td>`;
  },

  renderTable() {
    this.ensureGraphControls();
    const thead = document.getElementById('ifs-thead');
    const tbody = document.getElementById('ifs-tbody');
    const q     = (document.getElementById('ifs-table-filter').value || '').trim().toLowerCase();

    const baseCols = [
      { key: 'StatusText', label: 'Status' },
      { key: 'Node',       label: 'Node' },
      { key: 'IPAddress',  label: 'IP Address' },
      { key: 'Caption',    label: 'Interface Caption' },
      { key: 'Vendor',     label: 'Vendor' }
    ];
    const telCols = TELEMETRY_COLUMN_DEFS.filter(c => this.selectedTelemetryCols.has(c.key));
    const cpCols  = this.includedCpFields.map(f => ({ key: `CP:${f}`, label: f, isCp: true }));
    const allCols = [...baseCols, ...telCols, ...cpCols];
    const totalColSpan = allCols.length + 2;

    thead.innerHTML = '<tr>' +
      `<th class="col-check"><input type="checkbox" id="ifs-master-check" onchange="IfSearchUI.toggleMasterGraphCheck(this)" title="Select visible (up to 25)" /></th>` +
      '<th style="width:74px;">Graph</th>' +
      allCols.map(c => {
        const cls = (this.sortField === c.key) ? (this.sortAsc ? 'sortable sort-asc' : 'sortable sort-desc') : 'sortable';
        return `<th class="${cls}" onclick="IfSearchUI.sortBy('${escHtml(c.key)}')">${escHtml(c.label)}</th>`;
      }).join('') + '</tr>';

    let filtered = this.rows.filter(r => {
      if (!q) return true;
      return allCols.some(c => String(this.getDisplayCellValue(r, c.key)).toLowerCase().includes(q));
    });

    const dir = this.sortAsc ? 1 : -1;
    filtered.sort((a, b) => {
      const av = this.getCellValue(a, this.sortField);
      const bv = this.getCellValue(b, this.sortField);
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });

    this.visibleRows = filtered;
    document.getElementById('ifs-count-badge').textContent = `${filtered.length} / ${this.rows.length} shown`;
    this.updateGraphSelectionBadge();

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${totalColSpan}" class="empty-state">No matching monitored interfaces.</td></tr>`;
      return;
    }

    let html = '';
    filtered.forEach((r, idx) => {
      const id        = Number(r.InterfaceID);
      const isSel     = this.selectedIfIds.has(id);
      const isExp     = this.expandedIfIds.has(id);
      const statusCls = (r.StatusCode === 1) ? 'pill-up' : (r.StatusCode === 2 ? 'pill-down' : 'pill-dry');

      const dispNode  = SwHubCloak.maskNode(r.Node);
      const dispIp    = SwHubCloak.maskIp(r.IPAddress);
      const dispCap   = SwHubCloak.maskInterfaceCaption(r.Caption);
      const telCells  = telCols.map(c => this.renderTelemetryCell(r, c)).join('');
      const cpCells   = this.includedCpFields.map(f => {
        const rawVal  = r.CustomProps ? (r.CustomProps[f] ?? '') : '';
        const dispVal = SwHubCloak.maskCpValue(rawVal);
        return dispVal
          ? `<td class="cp-cell">${escHtml(dispVal)}</td>`
          : `<td class="cp-cell cp-cell-empty">-</td>`;
      }).join('');

      html += `
        <tr class="${isSel ? 'row-selected' : ''}">
          <td class="col-check">
            <input type="checkbox" ${isSel ? 'checked' : ''} onclick="IfSearchUI.handleCheckClick(event, ${idx}, ${id})" />
          </td>
          <td>
            <button type="button" class="btn-row-graph ${isExp ? 'active' : ''}" onclick="IfSearchUI.toggleInlineGraph(${id})">
              ${isExp ? 'Hide' : 'Graph'}
            </button>
          </td>
          <td><span class="sw-pill ${statusCls}">${escHtml(r.StatusText || r.StatusCode)}</span></td>
          <td><strong>${escHtml(dispNode)}</strong></td>
          <td class="mono-cell">${escHtml(dispIp)}</td>
          <td class="caption-cell">${escHtml(dispCap)}</td>
          <td>${escHtml(r.Vendor)}</td>
          ${telCells}
          ${cpCells}
        </tr>`;

      if (isExp) {
        html += `
          <tr class="ifs-inline-chart-row">
            <td colspan="${totalColSpan}">
              <div class="ifs-inline-chart-box">
                <div class="ifs-graph-card-head">
                  <strong>${escHtml(dispNode)} &mdash; ${escHtml(dispCap)}</strong>
                  <button type="button" class="btn-row-graph" onclick="IfSearchUI.toggleInlineGraph(${id})">&times; Close</button>
                </div>
                <div id="ifs-inline-chart-${id}"></div>
              </div>
            </td>
          </tr>`;
      }
    });

    tbody.innerHTML = html;

    this.expandedIfIds.forEach(id => {
      if (document.getElementById(`ifs-inline-chart-${id}`)) {
        this.renderInlineChartSlot(id);
      }
    });
  }
};
// #endregion 04B. MODULE CONTROLLER - INTERFACE EXPLORER, TELEMETRY & GRAPHING (M3A+)

// #region 05. BOOTSTRAP & KEYBOARD SHORTCUTS
window.addEventListener('DOMContentLoaded', async () => {
  SwHubCloak.ensureToggleButton();
  SwHubUI.log('Initializing SW-Hub Web Console...');

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') SwHubUI.closeCreditsModal();
    if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      SwHubCloak.toggle();
    }
  });

  ['disc-caption', 'disc-vendor', 'disc-model', 'disc-firmware'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('keydown', e => { if (e.key === 'Enter') DiscoverUI.runScan(); });
  });

  ['ifs-node', 'ifs-caption', 'ifs-vendor'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('keydown', e => { if (e.key === 'Enter') IfSearchUI.runSearch(); });
  });

  const cpValEl = document.getElementById('ifs-cp-val');
  if (cpValEl) cpValEl.addEventListener('keydown', e => { if (e.key === 'Enter') IfSearchUI.addCpFilter(); });

  await SwHubUI.refreshAll();
  await SwHubUI.testConnection();
  await SwHubUI.loadNodeLookups();
});
// #endregion 05. BOOTSTRAP & KEYBOARD SHORTCUTS