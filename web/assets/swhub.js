// ============================================================================
// web/assets/swhub.js
// "Shall we play a game?" — Frontend controller for SW-Hub (Track A - M1).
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
  modules: [],
  logs: [],
  activeModule: null
};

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
// #endregion 02. STATE & UTILITIES

// #region 03. UI CONTROLLER
const SwHubUI = {
  log(message, level = 'info') {
    const out = document.getElementById('console-output');
    const last = document.getElementById('console-last-msg');
    const div = document.createElement('div');
    div.className = `console-entry ${level}`;
    div.textContent = `[${nowStamp()}] ${message}`;
    out.appendChild(div);
    out.scrollTop = out.scrollHeight;
    last.textContent = message;
  },

  clearConsole() {
    document.getElementById('console-output').innerHTML = '';
    document.getElementById('console-last-msg').textContent = 'Console cleared.';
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

  openModule(moduleId) {
    const mod = SwHubState.modules.find(m => m.id === moduleId);
    if (!mod) return;
    SwHubState.activeModule = mod;

    document.getElementById('mod-stage-cat').textContent = mod.category;
    document.getElementById('mod-stage-title').textContent = mod.name;
    document.getElementById('mod-stage-desc').textContent = mod.description || 'No description provided.';
    document.getElementById('mod-stage-version').textContent = `v${mod.version}`;
    document.getElementById('mod-stage-path').textContent = mod.relativePath;
    document.getElementById('mod-stage-file').textContent = mod.fileName;

    document.querySelectorAll('.sw-view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-module').classList.add('active');

    document.querySelectorAll('.sw-sidebar .nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.moduleId === moduleId);
    });

    this.log(`Opened module stage: [${mod.category}] ${mod.name} (v${mod.version})`);
  },

  // #region 03A. HEALTH & CONNECTION
  async loadHealth() {
    const data = await SwHubApi.getJson('/api/health');
    if (!data.ok) return;
    SwHubState.health = data;

    document.getElementById('conn-server').textContent = data.orionServer;
    document.getElementById('conn-mode').textContent = data.connectionMode;
    document.getElementById('kpi-server').textContent = data.orionServer;
    document.getElementById('kpi-mode').textContent = data.connectionMode;
    document.getElementById('sidebar-root-path').textContent = data.hubRoot;
    document.getElementById('sidebar-root-path').title = data.hubRoot;

    const credText = data.hasSessionCred
      ? 'Session creds active (RAM)'
      : (data.hasVaultedCred ? 'DPAPI vault ready' : 'No vaulted creds found');
    document.getElementById('kpi-cred-status').textContent = credText;
  },

  async testConnection(overrides = null) {
    const dot = document.getElementById('conn-dot');
    dot.className = 'status-dot dot-warn';
    this.log('Testing SWIS connection to Orion...', 'info');

    try {
      const res = await SwHubApi.postJson('/api/connection/test', overrides || {});
      if (res.ok) {
        dot.className = 'status-dot dot-up';
        document.getElementById('conn-server').textContent = res.rawServer;
        document.getElementById('conn-mode').textContent = res.effectiveMode;
        document.getElementById('kpi-server').textContent = res.rawServer;
        document.getElementById('kpi-mode').textContent = `${res.effectiveMode} (${res.configuredMode})`;
        document.getElementById('kpi-web-server').textContent = `Web Engine: ${res.orionWebServer || 'OK'} @ ${res.testedAt}`;
        document.getElementById('kpi-nodes').textContent = Number(res.nodeCount).toLocaleString();
        document.getElementById('kpi-interfaces').textContent = Number(res.interfaceCount).toLocaleString();
        this.log(`SWIS Connected: ${res.rawServer} (${res.effectiveMode}) — ${res.nodeCount} nodes, ${res.interfaceCount} interfaces.`, 'ok');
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
    document.getElementById('input-server').value = document.getElementById('conn-server').textContent || '';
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

    const payload = {
      server: document.getElementById('input-server').value.trim(),
      mode: document.getElementById('input-mode').value,
      username: document.getElementById('input-user').value.trim(),
      password: document.getElementById('input-pass').value
    };

    const res = await this.testConnection(payload);
    if (res.ok) {
      fb.className = 'modal-feedback ok';
      fb.textContent = res.message;
      await this.loadHealth();
      setTimeout(() => this.closeConnModal(), 650);
    } else {
      fb.className = 'modal-feedback err';
      fb.textContent = res.error || 'Connection failed.';
    }
  },
  // #endregion 03A. HEALTH & CONNECTION

  // #region 03B. MODULES & LOGS
  async loadModules() {
    const data = await SwHubApi.getJson('/api/modules');
    if (!data.ok) return;

    SwHubState.modules = Array.isArray(data.modules) ? data.modules : (data.modules ? [data.modules] : []);
    document.getElementById('sidebar-mod-count').textContent = SwHubState.modules.length;
    document.getElementById('kpi-modules').textContent = SwHubState.modules.length;

    const sidebarEl = document.getElementById('sidebar-modules');
    const gridEl = document.getElementById('module-card-grid');

    if (SwHubState.modules.length === 0) {
      sidebarEl.innerHTML = '<div class="sidebar-empty">No modules found.</div>';
      gridEl.innerHTML = '<div class="empty-state">No modules with <code>#HUB_META_NAME:</code> found in <code>modules/</code>.</div>';
      return;
    }

    // Group by category for the sidebar
    const grouped = {};
    SwHubState.modules.forEach(m => {
      grouped[m.category] = grouped[m.category] || [];
      grouped[m.category].push(m);
    });

    sidebarEl.innerHTML = Object.keys(grouped).sort().map(cat => {
      const buttons = grouped[cat].map(m => `
        <button class="nav-item" data-module-id="${escHtml(m.id)}" onclick="SwHubUI.openModule('${escHtml(m.id)}')">
          <span class="nav-label">${escHtml(m.name)}</span>
          <span class="nav-badge">v${escHtml(m.version)}</span>
        </button>`).join('');
      return `<div class="sidebar-cat-label">${escHtml(cat)}</div>${buttons}`;
    }).join('');

    gridEl.innerHTML = SwHubState.modules.map(m => `
      <div class="module-card" onclick="SwHubUI.openModule('${escHtml(m.id)}')">
        <div class="module-card-top">
          <span class="module-card-title">${escHtml(m.name)}</span>
          <span class="sw-tag sw-tag-blue">v${escHtml(m.version)}</span>
        </div>
        <div class="module-card-desc">${escHtml(m.description || 'No description provided.')}</div>
        <div class="module-card-meta">
          <span>${escHtml(m.category)}</span>
          <span>${escHtml(m.fileName)}</span>
        </div>
      </div>`).join('');

    this.log(`Scanned modules/: ${SwHubState.modules.length} module(s) registered.`, 'ok');
  },

  async loadLogs() {
    const data = await SwHubApi.getJson('/api/logs');
    if (!data.ok) return;

    SwHubState.logs = Array.isArray(data.logs) ? data.logs : (data.logs ? [data.logs] : []);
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

  async viewLog(fileName, el) {
    document.querySelectorAll('.log-item').forEach(i => i.classList.remove('active'));
    if (el) el.classList.add('active');

    document.getElementById('log-viewer-title').textContent = fileName;
    const pre = document.getElementById('log-viewer-content');
    pre.textContent = 'Loading log...';

    const data = await SwHubApi.getJson(`/api/logs?file=${encodeURIComponent(fileName)}`);
    if (!data.ok) {
      pre.textContent = data.error || 'Failed to read log.';
      return;
    }

    const lines = Array.isArray(data.lines) ? data.lines : (data.lines ? [data.lines] : []);
    pre.innerHTML = lines.map(line => {
      const safe = escHtml(line);
      if (line.includes('[SUCCESS]')) return `<span class="log-line-success">${safe}</span>`;
      if (line.includes('[WARN]'))    return `<span class="log-line-warn">${safe}</span>`;
      if (line.includes('[ERROR]'))   return `<span class="log-line-error">${safe}</span>`;
      return safe;
    }).join('\n') || '(Empty log file)';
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
// #endregion 03. UI CONTROLLER

// #region 04. BOOTSTRAP
window.addEventListener('DOMContentLoaded', async () => {
  SwHubUI.log('Initializing SW-Hub Web Console (M1)...');
  await SwHubUI.refreshAll();
  await SwHubUI.testConnection();
});
// #endregion 04. BOOTSTRAP