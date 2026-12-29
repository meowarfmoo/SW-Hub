// ============================================================================
// web/assets/swhub-core.js
// "One file to rule them all... well, the core shell anyway."
// Core API layer, shared state, Cloak/Demo Mode, Permissions, Presets,
// CSV Export, Per-Server Auth Switcher, Sidebar & Bootstrap.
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

// #region 02. STATE, UTILITIES, PRESETS & CSV EXPORT
const SwHubState = {
  health: null,
  lastConn: null,
  permissions: null,
  modules: [],
  logs: [],
  lastLogLines: [],
  activeModule: null
};

const CORE_ENTITY_ORDER = ['Nodes', 'Interfaces', 'Volumes'];

const PERM_LABELS = {
  ReadOnly:              'Read-Only SWIS Access',
  AllowAdmin:            'Orion Administrator',
  AllowNodeManagement:   'Node Management',
  AllowCustomize:        'Customize Views',
  AllowAlertManagement:  'Alert Management',
  AllowReportManagement: 'Report Management',
  AllowUnmanage:         'Unmanage Objects'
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

const SwHubPresets = {
  storageKey(ns) {
    return `swhub_presets_${ns}`;
  },

  list(ns) {
    try {
      const raw = localStorage.getItem(this.storageKey(ns));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(p => p && p.name && p.state) : [];
    } catch (_) {
      return [];
    }
  },

  writeAll(ns, items) {
    localStorage.setItem(this.storageKey(ns), JSON.stringify(items));
  },

  save(ns, name, state) {
    const cleanName = String(name || '').trim();
    if (!cleanName) return [];
    const items = this.list(ns).filter(p => p.name.toLowerCase() !== cleanName.toLowerCase());
    items.push({
      name: cleanName,
      updatedAt: new Date().toISOString(),
      state
    });
    items.sort((a, b) => a.name.localeCompare(b.name));
    this.writeAll(ns, items);
    return items;
  },

  remove(ns, name) {
    const items = this.list(ns).filter(p => p.name !== name);
    this.writeAll(ns, items);
    return items;
  },

  exportJson(ns, filePrefix) {
    const items = this.list(ns);
    if (items.length === 0) return false;
    const payload = {
      schema: 'swhub-presets-v1',
      namespace: ns,
      exportedAt: new Date().toISOString(),
      presets: items
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filePrefix || `swhub-${ns}-presets`}-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return true;
  },

  importJsonText(ns, jsonText) {
    const parsed = JSON.parse(jsonText);
    const incoming = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.presets) ? parsed.presets : []);
    const valid = incoming.filter(p => p && typeof p.name === 'string' && p.name.trim() && p.state && typeof p.state === 'object');
    if (valid.length === 0) {
      throw new Error('No valid presets found in JSON file.');
    }
    let items = this.list(ns);
    for (const p of valid) {
      const cleanName = p.name.trim();
      items = items.filter(existing => existing.name.toLowerCase() !== cleanName.toLowerCase());
      items.push({
        name: cleanName,
        updatedAt: p.updatedAt || new Date().toISOString(),
        state: p.state
      });
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    this.writeAll(ns, items);
    return valid.length;
  }
};

const SwHubExport = {
  escapeCsvCell(val) {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  },

  downloadCsv(fileName, headers, rows) {
    const lines = [];
    lines.push(headers.map(h => this.escapeCsvCell(h)).join(','));
    for (const row of rows) {
      lines.push(row.map(cell => this.escapeCsvCell(cell)).join(','));
    }
    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
};
// #endregion 02. STATE, UTILITIES, PRESETS & CSV EXPORT

// #region 02B. CLOAK / DEMO MODE ENGINE
const SwHubCloak = {
  enabled: false,
  serverMap: new Map(),
  nodeMap: new Map(),
  ipMap: new Map(),
  descMap: new Map(),
  volMap: new Map(),
  cpMap: new Map(),
  viewMap: new Map(),
  groupMap: new Map(),
  inputIds: ['disc-caption', 'ifs-node', 'ifs-caption', 'ifs-cp-val', 'vol-node', 'vol-caption', 'vol-cp-val'],

  NODE_PREFIXES: ['CORE-RTR', 'DIST-SW', 'EDGE-PE', 'AGG-RTR', 'WAN-GW', 'ACC-SW'],
  DESC_LABELS: ['Uplink-Backbone', 'Transit-Peer', 'Site-Trunk', 'Core-Link', 'Customer-EVC', 'Metro-Ring', 'Edge-Handoff'],
  CP_LABELS: ['Region-Alpha', 'Zone-North', 'Tier-1', 'Cluster-A', 'Site-West', 'Segment-Core', 'Group-Prime', 'Area-East'],
  VIEW_LABELS: ['NOC Summary', 'Core Operations', 'WAN Overview', 'Edge Dashboard', 'Backbone Health', 'Site Telemetry'],
  GROUP_LABELS: ['Ops-Group', 'NOC-Tabs', 'Network-Views', 'Regional-Dashboards'],
  IP_PREFIXES: ['198.51.100', '203.0.113', '192.0.2'],

  ensureToggleButton() {
    const topbar   = document.querySelector('.sw-topbar');
    const rightBox = document.querySelector('.sw-topbar-right');
    const connPill = document.getElementById('conn-pill');

    if (topbar && rightBox && connPill && !document.getElementById('sw-topbar-center')) {
      const centerBox = document.createElement('div');
      centerBox.id = 'sw-topbar-center';
      centerBox.className = 'sw-topbar-center';
      centerBox.appendChild(connPill);
      topbar.insertBefore(centerBox, rightBox);
    }

    const centerBox = document.getElementById('sw-topbar-center');
    if (centerBox && !document.getElementById('quick-server-select')) {
      const qSel = document.createElement('select');
      qSel.id = 'quick-server-select';
      qSel.className = 'sw-quick-server hidden';
      qSel.title = 'Quick-switch between SavedServers (configured in settings.json)';
      qSel.addEventListener('change', (e) => SwHubUI.switchQuickServer(e.target.value));
      centerBox.appendChild(qSel);
    }

    if (centerBox && !document.getElementById('btn-perms-pill')) {
      const pBtn = document.createElement('button');
      pBtn.id = 'btn-perms-pill';
      pBtn.type = 'button';
      pBtn.className = 'sw-perms-pill perm-unknown';
      pBtn.title = 'Inspect active Orion account permissions and module access';
      pBtn.innerHTML = '<span class="perms-dot"></span><span id="perms-pill-label">PERMS...</span>';
      pBtn.addEventListener('click', () => SwHubUI.openPermsModal());
      centerBox.appendChild(pBtn);
    }

    if (rightBox && !document.getElementById('btn-cloak-toggle')) {
      const btn = document.createElement('button');
      btn.id = 'btn-cloak-toggle';
      btn.type = 'button';
      btn.className = 'sw-btn sw-btn-cloak';
      btn.title = 'Toggle Cloak / Demo Mode to sanitize hostnames, IPs, accounts, descriptions, volumes, views, and CPs (Alt+Shift+C)';
      btn.innerHTML = '<span class="cloak-dot"></span><span id="cloak-btn-label">Cloak: OFF</span>';
      btn.addEventListener('click', () => this.toggle());
      rightBox.insertBefore(btn, rightBox.firstChild);
    }
  },

  maskServer(val) {
    const raw = String(val ?? '').trim();
    if (!this.enabled || !raw) return raw;
    const key = raw.toLowerCase();
    if (!this.serverMap.has(key)) {
      const num = String(this.serverMap.size + 1).padStart(2, '0');
      this.serverMap.set(key, `orion-demo-${num}.example.local`);
    }
    return this.serverMap.get(key);
  },

  resolveUnmaskedServer(inputText) {
    const raw = String(inputText ?? '').trim();
    if (!this.enabled || !raw) return raw;
    for (const [realKey, masked] of this.serverMap.entries()) {
      if (masked.toLowerCase() === raw.toLowerCase()) {
        const saved = asArray(SwHubState.health?.savedServers);
        const match = saved.find(s => String(s).toLowerCase() === realKey);
        return match || realKey;
      }
    }
    return raw;
  },

  maskWebEngine(val) {
    if (!this.enabled || !val) return val || '';
    return 'ORION-DEMO-WEB01';
  },

  maskPath(val) {
    if (!this.enabled || !val) return val || '';
    return 'C:\\Demo\\SW-Hub';
  },

  maskAccount(val) {
    const raw = String(val ?? '').trim();
    if (!this.enabled || !raw) return raw;
    if (raw === 'Certificate Auth') return raw;
    if (raw.includes('(AD Group)')) return 'DEMO\\Orion-Admins (AD Group)';
    if (raw.includes('\\')) return 'DEMO\\orion-admin';
    return 'demo-admin';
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

    if (/^(Ten|Gig|Fast|Eth|Po|Vl|Lo|xe-|et-|ge-|ae|Bundle|Port|Management|mgmt)/i.test(raw)) {
      return raw;
    }
    if (!this.descMap.has(raw)) {
      const num = String(this.descMap.size + 1).padStart(2, '0');
      this.descMap.set(raw, `Interface-Demo-${num}`);
    }
    return this.descMap.get(raw);
  },

  maskVolumeCaption(val) {
    const raw = String(val ?? '').trim();
    if (!this.enabled || !raw) return raw;

    if (/^(Physical Memory|Virtual Memory|Cached Memory|Memory buffers|Shared Memory|Swap space)$/i.test(raw)) {
      return raw;
    }

    const winDrive = raw.match(/^([A-Za-z]:\\)(.*)$/);
    if (winDrive) {
      const drive = winDrive[1];
      const rest  = winDrive[2].trim();
      if (!rest) return drive;
      if (!this.volMap.has(raw)) {
        const num = String(this.volMap.size + 1).padStart(2, '0');
        this.volMap.set(raw, `${drive} Label:VOL-DEMO-${num}`);
      }
      return this.volMap.get(raw);
    }

    if (raw.startsWith('\\\\')) {
      if (!this.volMap.has(raw)) {
        const num = String(this.volMap.size + 1).padStart(2, '0');
        this.volMap.set(raw, `\\\\demo-nas\\vol-share-${num}`);
      }
      return this.volMap.get(raw);
    }

    if (raw.startsWith('/')) {
      if (['/', '/boot', '/var', '/tmp', '/home', '/opt', '/usr'].includes(raw)) return raw;
      if (!this.volMap.has(raw)) {
        const num = String(this.volMap.size + 1).padStart(2, '0');
        this.volMap.set(raw, `/mnt/vol-demo-${num}`);
      }
      return this.volMap.get(raw);
    }

    if (!this.volMap.has(raw)) {
      const num = String(this.volMap.size + 1).padStart(2, '0');
      this.volMap.set(raw, `Volume-Demo-${num}`);
    }
    return this.volMap.get(raw);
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

  maskViewTitle(val) {
    const raw = String(val ?? '').trim();
    if (!this.enabled || !raw) return raw;
    if (!this.viewMap.has(raw)) {
      const idx = this.viewMap.size;
      const lbl = this.VIEW_LABELS[idx % this.VIEW_LABELS.length];
      const num = String(idx + 1).padStart(2, '0');
      this.viewMap.set(raw, `${lbl} ${num}`);
    }
    return this.viewMap.get(raw);
  },

  maskViewGroup(val) {
    const raw = String(val ?? '').trim();
    if (!this.enabled || !raw || raw === 'NoViewGroup') return raw;
    if (!this.groupMap.has(raw)) {
      const idx = this.groupMap.size;
      const lbl = this.GROUP_LABELS[idx % this.GROUP_LABELS.length];
      const num = String(idx + 1).padStart(2, '0');
      this.groupMap.set(raw, `${lbl}-${num}`);
    }
    return this.groupMap.get(raw);
  },

  maskFreeText(text) {
    let out = String(text ?? '');
    if (!this.enabled || !out) return out;

    const servers = [
      ...asArray(SwHubState.health?.savedServers),
      SwHubState.health?.orionServer,
      SwHubState.lastConn?.rawServer,
      SwHubState.lastConn?.orionWebServer
    ].filter(Boolean);

    for (const s of servers) {
      const esc = String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const masked = (s === SwHubState.lastConn?.orionWebServer) ? this.maskWebEngine(s) : this.maskServer(s);
      out = out.replace(new RegExp(esc, 'gi'), masked);
    }

    const acct = SwHubState.permissions?.accountName;
    if (acct && acct !== 'Unknown' && acct !== 'Certificate Auth' && acct.length >= 3) {
      const esc = acct.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), 'DEMO\\orion-admin');
    }

    const nodes = Array.from(this.nodeMap.entries()).sort((a, b) => b[0].length - a[0].length);
    for (const [real, fake] of nodes) {
      if (real.length < 3) continue;
      const esc = real.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), fake);
    }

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

    if (this.enabled) {
      asArray(SwHubState.health?.savedServers).forEach(s => this.maskServer(s));
      if (typeof DiscoverUI !== 'undefined') {
        DiscoverUI.rows.forEach(r => { this.maskNode(r.Node); this.maskIp(r.IPAddress); });
      }
      if (typeof IfSearchUI !== 'undefined') {
        IfSearchUI.rows.forEach(r => { this.maskNode(r.Node); this.maskIp(r.IPAddress); });
      }
      if (typeof VolumeUI !== 'undefined') {
        VolumeUI.rows.forEach(r => { this.maskNode(r.Node); this.maskIp(r.IPAddress); });
      }
    }

    this.syncFilterInputs();
    SwHubUI.renderConnectionUi();
    SwHubUI.renderPermissionsUi();
    SwHubUI.renderActiveModulePermBanner();
    SwHubUI.rerenderPermsModal();
    SwHubUI.rerenderConsole();
    SwHubUI.rerenderLogViewer();

    if (typeof DiscoverUI !== 'undefined') {
      DiscoverUI.renderTable();
    }
    if (typeof IfSearchUI !== 'undefined') {
      IfSearchUI.renderCpChips();
      IfSearchUI.renderTable();
      if (IfSearchUI.gridOpen && IfSearchUI.selectedIfIds.size > 0) {
        IfSearchUI.openGraphGrid();
      }
    }
    if (typeof VolumeUI !== 'undefined' && document.getElementById('stage-search-volumes')) {
      VolumeUI.renderCpChips();
      VolumeUI.renderTable();
      VolumeUI.renderCleanupPanel();
      if (VolumeUI.gridOpen && VolumeUI.selectedVolIds.size > 0) {
        VolumeUI.openGraphGrid();
      }
    }
    if (typeof ViewsUI !== 'undefined' && document.getElementById('stage-manage-orionviews')) {
      ViewsUI.renderViewsTable();
      ViewsUI.renderPreviewTable();
      ViewsUI.rerenderLayoutModal();
    }

    SwHubUI.log(
      this.enabled
        ? 'Cloak Mode ENABLED: hostnames, IPs, accounts, descriptions, volumes, views, and CPs are masked; live writes locked.'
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

  // #region 03-PERMS. ORION USER PERMISSIONS EVALUATION & MODAL
  evaluateModuleAccess(mod) {
    const reqRaw = String(mod?.requires || 'ReadOnly').trim();
    if (!reqRaw || reqRaw.toLowerCase() === 'readonly') {
      return {
        state: 'readonly',
        badge: 'READ-ONLY',
        cls: 'perm-badge-ro',
        reqLabel: PERM_LABELS.ReadOnly,
        detail: 'Read-only module. Accessible to any authenticated Orion user.'
      };
    }

    const reqParts = reqRaw.split('|').map(s => s.trim()).filter(Boolean);
    const reqLabel = reqParts.map(p => PERM_LABELS[p] || p).join(' or ');
    const perms = SwHubState.permissions;

    if (!perms || !perms.resolved) {
      return {
        state: 'unknown',
        badge: 'PERMS ?',
        cls: 'perm-badge-unknown',
        reqLabel,
        detail: `Requires ${reqLabel}. Orion.Accounts permissions could not be verified automatically.`
      };
    }

    if (perms.allowAdmin) {
      return {
        state: 'ok',
        badge: 'ACCESS OK',
        cls: 'perm-badge-ok',
        reqLabel,
        detail: `Granted via Orion Administrator rights (${perms.source}).`
      };
    }

    const flagMap = {
      AllowAdmin:            !!perms.allowAdmin,
      AllowNodeManagement:   !!perms.allowNodeManagement,
      AllowCustomize:        !!perms.allowCustomize,
      AllowAlertManagement:  !!perms.allowAlertManagement,
      AllowReportManagement: !!perms.allowReportManagement,
      AllowUnmanage:         !!perms.allowUnmanage
    };

    const allowed = reqParts.some(p => flagMap[p] === true);
    if (allowed) {
      return {
        state: 'ok',
        badge: 'ACCESS OK',
        cls: 'perm-badge-ok',
        reqLabel,
        detail: `Granted via ${reqLabel} (${perms.source}).`
      };
    }

    return {
      state: 'denied',
      badge: 'RESTRICTED',
      cls: 'perm-badge-denied',
      reqLabel,
      detail: `Your Orion account lacks ${reqLabel} (or Admin) rights. Write/commit actions will likely be rejected by Orion.`
    };
  },

  renderPermissionsUi() {
    const btn = document.getElementById('btn-perms-pill');
    const lbl = document.getElementById('perms-pill-label');
    if (!btn || !lbl) return;

    const p = SwHubState.permissions;
    btn.classList.remove('perm-admin', 'perm-limited', 'perm-readonly', 'perm-unknown');

    if (!p) {
      btn.classList.add('perm-unknown');
      lbl.textContent = 'PERMS: --';
      btn.title = 'Click to view active Orion account permissions';
      return;
    }

    const dispAcct = SwHubCloak.maskAccount(p.accountName);
    if (!p.resolved) {
      btn.classList.add('perm-unknown');
      lbl.textContent = 'PERMS ?';
      btn.title = `${dispAcct} - ${p.note || 'Permissions unverified (click for details)'}`;
    } else if (p.allowAdmin) {
      btn.classList.add('perm-admin');
      lbl.textContent = 'ADMIN';
      btn.title = `${dispAcct} - Orion Administrator (${p.source}). Click for details.`;
    } else if (p.allowNodeManagement || p.allowCustomize || p.allowAlertManagement || p.allowReportManagement) {
      btn.classList.add('perm-limited');
      lbl.textContent = 'SCOPED';
      btn.title = `${dispAcct} - Scoped Orion rights (${p.source}). Click to inspect module access.`;
    } else {
      btn.classList.add('perm-readonly');
      lbl.textContent = 'READ-ONLY';
      btn.title = `${dispAcct} - Read-only Orion account (${p.source}). Click to inspect module access.`;
    }
  },

  ensurePermsModal() {
    if (document.getElementById('perms-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'perms-modal';
    modal.className = 'credits-modal-backdrop hidden';
    modal.innerHTML = `
      <div class="credits-modal-card perms-modal-card" role="dialog" aria-modal="true" aria-labelledby="perms-modal-title">
        <div class="credits-modal-header">
          <div>
            <div class="credits-modal-kicker" id="perms-modal-kicker">ORION ACCOUNT ACCESS</div>
            <h3 class="credits-modal-title" id="perms-modal-title">Active Account &amp; Module Permissions</h3>
          </div>
          <button type="button" class="credits-close-btn" onclick="SwHubUI.closePermsModal()" title="Close (Esc)">&times;</button>
        </div>
        <div class="credits-modal-body" id="perms-modal-body"></div>
        <div class="credits-modal-footer">
          <span class="credits-footer-note">Advisory indicators from <code>Orion.Accounts</code> (Orion enforces final security server-side)</span>
          <button type="button" class="sw-btn sw-btn-secondary" onclick="SwHubUI.closePermsModal()">Close</button>
        </div>
      </div>
    `;
    modal.addEventListener('click', (e) => {
      if (e.target === modal) this.closePermsModal();
    });
    document.body.appendChild(modal);
  },

  openPermsModal() {
    this.ensurePermsModal();
    this.renderPermsModalBody();
    document.getElementById('perms-modal').classList.remove('hidden');
  },

  closePermsModal() {
    const modal = document.getElementById('perms-modal');
    if (modal) modal.classList.add('hidden');
  },

  rerenderPermsModal() {
    const modal = document.getElementById('perms-modal');
    if (modal && !modal.classList.contains('hidden')) {
      this.renderPermsModalBody();
    }
  },

  renderPermsModalBody() {
    const body = document.getElementById('perms-modal-body');
    if (!body) return;

    const p = SwHubState.permissions;
    const srv = SwHubCloak.maskServer(SwHubState.lastConn?.rawServer || SwHubState.health?.orionServer || '--');
    setTextIfExists('perms-modal-kicker', `TARGET ORION: ${srv}`);

    if (!p) {
      body.innerHTML = '<div class="empty-state">Run <strong>Test SWIS</strong> to inspect permissions for the active Orion connection.</div>';
      return;
    }

    const dispAcct = SwHubCloak.maskAccount(p.accountName);
    const matched  = asArray(p.matchedAccounts).map(a => SwHubCloak.maskAccount(a));

    const flags = [
      { label: 'Orion Administrator', val: p.allowAdmin },
      { label: 'Node Management',     val: p.allowNodeManagement },
      { label: 'Customize Views',     val: p.allowCustomize },
      { label: 'Alert Management',    val: p.allowAlertManagement },
      { label: 'Report Management',   val: p.allowReportManagement },
      { label: 'Unmanage Objects',    val: p.allowUnmanage }
    ];

    const flagsHtml = flags.map(f => {
      const pill = !p.resolved
        ? '<span class="perm-badge perm-badge-unknown">UNVERIFIED</span>'
        : (f.val ? '<span class="perm-badge perm-badge-ok">GRANTED</span>' : '<span class="perm-badge perm-badge-denied">NO</span>');
      return `<div class="perms-flag-item"><span>${escHtml(f.label)}</span>${pill}</div>`;
    }).join('');

    const activeMods = SwHubState.modules.filter(m => !/preview/i.test(m.version || ''));
    const modRows = activeMods.map(m => {
      const ev = this.evaluateModuleAccess(m);
      return `
        <tr>
          <td><strong>${escHtml(m.name)}</strong></td>
          <td>${escHtml(ev.reqLabel)}</td>
          <td><span class="perm-badge ${ev.cls}">${escHtml(ev.badge)}</span></td>
        </tr>`;
    }).join('');

    body.innerHTML = `
      <div class="credits-grid" style="margin-bottom:12px;">
        <div class="credits-row"><span class="credits-label">Active Account</span><span class="credits-val mono-cell"><strong>${escHtml(dispAcct)}</strong></span></div>
        <div class="credits-row"><span class="credits-label">Resolution</span><span class="credits-val">${escHtml(p.source || 'Unverified')}</span></div>
        <div class="credits-row"><span class="credits-label">Matched Rows</span><span class="credits-val mono-cell">${matched.length ? escHtml(matched.join(', ')) : '<span class="credits-empty">None matched</span>'}</span></div>
      </div>
      ${p.note ? `<p class="credits-desc" style="margin-bottom:10px;">${escHtml(SwHubCloak.maskFreeText(p.note))}</p>` : ''}
      <div class="perms-section-label">Orion Account Flags</div>
      <div class="perms-checklist">${flagsHtml}</div>
      <div class="perms-section-label" style="margin-top:14px;">Active SW-Hub Module Access</div>
      <table class="sw-table perms-mod-table">
        <thead><tr><th>Module</th><th>Required Right</th><th>Status</th></tr></thead>
        <tbody>${modRows || '<tr><td colspan="3" class="empty-state">No active modules loaded.</td></tr>'}</tbody>
      </table>
    `;
  },

  renderActiveModulePermBanner() {
    const viewMod = document.getElementById('view-module');
    if (!viewMod) return;

    let banner = document.getElementById('mod-perm-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'mod-perm-banner';
      banner.className = 'mod-perm-banner hidden';
      const header = viewMod.querySelector('.view-header');
      if (header) header.insertAdjacentElement('afterend', banner);
    }

    const mod = SwHubState.activeModule;
    if (!mod || /preview/i.test(mod.version || '')) {
      banner.classList.add('hidden');
      return;
    }

    const ev = this.evaluateModuleAccess(mod);
    if (ev.state === 'denied') {
      const dispAcct = SwHubCloak.maskAccount(SwHubState.permissions?.accountName || 'Current user');
      banner.innerHTML = `
        <strong>Limited Orion Permissions Detected:</strong>
        Account <code>${escHtml(dispAcct)}</code> does not appear to have <strong>${escHtml(ev.reqLabel)}</strong> (or Admin) rights.
        Read-only browsing &amp; Dry-Run previews may still work, but live Commit / Import writes will likely be rejected by Orion.
        <button type="button" class="btn-row-graph" style="margin-left:8px;" onclick="SwHubUI.openPermsModal()">Inspect Permissions</button>
      `;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  },
  // #endregion 03-PERMS. ORION USER PERMISSIONS EVALUATION & MODAL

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
            <button type="button" class="sw-btn sw-btn-secondary" onclick="SwHubUI.closeCreditsModal()">Close</button>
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
    const ev = this.evaluateModuleAccess(mod);

    body.innerHTML = `
      <p class="credits-desc">${escHtml(mod.description || 'No description provided.')}</p>
      <div class="credits-grid">
        <div class="credits-row"><span class="credits-label">Author</span><span class="credits-val">${authorHtml}</span></div>
        <div class="credits-row"><span class="credits-label">Version</span><span class="credits-val mono-cell">v${escHtml(mod.version || '0.0.0')}</span></div>
        <div class="credits-row"><span class="credits-label">Required Right</span><span class="credits-val">${escHtml(ev.reqLabel)} <span class="perm-badge ${ev.cls}" style="margin-left:6px;">${escHtml(ev.badge)}</span></span></div>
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
#HUB_META_REQUIRES: AllowNodeManagement
#HUB_META_AUTHOR: your-handle
#HUB_META_THWACK: https://thwack.solarwinds.com/members/your-handle
#HUB_META_GITHUB: https://github.com/your-user/your-repo
#HUB_META_EMAIL: optional@example.com
#HUB_META_UPDATED: 2026-12-28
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
    this.renderActiveModulePermBanner();
    if (typeof ViewsUI !== 'undefined') ViewsUI.ensureStage();
    if (typeof VolumeUI !== 'undefined') VolumeUI.ensureStage();

    const isDiscoverIf = (mod.id === 'discover-upinterfaces');
    const isSearchIf   = (mod.id === 'search-interfaces');
    const isSearchVol  = (mod.id === 'search-volumes');
    const isViewsMgr   = (mod.id === 'manage-orionviews');
    const isCustom     = (isDiscoverIf || isSearchIf || isSearchVol || isViewsMgr);

    document.getElementById('stage-discover-interfaces')?.classList.toggle('hidden', !isDiscoverIf);
    document.getElementById('stage-search-interfaces')?.classList.toggle('hidden', !isSearchIf);
    document.getElementById('stage-search-volumes')?.classList.toggle('hidden', !isSearchVol);
    document.getElementById('stage-manage-orionviews')?.classList.toggle('hidden', !isViewsMgr);
    document.getElementById('stage-generic')?.classList.toggle('hidden', isCustom);

    if (isSearchIf && typeof IfSearchUI !== 'undefined') {
      IfSearchUI.ensureGraphControls();
      IfSearchUI.renderStatusPills();
      IfSearchUI.renderPresetBar();
      IfSearchUI.renderTelemetryColumnPicker();
      IfSearchUI.ensureSchemaLoaded();
    }

    if (isSearchVol && typeof VolumeUI !== 'undefined') {
      VolumeUI.ensureSchemaLoaded();
    }

    if (isViewsMgr && typeof ViewsUI !== 'undefined') {
      ViewsUI.ensureLoaded();
    }

    if (!isCustom) {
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

  // #region 03A. HEALTH, PER-SERVER AUTH & QUICK SERVER SWITCH
  getServerProfile(serverName) {
    const profiles = SwHubState.health?.serverProfiles || {};
    const key = String(serverName || '').trim().toLowerCase();
    for (const [k, v] of Object.entries(profiles)) {
      if (k.toLowerCase() === key) return v;
    }
    return null;
  },

  renderQuickServers() {
    const qSel = document.getElementById('quick-server-select');
    const dl   = document.getElementById('hub-saved-servers-list');
    const list = asArray(SwHubState.health?.savedServers).filter(Boolean);
    const activeSrv = SwHubState.lastConn?.rawServer || SwHubState.health?.orionServer || '';

    if (activeSrv && !list.some(s => s.toLowerCase() === activeSrv.toLowerCase())) {
      list.push(activeSrv);
    }

    if (dl) {
      dl.innerHTML = list.map(s => `<option value="${escHtml(SwHubCloak.maskServer(s))}"></option>`).join('');
    }

    if (!qSel) return;
    if (list.length <= 1) {
      qSel.classList.add('hidden');
      return;
    }

    qSel.innerHTML = list.map(s => {
      const prof = this.getServerProfile(s);
      const disp = SwHubCloak.maskServer(s);
      const tag  = prof?.authType && prof.authType !== 'Auto' ? ` [${prof.authType}]` : '';
      const sel  = (s.toLowerCase() === activeSrv.toLowerCase()) ? 'selected' : '';
      return `<option value="${escHtml(s)}" ${sel}>${escHtml(disp + tag)}</option>`;
    }).join('');
    qSel.classList.remove('hidden');
  },

  async switchQuickServer(targetServer) {
    const clean = String(targetServer || '').trim();
    if (!clean) return;
    const current = SwHubState.lastConn?.rawServer || SwHubState.health?.orionServer || '';
    if (clean.toLowerCase() === current.toLowerCase()) return;

    this.log(`Quick-switching Orion target to ${SwHubCloak.maskServer(clean)}...`, 'info');
    const res = await this.testConnection({ server: clean });
    await this.loadHealth();
    if (res.ok) {
      await this.loadNodeLookups();
    } else if (res.needsAuth) {
      this.openConnModal(clean, `Enter credentials (or choose Certificate / Trusted auth) for ${SwHubCloak.maskServer(clean)}.`);
    }
  },

  renderConnectionUi() {
    const h = SwHubState.health;
    const c = SwHubState.lastConn;
    const p = SwHubState.permissions;

    if (h) {
      const srv = SwHubCloak.maskServer(c?.rawServer || h.orionServer);
      document.getElementById('conn-server').textContent = srv;
      document.getElementById('kpi-server').textContent = srv;

      const rootEl = document.getElementById('sidebar-root-path');
      const displayRoot = SwHubCloak.maskPath(h.hubRoot);
      rootEl.textContent = displayRoot;
      rootEl.title = displayRoot;

      const effAuth = c?.effectiveAuth || h.authType || 'Auto';
      let credBase = 'Windows / Trusted';
      if (effAuth === 'Certificate') credBase = 'SWIS Client Certificate';
      else if (c?.hasSessionCred ?? h.hasSessionCred) credBase = 'Session creds (RAM)';
      else if (c?.hasVaultedCred ?? h.hasVaultedCred) credBase = 'Per-server DPAPI vault';

      const acctPart = (p && p.accountName && p.accountName !== 'Unknown')
        ? ` • ${SwHubCloak.maskAccount(p.accountName)}`
        : '';
      document.getElementById('kpi-cred-status').textContent = `${credBase}${acctPart}`;
    }

    if (c && c.ok) {
      const authTag = c.effectiveAuth ? c.effectiveAuth.toUpperCase() : c.effectiveMode;
      document.getElementById('conn-mode').textContent = authTag;
      document.getElementById('kpi-mode').textContent = `${c.effectiveMode} / ${c.effectiveAuth || 'Auto'}`;
      const webName = SwHubCloak.maskWebEngine(c.orionWebServer || 'OK');
      document.getElementById('kpi-web-server').textContent = `Web Engine: ${webName} @ ${c.testedAt}`;
      document.getElementById('kpi-nodes').textContent = Number(c.nodeCount).toLocaleString();
      document.getElementById('kpi-interfaces').textContent = Number(c.interfaceCount).toLocaleString();
    } else if (h) {
      document.getElementById('conn-mode').textContent = h.connectionMode;
      document.getElementById('kpi-mode').textContent = h.connectionMode;
    }

    this.renderQuickServers();
  },

  async loadHealth() {
    const data = await SwHubApi.getJson('/api/health');
    if (!data.ok) return;
    SwHubState.health = data;
    if (data.permissions) SwHubState.permissions = data.permissions;
    this.renderConnectionUi();
    this.renderPermissionsUi();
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
        SwHubState.permissions = res.permissions || null;
        this.renderConnectionUi();
        this.renderPermissionsUi();
        this.renderModulesUi();
        this.renderActiveModulePermBanner();

        const p = SwHubState.permissions;
        const pTag = !p || !p.resolved ? 'Unverified' : (p.allowAdmin ? 'Admin' : 'Scoped');
        this.log(`SWIS Connected: ${res.rawServer} (${res.effectiveMode}/${res.effectiveAuth || 'Auto'}) as ${p?.accountName || 'user'} [${pTag}] - ${res.nodeCount} nodes, ${res.interfaceCount} interfaces.`, 'ok');

        if (overrides && overrides.server) {
          if (typeof IfSearchUI !== 'undefined') {
            IfSearchUI.schemaLoaded = false;
            IfSearchUI.valuesCache.clear();
            IfSearchUI.metricCache.clear();
          }
          if (typeof VolumeUI !== 'undefined') {
            VolumeUI.schemaLoaded = false;
            VolumeUI.valuesCache.clear();
            VolumeUI.metricCache.clear();
          }
          if (typeof ViewsUI !== 'undefined') {
            ViewsUI.viewsLoaded = false;
          }
        }
      } else {
        dot.className = 'status-dot dot-down';
        SwHubState.permissions = null;
        this.renderConnectionUi();
        this.renderPermissionsUi();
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

  onConnServerInput() {
    const rawInput = document.getElementById('input-server')?.value || '';
    const realSrv  = SwHubCloak.resolveUnmaskedServer(rawInput);
    const prof     = this.getServerProfile(realSrv);
    const authEl   = document.getElementById('input-auth-type');
    const hintEl   = document.getElementById('conn-vault-status');

    if (prof && authEl) {
      authEl.value = prof.authType || 'Auto';
    }
    this.onConnAuthTypeChange();

    if (!hintEl) return;
    if (!realSrv) {
      hintEl.textContent = 'Enter a server hostname to inspect per-server DPAPI vault status.';
      return;
    }
    if (prof) {
      const parts = [];
      parts.push(prof.hasVaultedCred ? 'DPAPI vault: Saved' : 'DPAPI vault: None');
      if (prof.hasSessionCred) parts.push('RAM session: Active');
      if (prof.authType && prof.authType !== 'Auto') parts.push(`Saved auth: ${prof.authType}`);
      hintEl.textContent = parts.join(' | ');
    } else {
      hintEl.textContent = 'New server target - enter credentials or choose Certificate / Trusted auth.';
    }
  },

  onConnAuthTypeChange() {
    const authType = document.getElementById('input-auth-type')?.value || 'Auto';
    const credBox  = document.getElementById('conn-cred-fields');
    if (!credBox) return;
    const hideCreds = (authType === 'Trusted' || authType === 'Certificate');
    credBox.classList.toggle('hidden', hideCreds);
  },

  openConnModal(overrideServer = null, noticeText = null) {
    const realSrv = overrideServer || SwHubState.lastConn?.rawServer || SwHubState.health?.orionServer || '';
    document.getElementById('input-server').value = SwHubCloak.maskServer(realSrv);
    document.getElementById('input-mode').value   = SwHubState.health?.connectionMode || 'Auto';
    document.getElementById('input-user').value   = '';
    document.getElementById('input-pass').value   = '';
    const saveEl = document.getElementById('input-save-vault');
    if (saveEl) saveEl.checked = false;

    const prof   = this.getServerProfile(realSrv);
    const authEl = document.getElementById('input-auth-type');
    if (authEl) {
      authEl.value = prof?.authType || SwHubState.health?.authType || 'Auto';
    }

    this.onConnServerInput();

    const fb = document.getElementById('modal-feedback');
    if (noticeText) {
      fb.className = 'modal-feedback err';
      fb.textContent = noticeText;
    } else {
      fb.className = 'modal-feedback hidden';
      fb.textContent = '';
    }
    document.getElementById('conn-modal').classList.remove('hidden');
  },

  closeConnModal() {
    document.getElementById('conn-modal').classList.add('hidden');
  },

  async submitConnModal() {
    const fb = document.getElementById('modal-feedback');
    fb.className = 'modal-feedback';
    fb.textContent = 'Testing SWIS connection...';

    const srvInput = SwHubCloak.resolveUnmaskedServer(document.getElementById('input-server').value.trim());
    const authType = document.getElementById('input-auth-type')?.value || 'Auto';
    const saveVault = !!document.getElementById('input-save-vault')?.checked;

    const payload = {
      server:    srvInput,
      mode:      document.getElementById('input-mode').value,
      authType,
      username:  document.getElementById('input-user').value.trim(),
      password:  document.getElementById('input-pass').value,
      saveVault
    };

    const res = await this.testConnection(payload);
    if (res.ok) {
      fb.className = 'modal-feedback ok';
      fb.textContent = SwHubCloak.maskFreeText(res.message);
      await this.loadHealth();
      await this.loadNodeLookups();
      setTimeout(() => this.closeConnModal(), 650);
    } else {
      fb.className = 'modal-feedback err';
      fb.textContent = SwHubCloak.maskFreeText(res.error || 'Connection failed.');
    }
  },
  // #endregion 03A. HEALTH, PER-SERVER AUTH & QUICK SERVER SWITCH

  // #region 03B. MODULES, CLEAN SIDEBAR NAV & LOGS
  async loadModules() {
    const data = await SwHubApi.getJson('/api/modules');
    if (!data.ok) return;

    SwHubState.modules = asArray(data.modules);
    this.renderModulesUi();
    this.log(`Scanned modules/: ${SwHubState.modules.length} module(s) registered.`, 'ok');
  },

  renderModulesUi() {
    const sidebarEl = document.getElementById('sidebar-modules');
    const gridEl    = document.getElementById('module-card-grid');
    if (!sidebarEl || !gridEl) return;

    const activeMods  = SwHubState.modules.filter(m => !/preview/i.test(m.version || ''));
    const previewMods = SwHubState.modules.filter(m => /preview/i.test(m.version || ''));

    document.getElementById('sidebar-mod-count').textContent = activeMods.length;
    document.getElementById('kpi-modules').textContent = activeMods.length;

    if (SwHubState.modules.length === 0) {
      sidebarEl.innerHTML = '<div class="sidebar-empty">No modules found.</div>';
      gridEl.innerHTML = '<div class="empty-state">No modules with <code>#HUB_META_NAME:</code> found in <code>modules/</code>.</div>';
      return;
    }

    const currentModId = SwHubState.activeModule?.id || '';
    const renderSidebarBtn = (m, isPreview) => {
      const ev = this.evaluateModuleAccess(m);
      const activeCls = (m.id === currentModId) ? ' active' : '';
      const permIcon = (!isPreview && ev.state === 'denied')
        ? `<span class="nav-perm-lock" title="${escHtml(ev.detail)}">NO ACCESS</span>`
        : '';
      const badgeHtml = isPreview
        ? `<span class="nav-badge nav-badge-preview">${escHtml(m.category)}</span>`
        : `<span class="nav-badge">v${escHtml(m.version)}</span>`;

      return `
        <button class="nav-item${activeCls}" data-module-id="${escHtml(m.id)}" onclick="SwHubUI.openModule('${escHtml(m.id)}')" title="${escHtml(ev.detail)}">
          <span class="nav-label">${escHtml(m.name)}</span>
          <span class="nav-item-right">${permIcon}${badgeHtml}</span>
        </button>`;
    };

    const activeGrouped = {};
    activeMods.forEach(m => {
      activeGrouped[m.category] = activeGrouped[m.category] || [];
      activeGrouped[m.category].push(m);
    });

    const coreCats  = CORE_ENTITY_ORDER.filter(c => activeGrouped[c]?.length);
    const otherCats = Object.keys(activeGrouped)
      .filter(c => !CORE_ENTITY_ORDER.includes(c))
      .sort();

    let sidebarHtml = '';
    coreCats.forEach(cat => {
      sidebarHtml += `<div class="sidebar-cat-label">${escHtml(cat)}</div>`;
      sidebarHtml += activeGrouped[cat].map(m => renderSidebarBtn(m, false)).join('');
    });

    if (coreCats.length > 0 && otherCats.length > 0) {
      sidebarHtml += '<div class="sidebar-divider"></div>';
    }

    otherCats.forEach(cat => {
      sidebarHtml += `<div class="sidebar-cat-label">${escHtml(cat)}</div>`;
      sidebarHtml += activeGrouped[cat].map(m => renderSidebarBtn(m, false)).join('');
    });

    if (previewMods.length > 0) {
      const openAttr = previewMods.some(m => m.id === currentModId) ? ' open' : '';
      const orderedPreviews = previewMods.slice().sort((a, b) => {
        const ai = CORE_ENTITY_ORDER.indexOf(a.category);
        const bi = CORE_ENTITY_ORDER.indexOf(b.category);
        if (ai !== -1 || bi !== -1) {
          if (ai === -1) return 1;
          if (bi === -1) return -1;
          if (ai !== bi) return ai - bi;
        }
        return a.category.localeCompare(b.category) || a.name.localeCompare(b.name);
      });

      sidebarHtml += `
        <details class="sidebar-roadmap-drawer"${openAttr}>
          <summary class="sidebar-roadmap-summary">
            <span>Coming Soon</span>
            <span class="nav-badge nav-badge-preview">${previewMods.length}</span>
          </summary>
          <div class="sidebar-roadmap-list">
            ${orderedPreviews.map(m => renderSidebarBtn(m, true)).join('')}
          </div>
        </details>`;
    }

    sidebarEl.innerHTML = sidebarHtml;

    const renderCard = (m, isPreview) => {
      const ev = this.evaluateModuleAccess(m);
      const verTag = isPreview
        ? '<span class="sw-tag sw-tag-neutral">COMING SOON</span>'
        : `<span class="sw-tag sw-tag-blue">v${escHtml(m.version)}</span>`;
      const permTag = isPreview
        ? ''
        : `<span class="perm-badge ${ev.cls}" title="${escHtml(ev.detail)}">${escHtml(ev.badge)}</span>`;
      const authorMeta = m.author ? `<span class="module-card-author">by ${escHtml(m.author)}</span>` : '';

      return `
        <div class="module-card ${isPreview ? 'module-card-preview' : ''}" onclick="SwHubUI.openModule('${escHtml(m.id)}')">
          <div class="module-card-top">
            <span class="module-card-title">${escHtml(m.name)}</span>
            <span class="module-card-tags">${permTag}${verTag}</span>
          </div>
          <div class="module-card-desc">${escHtml(m.description || 'No description provided.')}</div>
          <div class="module-card-meta">
            <span>${escHtml(m.category)} ${authorMeta}</span>
            <span>${escHtml(m.fileName)}</span>
          </div>
        </div>`;
    };

    const orderedActive = activeMods.slice().sort((a, b) => {
      const ai = CORE_ENTITY_ORDER.indexOf(a.category);
      const bi = CORE_ENTITY_ORDER.indexOf(b.category);
      if (ai !== -1 || bi !== -1) {
        if (ai === -1) return 1;
        if (bi === -1) return -1;
        if (ai !== bi) return ai - bi;
      }
      return a.category.localeCompare(b.category) || a.name.localeCompare(b.name);
    });

    let gridHtml = orderedActive.map(m => renderCard(m, false)).join('');
    if (previewMods.length > 0) {
      gridHtml += `
        <details class="overview-roadmap-drawer">
          <summary>Coming Soon / Roadmap Preview Modules (${previewMods.length})</summary>
          <div class="module-grid" style="margin-top:10px;">
            ${previewMods.map(m => renderCard(m, true)).join('')}
          </div>
        </details>`;
    }

    gridEl.innerHTML = gridHtml;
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
  // #endregion 03B. MODULES, CLEAN SIDEBAR NAV & LOGS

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

// #region 04. BOOTSTRAP & KEYBOARD SHORTCUTS
window.addEventListener('DOMContentLoaded', async () => {
  SwHubCloak.ensureToggleButton();
  SwHubUI.log('Initializing SW-Hub Web Console...');

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      SwHubUI.closeCreditsModal();
      SwHubUI.closePermsModal();
      if (typeof ViewsUI !== 'undefined') ViewsUI.closeLayoutModal();
    }
    if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      SwHubCloak.toggle();
    }
  });

  ['disc-caption', 'disc-vendor', 'disc-model', 'disc-firmware'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('keydown', e => { if (e.key === 'Enter' && typeof DiscoverUI !== 'undefined') DiscoverUI.runScan(); });
  });

  ['ifs-node', 'ifs-caption', 'ifs-vendor'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('keydown', e => { if (e.key === 'Enter' && typeof IfSearchUI !== 'undefined') IfSearchUI.runSearch(); });
  });

  const cpValEl = document.getElementById('ifs-cp-val');
  if (cpValEl) cpValEl.addEventListener('keydown', e => { if (e.key === 'Enter' && typeof IfSearchUI !== 'undefined') IfSearchUI.addCpFilter(); });

  await SwHubUI.refreshAll();
  await SwHubUI.testConnection();
  await SwHubUI.loadNodeLookups();
});
// #endregion 04. BOOTSTRAP & KEYBOARD SHORTCUTS