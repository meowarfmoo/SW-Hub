// ============================================================================
// web/assets/swhub.js
// "You shall not pass (without Orion rights)." - SW-Hub Controller (v0.5).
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
// #endregion 02. STATE & UTILITIES

// #region 02B. CLOAK / DEMO MODE ENGINE
const SwHubCloak = {
  enabled: false,
  nodeMap: new Map(),
  ipMap: new Map(),
  descMap: new Map(),
  cpMap: new Map(),
  viewMap: new Map(),
  groupMap: new Map(),
  inputIds: ['disc-caption', 'ifs-node', 'ifs-caption', 'ifs-cp-val'],

  NODE_PREFIXES: ['CORE-RTR', 'DIST-SW', 'EDGE-PE', 'AGG-RTR', 'WAN-GW', 'ACC-SW'],
  DESC_LABELS: ['Uplink-Backbone', 'Transit-Peer', 'Site-Trunk', 'Core-Link', 'Customer-EVC', 'Metro-Ring', 'Edge-Handoff'],
  CP_LABELS: ['Region-Alpha', 'Zone-North', 'Tier-1', 'Cluster-A', 'Site-West', 'Segment-Core', 'Group-Prime', 'Area-East'],
  VIEW_LABELS: ['NOC Summary', 'Core Operations', 'WAN Overview', 'Edge Dashboard', 'Backbone Health', 'Site Telemetry'],
  GROUP_LABELS: ['Ops-Group', 'NOC-Tabs', 'Network-Views', 'Regional-Dashboards'],
  IP_PREFIXES: ['198.51.100', '203.0.113', '192.0.2'],

  ensureToggleButton() {
    // 1. Split topbar into 3 anchored zones so resizing the server/perms pills never shifts buttons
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

    // 2. Insert fixed-width Cloak toggle at the start of the right button group
    if (rightBox && !document.getElementById('btn-cloak-toggle')) {
      const btn = document.createElement('button');
      btn.id = 'btn-cloak-toggle';
      btn.type = 'button';
      btn.className = 'sw-btn sw-btn-cloak';
      btn.title = 'Toggle Cloak / Demo Mode to sanitize hostnames, IPs, accounts, descriptions, views, and CPs (Alt+Shift+C)';
      btn.innerHTML = '<span class="cloak-dot"></span><span id="cloak-btn-label">Cloak: OFF</span>';
      btn.addEventListener('click', () => this.toggle());
      rightBox.insertBefore(btn, rightBox.firstChild);
    }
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

  maskAccount(val) {
    const raw = String(val ?? '').trim();
    if (!this.enabled || !raw) return raw;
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

    const servers = [SwHubState.health?.orionServer, SwHubState.lastConn?.rawServer, SwHubState.lastConn?.orionWebServer].filter(Boolean);
    for (const s of servers) {
      const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), 'orion-demo.example.local');
    }

    const acct = SwHubState.permissions?.accountName;
    if (acct && acct !== 'Unknown' && acct.length >= 3) {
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
      DiscoverUI.rows.forEach(r => { this.maskNode(r.Node); this.maskIp(r.IPAddress); });
      IfSearchUI.rows.forEach(r => { this.maskNode(r.Node); this.maskIp(r.IPAddress); });
    }

    this.syncFilterInputs();
    SwHubUI.renderConnectionUi();
    SwHubUI.renderPermissionsUi();
    SwHubUI.renderActiveModulePermBanner();
    SwHubUI.rerenderPermsModal();
    SwHubUI.rerenderConsole();
    SwHubUI.rerenderLogViewer();
    DiscoverUI.renderTable();
    IfSearchUI.renderCpChips();
    IfSearchUI.renderTable();
    if (IfSearchUI.gridOpen && IfSearchUI.selectedIfIds.size > 0) {
      IfSearchUI.openGraphGrid();
    }
    if (document.getElementById('stage-manage-orionviews')) {
      ViewsUI.renderViewsTable();
      ViewsUI.renderPreviewTable();
      ViewsUI.rerenderLayoutModal();
    }

    SwHubUI.log(
      this.enabled
        ? 'Cloak Mode ENABLED: hostnames, IPs, accounts, descriptions, views, and CPs are masked; live writes locked.'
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
          <button type="button" class="btn-secondary" onclick="SwHubUI.closePermsModal()">Close</button>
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
    ViewsUI.ensureStage();

    const isDiscoverIf = (mod.id === 'discover-upinterfaces');
    const isSearchIf   = (mod.id === 'search-interfaces');
    const isViewsMgr   = (mod.id === 'manage-orionviews');
    const isCustom     = (isDiscoverIf || isSearchIf || isViewsMgr);

    document.getElementById('stage-discover-interfaces').classList.toggle('hidden', !isDiscoverIf);
    document.getElementById('stage-search-interfaces').classList.toggle('hidden', !isSearchIf);
    document.getElementById('stage-manage-orionviews').classList.toggle('hidden', !isViewsMgr);
    document.getElementById('stage-generic').classList.toggle('hidden', isCustom);

    if (isSearchIf) {
      IfSearchUI.ensureGraphControls();
      IfSearchUI.renderTelemetryColumnPicker();
      IfSearchUI.ensureSchemaLoaded();
    }

    if (isViewsMgr) {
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

  // #region 03A. HEALTH & CONNECTION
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

      const credBase = h.hasSessionCred
        ? 'Session creds (RAM)'
        : (h.hasVaultedCred ? 'DPAPI vault' : 'Windows / Trusted');
      const acctPart = (p && p.accountName && p.accountName !== 'Unknown')
        ? ` • ${SwHubCloak.maskAccount(p.accountName)}`
        : '';
      document.getElementById('kpi-cred-status').textContent = `${credBase}${acctPart}`;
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
        this.log(`SWIS Connected: ${res.rawServer} (${res.effectiveMode}) as ${p?.accountName || 'user'} [${pTag}] - ${res.nodeCount} nodes, ${res.interfaceCount} interfaces.`, 'ok');

        if (overrides && overrides.server) {
          IfSearchUI.schemaLoaded = false;
          IfSearchUI.valuesCache.clear();
          IfSearchUI.metricCache.clear();
          ViewsUI.viewsLoaded = false;
        }
      } else {
        dot.className = 'status-dot dot-down';
        SwHubState.permissions = null;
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

    // Group active modules into Core Entities (Nodes -> Interfaces -> Volumes) + Utility/Other categories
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

    // Collapsed-by-default Coming Soon drawer for v0.1.0-preview placeholders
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

    // Overview cards: active modules first, preview placeholders tucked cleanly underneath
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
      btn.textContent = 'Commit Locked (Cloak Mode)';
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
    if (field === 'Node')        return SwHubCloak.maskNode(raw);
    if (field === 'IPAddress')   return SwHubCloak.maskIp(raw);
    if (field === 'Caption')     return SwHubCloak.maskInterfaceCaption(raw);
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
      setTextIfExists('ifs-grid-title', `Graph Grid - ${metricDef.label} (${items.length} shown)`);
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
                  <strong>${escHtml(dispNode)} - ${escHtml(dispCap)}</strong>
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

// #region 04C. MODULE CONTROLLER - ORION VIEWS IMPORT / EXPORT & WIREFRAME BLUEPRINT
const ViewsUI = {
  activeTab: 'export',
  viewsLoaded: false,
  views: [],
  visibleViews: [],
  selectedViewIds: new Set(),
  lastViewIdx: null,
  viewSortField: 'ViewGroupName',
  viewSortAsc: true,

  archives: [],
  activeArchive: null,
  previewRows: [],
  visiblePreviewRows: [],
  selectedPreviewKeys: new Set(),
  lastPreviewIdx: null,
  lastLayoutData: null,

  ensureStage() {
    if (!document.getElementById('stage-manage-orionviews')) {
      const generic = document.getElementById('stage-generic');
      if (generic && generic.parentNode) {
        const stage = document.createElement('div');
        stage.id = 'stage-manage-orionviews';
        stage.className = 'hidden';
        stage.innerHTML = `
          <div class="views-tab-bar">
            <button type="button" class="views-tab-btn active" id="views-tab-export" onclick="ViewsUI.switchTab('export')">1. Browse &amp; Export Live Views</button>
            <button type="button" class="views-tab-btn" id="views-tab-import" onclick="ViewsUI.switchTab('import')">2. Local Archives &amp; Dry-Run Import (<span id="views-archive-count">0</span>)</button>
            <span class="views-credit-note">Powered by Marc Netterfield's (mesverrum) ViewExporter / ViewImporter engine</span>
          </div>

          <!-- TAB 1: EXPORT LIVE VIEWS -->
          <div id="views-pane-export">
            <div class="sw-panel">
              <div class="panel-header">
                <div class="panel-header-left">
                  <h2>Live Orion Classic Views</h2>
                  <span class="sw-tag sw-tag-blue" id="views-live-count">0 views</span>
                </div>
                <div class="panel-header-right">
                  <button type="button" class="sw-btn sw-btn-secondary" onclick="ViewsUI.loadLiveViews(true)">Refresh Views</button>
                  <button type="button" class="sw-btn sw-btn-primary" id="btn-views-export-sel" disabled onclick="ViewsUI.exportViews(false)">Export Selected (0)</button>
                  <button type="button" class="sw-btn btn-handoff" id="btn-views-export-all" onclick="ViewsUI.exportViews(true)">Export All Views (.zip)</button>
                </div>
              </div>

              <div class="table-toolbar">
                <input type="text" id="views-filter" class="toolbar-search" placeholder="Filter by View Title, ViewGroup, Type, or ViewID..." oninput="ViewsUI.renderViewsTable()" />
                <span class="scan-status-text" id="views-export-status">Select individual views (Shift+Click supported) or click Layout to preview any view's blueprint.</span>
              </div>

              <div class="table-wrap">
                <table class="sw-table" id="views-live-table">
                  <thead>
                    <tr>
                      <th class="col-check"><input type="checkbox" id="views-master-check" onchange="ViewsUI.toggleMasterViewCheck(this)" /></th>
                      <th style="width:74px;">Preview</th>
                      <th class="sortable" onclick="ViewsUI.sortViews('ViewID')">ViewID</th>
                      <th class="sortable" onclick="ViewsUI.sortViews('ViewGroupName')">View Group</th>
                      <th class="sortable" onclick="ViewsUI.sortViews('ViewTitle')">View Title</th>
                      <th class="sortable" onclick="ViewsUI.sortViews('ViewType')">Type</th>
                      <th class="sortable" onclick="ViewsUI.sortViews('Columns')">Cols</th>
                      <th class="sortable" onclick="ViewsUI.sortViews('ResourceCount')">Resources</th>
                    </tr>
                  </thead>
                  <tbody id="views-live-tbody">
                    <tr><td colspan="8" class="empty-state">Loading live Orion views...</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <!-- TAB 2: ARCHIVES & DRY-RUN IMPORT -->
          <div id="views-pane-import" class="hidden">
            <div class="sw-panel">
              <div class="panel-header">
                <div class="panel-header-left">
                  <h2>Local View Archives (<code>exports/views/</code>)</h2>
                  <span class="sw-tag sw-tag-neutral" id="views-arch-badge">0 archives</span>
                </div>
                <div class="panel-header-right">
                  <input type="file" id="views-upload-input" accept=".zip" class="hidden" onchange="ViewsUI.uploadArchive(this)" />
                  <button type="button" class="sw-btn sw-btn-secondary" onclick="document.getElementById('views-upload-input').click()">Upload Existing .zip</button>
                  <button type="button" class="sw-btn sw-btn-secondary" onclick="ViewsUI.loadArchives()">Refresh List</button>
                </div>
              </div>
              <div class="panel-body tight" id="views-archives-list">
                <div class="empty-state">No .zip view archives found in exports/views/ yet.</div>
              </div>
            </div>

            <div class="sw-panel" id="views-preview-panel">
              <div class="panel-header">
                <div class="panel-header-left">
                  <h2 id="views-preview-title">Dry-Run Import Preview</h2>
                  <span class="sw-tag sw-tag-warn" id="views-preview-badge">DRY-RUN</span>
                </div>
                <div class="panel-header-right">
                  <label class="ifs-graph-label">If View Exists:
                    <select id="views-conflict-policy" class="ifs-graph-select">
                      <option value="Skip" selected>Skip Existing (Safest)</option>
                      <option value="CreateCopy">Create Restored Copy</option>
                      <option value="Add">Append Resources to Existing</option>
                      <option value="Replace">Replace Existing Resources</option>
                    </select>
                  </label>
                  <button type="button" class="sw-btn sw-btn-primary" id="btn-views-import" disabled onclick="ViewsUI.commitImport()">Import Selected (0)</button>
                </div>
              </div>

              <div class="table-toolbar">
                <input type="text" id="views-preview-filter" class="toolbar-search" placeholder="Filter archive views by Title, Group, Type, or Status..." oninput="ViewsUI.renderPreviewTable()" />
                <span class="scan-status-text" id="views-import-status">Click "Preview / Import" on any archive above to inspect its contents safely before importing.</span>
              </div>

              <div class="table-wrap">
                <table class="sw-table">
                  <thead>
                    <tr>
                      <th class="col-check"><input type="checkbox" id="views-preview-master" onchange="ViewsUI.toggleMasterPreviewCheck(this)" /></th>
                      <th style="width:74px;">Preview</th>
                      <th>Status</th>
                      <th>Archive Group</th>
                      <th>View Title</th>
                      <th>Type</th>
                      <th>Resources</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody id="views-preview-tbody">
                    <tr><td colspan="8" class="empty-state">Select a .zip archive above to run a Dry-Run comparison against the active Orion server.</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        `;
        generic.parentNode.insertBefore(stage, generic);
      }
    }

    if (!document.getElementById('view-layout-modal')) {
      const modal = document.createElement('div');
      modal.id = 'view-layout-modal';
      modal.className = 'credits-modal-backdrop hidden';
      modal.innerHTML = `
        <div class="vl-modal-card" role="dialog" aria-modal="true" aria-labelledby="vl-modal-title">
          <div class="vl-modal-header">
            <div class="vl-header-left">
              <div class="vl-kicker" id="vl-modal-kicker">WIREFRAME BLUEPRINT</div>
              <h3 class="vl-title" id="vl-modal-title">View Layout Preview</h3>
            </div>
            <div class="vl-header-badges" id="vl-header-badges"></div>
            <button type="button" class="credits-close-btn" onclick="ViewsUI.closeLayoutModal()" title="Close (Esc)">&times;</button>
          </div>
          <div class="vl-modal-body" id="vl-modal-body"></div>
          <div class="credits-modal-footer">
            <span class="credits-footer-note">Estimated layout built from real column widths &amp; widget placements (no live Orion widget data queried)</span>
            <button type="button" class="btn-secondary" onclick="ViewsUI.closeLayoutModal()">Close</button>
          </div>
        </div>
      `;
      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeLayoutModal();
      });
      document.body.appendChild(modal);
    }
  },

  switchTab(tab) {
    this.activeTab = tab;
    document.getElementById('views-tab-export')?.classList.toggle('active', tab === 'export');
    document.getElementById('views-tab-import')?.classList.toggle('active', tab === 'import');
    document.getElementById('views-pane-export')?.classList.toggle('hidden', tab !== 'export');
    document.getElementById('views-pane-import')?.classList.toggle('hidden', tab !== 'import');
    if (tab === 'import') this.loadArchives();
  },

  async ensureLoaded() {
    this.ensureStage();
    await Promise.all([
      this.viewsLoaded ? Promise.resolve() : this.loadLiveViews(false),
      this.loadArchives()
    ]);
  },

  async loadLiveViews(force = false) {
    if (this.viewsLoaded && !force) return;
    const status = document.getElementById('views-export-status');
    if (status) status.textContent = 'Querying live Orion.Views...';

    try {
      const res = await SwHubApi.getJson('/api/modules/views/list');
      if (!res.ok) {
        if (status) status.textContent = `Error: ${SwHubCloak.maskFreeText(res.error)}`;
        SwHubUI.log(`Failed listing Orion views: ${res.error}`, 'err');
        return;
      }

      this.views = asArray(res.data?.Views);
      this.viewsLoaded = true;
      this.selectedViewIds.clear();
      this.lastViewIdx = null;
      const srv = SwHubCloak.maskServer(res.server);
      if (status) status.textContent = `Loaded ${this.views.length} view(s) from ${srv} in ${(res.elapsedMs / 1000).toFixed(2)}s.`;
      SwHubUI.log(`Loaded ${this.views.length} Orion classic view(s).`, 'ok');
      this.renderViewsTable();
    } catch (err) {
      if (status) status.textContent = `Network error: ${err.message}`;
      SwHubUI.log(`Views list network error: ${err.message}`, 'err');
    }
  },

  sortViews(field) {
    if (this.viewSortField === field) this.viewSortAsc = !this.viewSortAsc;
    else { this.viewSortField = field; this.viewSortAsc = true; }
    this.renderViewsTable();
  },

  updateExportButton() {
    const btn = document.getElementById('btn-views-export-sel');
    if (!btn) return;
    const c = this.selectedViewIds.size;
    btn.disabled = (c === 0);
    btn.textContent = `Export Selected (${c})`;
  },

  toggleMasterViewCheck(el) {
    if (el.checked) this.visibleViews.forEach(v => this.selectedViewIds.add(Number(v.ViewID)));
    else this.visibleViews.forEach(v => this.selectedViewIds.delete(Number(v.ViewID)));
    this.renderViewsTable();
  },

  handleViewRowClick(e, idx, viewId) {
    if (e.target.closest('button')) return;
    const id = Number(viewId);
    const isCb = (e.target.type === 'checkbox');
    const targetState = isCb ? e.target.checked : !this.selectedViewIds.has(id);

    if (e.shiftKey && this.lastViewIdx !== null) {
      const s = Math.min(this.lastViewIdx, idx);
      const end = Math.max(this.lastViewIdx, idx);
      for (let i = s; i <= end; i++) {
        const v = this.visibleViews[i];
        if (v) {
          if (targetState) this.selectedViewIds.add(Number(v.ViewID));
          else this.selectedViewIds.delete(Number(v.ViewID));
        }
      }
    } else {
      if (targetState) this.selectedViewIds.add(id);
      else this.selectedViewIds.delete(id);
    }

    this.lastViewIdx = idx;
    this.renderViewsTable();
  },

  renderViewsTable() {
    const tbody = document.getElementById('views-live-tbody');
    if (!tbody) return;
    const q = (document.getElementById('views-filter')?.value || '').trim().toLowerCase();

    let list = this.views.filter(v => {
      if (!q) return true;
      const title = SwHubCloak.maskViewTitle(v.ViewTitle).toLowerCase();
      const group = SwHubCloak.maskViewGroup(v.ViewGroupName).toLowerCase();
      return (
        title.includes(q) ||
        group.includes(q) ||
        String(v.ViewType || '').toLowerCase().includes(q) ||
        String(v.ViewID || '').includes(q)
      );
    });

    const f = this.viewSortField;
    const dir = this.viewSortAsc ? 1 : -1;
    list.sort((a, b) => {
      const av = a[f] ?? '';
      const bv = b[f] ?? '';
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });

    this.visibleViews = list;
    setTextIfExists('views-live-count', `${list.length} / ${this.views.length} views`);
    this.updateExportButton();

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">No matching Orion views.</td></tr>';
      return;
    }

    tbody.innerHTML = '';
    list.forEach((v, idx) => {
      const id = Number(v.ViewID);
      const isSel = this.selectedViewIds.has(id);
      const tr = document.createElement('tr');
      if (isSel) tr.classList.add('row-selected');
      tr.innerHTML = `
        <td class="col-check"><input type="checkbox" ${isSel ? 'checked' : ''} /></td>
        <td><button type="button" class="btn-row-graph" onclick="event.stopPropagation(); ViewsUI.openLayoutPreview({ viewId: ${id} })" title="Preview estimated column &amp; widget layout">Layout</button></td>
        <td class="mono-cell">${id}</td>
        <td>${escHtml(SwHubCloak.maskViewGroup(v.ViewGroupName))}</td>
        <td><strong>${escHtml(SwHubCloak.maskViewTitle(v.ViewTitle))}</strong></td>
        <td>${escHtml(v.ViewType || '-')}</td>
        <td class="mono-cell">${v.Columns || 0}</td>
        <td class="mono-cell">${v.ResourceCount || 0}</td>
      `;
      tr.addEventListener('click', (e) => this.handleViewRowClick(e, idx, id));
      tbody.appendChild(tr);
    });
  },

  async exportViews(all = false) {
    const ids = Array.from(this.selectedViewIds);
    if (!all && ids.length === 0) return;

    const label = all ? 'ALL Orion views' : `${ids.length} selected view(s)`;
    const btnSel = document.getElementById('btn-views-export-sel');
    const btnAll = document.getElementById('btn-views-export-all');
    const status = document.getElementById('views-export-status');
    btnSel.disabled = true;
    btnAll.disabled = true;
    status.textContent = `Exporting ${label} via bulk SWIS queries (Ludicrous Speed)...`;
    SwHubUI.log(`Starting Orion Views export (${label})...`);

    try {
      const res = await SwHubApi.postJson('/api/modules/views/export', all ? { exportAll: true } : { viewIds: ids });
      if (!res.ok) {
        status.textContent = `Export failed: ${SwHubCloak.maskFreeText(res.error)}`;
        SwHubUI.log(`Views export failed: ${res.error}`, 'err');
        return;
      }

      const d = res.data;
      status.innerHTML = `Exported <strong>${d.ViewCount}</strong> view(s) (${d.ResourceCount} resources) to <code>${escHtml(d.ArchiveName)}</code> (${d.SizeKB} KB) in ${(res.elapsedMs / 1000).toFixed(1)}s. <a class="credits-link" href="/api/modules/views/download?file=${encodeURIComponent(d.ArchiveName)}">Download .zip</a>`;
      SwHubUI.log(`Exported ${d.ViewCount} view(s) to ${d.ArchiveName} (${d.SizeKB} KB).`, 'ok');
      await this.loadArchives();
      SwHubUI.loadLogs();
    } catch (err) {
      status.textContent = `Network error: ${err.message}`;
      SwHubUI.log(`Views export network error: ${err.message}`, 'err');
    } finally {
      btnAll.disabled = false;
      this.updateExportButton();
    }
  },

  async loadArchives() {
    const box = document.getElementById('views-archives-list');
    try {
      const res = await SwHubApi.getJson('/api/modules/views/archives');
      if (!res.ok) return;
      this.archives = asArray(res.data?.Archives);
      setTextIfExists('views-archive-count', this.archives.length);
      setTextIfExists('views-arch-badge', `${this.archives.length} archive${this.archives.length === 1 ? '' : 's'}`);
      if (!box) return;

      if (this.archives.length === 0) {
        box.innerHTML = '<div class="empty-state">No .zip archives in exports/views/ yet. Export views on Tab 1 or click Upload Existing .zip.</div>';
        return;
      }

      box.innerHTML = this.archives.map(a => `
        <div class="views-arch-row ${this.activeArchive === a.name ? 'active' : ''}">
          <div>
            <div class="views-arch-name">${escHtml(a.name)}</div>
            <div class="views-arch-meta">${escHtml(a.modified)} &bull; ${escHtml(a.sizeKB)} KB</div>
          </div>
          <div class="views-arch-actions">
            <button type="button" class="btn-row-graph" onclick="ViewsUI.previewArchive('${escHtml(a.name)}')">Preview / Import</button>
            <a class="btn-row-graph" href="/api/modules/views/download?file=${encodeURIComponent(a.name)}">Download</a>
          </div>
        </div>
      `).join('');
    } catch (err) {
      SwHubUI.log(`Failed loading view archives: ${err.message}`, 'warn');
    }
  },

  async uploadArchive(inputEl) {
    const file = inputEl?.files?.[0];
    if (!file) return;
    const status = document.getElementById('views-import-status');
    status.textContent = `Uploading ${file.name}...`;

    try {
      const res = await fetch(`/api/modules/views/upload?fileName=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file
      });
      const data = await res.json();
      if (!data.ok) {
        status.textContent = `Upload failed: ${data.error}`;
        SwHubUI.log(`Archive upload failed: ${data.error}`, 'err');
        return;
      }
      SwHubUI.log(`Uploaded view archive: ${data.fileName} (${data.sizeKB} KB).`, 'ok');
      await this.loadArchives();
      await this.previewArchive(data.fileName);
    } catch (err) {
      status.textContent = `Upload error: ${err.message}`;
    } finally {
      inputEl.value = '';
    }
  },

  async previewArchive(archiveName) {
    this.activeArchive = archiveName;
    this.loadArchives();
    const status = document.getElementById('views-import-status');
    const tbody  = document.getElementById('views-preview-tbody');
    setTextIfExists('views-preview-title', `Dry-Run Preview: ${archiveName}`);
    status.textContent = `Unpacking ${archiveName} and checking against live Orion.Views...`;
    tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Inspecting archive...</td></tr>';

    try {
      const res = await SwHubApi.postJson('/api/modules/views/preview', { archiveName });
      if (!res.ok) {
        status.textContent = `Preview failed: ${SwHubCloak.maskFreeText(res.error)}`;
        tbody.innerHTML = `<tr><td colspan="8" class="empty-state">Error: ${escHtml(SwHubCloak.maskFreeText(res.error))}</td></tr>`;
        return;
      }

      this.previewRows = asArray(res.data?.Views);
      this.selectedPreviewKeys.clear();
      this.lastPreviewIdx = null;
      const newCount = this.previewRows.filter(r => !r.ExistsInOrion).length;
      const exCount  = this.previewRows.length - newCount;
      status.textContent = `Archive contains ${this.previewRows.length} view(s): ${newCount} NEW, ${exCount} already exist on ${SwHubCloak.maskServer(res.server)}.`;
      SwHubUI.log(`Previewed ${archiveName}: ${this.previewRows.length} view(s) (${newCount} new, ${exCount} existing).`, 'ok');
      this.renderPreviewTable();
    } catch (err) {
      status.textContent = `Preview error: ${err.message}`;
    }
  },

  updateImportButton() {
    const btn = document.getElementById('btn-views-import');
    if (!btn) return;
    const c = this.selectedPreviewKeys.size;
    if (SwHubCloak.enabled) {
      btn.disabled = true;
      btn.textContent = 'Import Locked (Cloak Mode)';
    } else {
      btn.disabled = (c === 0 || !this.activeArchive);
      btn.textContent = `Import Selected (${c})`;
    }
  },

  toggleMasterPreviewCheck(el) {
    if (el.checked) this.visiblePreviewRows.forEach(r => this.selectedPreviewKeys.add(r.Key));
    else this.visiblePreviewRows.forEach(r => this.selectedPreviewKeys.delete(r.Key));
    this.renderPreviewTable();
  },

  handlePreviewRowClick(e, idx, key) {
    if (e.target.closest('button')) return;
    const isCb = (e.target.type === 'checkbox');
    const targetState = isCb ? e.target.checked : !this.selectedPreviewKeys.has(key);

    if (e.shiftKey && this.lastPreviewIdx !== null) {
      const s = Math.min(this.lastPreviewIdx, idx);
      const end = Math.max(this.lastPreviewIdx, idx);
      for (let i = s; i <= end; i++) {
        const r = this.visiblePreviewRows[i];
        if (r) {
          if (targetState) this.selectedPreviewKeys.add(r.Key);
          else this.selectedPreviewKeys.delete(r.Key);
        }
      }
    } else {
      if (targetState) this.selectedPreviewKeys.add(key);
      else this.selectedPreviewKeys.delete(key);
    }

    this.lastPreviewIdx = idx;
    this.renderPreviewTable();
  },

  renderPreviewTable() {
    const tbody = document.getElementById('views-preview-tbody');
    if (!tbody) return;
    const q = (document.getElementById('views-preview-filter')?.value || '').trim().toLowerCase();

    const list = this.previewRows.filter(r => {
      if (!q) return true;
      const t = SwHubCloak.maskViewTitle(r.ViewTitle).toLowerCase();
      const g = SwHubCloak.maskViewGroup(r.ViewGroupName).toLowerCase();
      return t.includes(q) || g.includes(q) || String(r.ViewType || '').toLowerCase().includes(q) || String(r.Status || '').toLowerCase().includes(q);
    });

    this.visiblePreviewRows = list;
    this.updateImportButton();

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">No matching views in preview.</td></tr>';
      return;
    }

    tbody.innerHTML = '';
    list.forEach((r, idx) => {
      const isSel = this.selectedPreviewKeys.has(r.Key);
      const pillCls = (r.Status === 'IMPORTED') ? 'pill-added'
        : (r.Status === 'FAILED') ? 'pill-failed'
        : (r.Status === 'NEW') ? 'pill-up' : 'pill-dry';

      const tr = document.createElement('tr');
      if (isSel) tr.classList.add('row-selected');
      tr.innerHTML = `
        <td class="col-check"><input type="checkbox" ${isSel ? 'checked' : ''} /></td>
        <td><button type="button" class="btn-row-graph vl-preview-trigger" title="Preview estimated column &amp; widget layout from backup">Layout</button></td>
        <td><span class="sw-pill ${pillCls}">${escHtml(r.Status)}</span></td>
        <td>${escHtml(SwHubCloak.maskViewGroup(r.ViewGroupName))}</td>
        <td><strong>${escHtml(SwHubCloak.maskViewTitle(r.ViewTitle))}</strong></td>
        <td>${escHtml(r.ViewType || '-')}</td>
        <td class="mono-cell">${r.ResourceCount || 0}</td>
        <td class="mono-cell">${escHtml(SwHubCloak.maskFreeText(r.Message || ''))}</td>
      `;
      tr.querySelector('.vl-preview-trigger').addEventListener('click', (e) => {
        e.stopPropagation();
        this.openLayoutPreview({ archiveName: this.activeArchive, viewKey: r.Key });
      });
      tr.addEventListener('click', (e) => this.handlePreviewRowClick(e, idx, r.Key));
      tbody.appendChild(tr);
    });
  },

  // #region 04C-1. VIEW WIREFRAME LAYOUT PREVIEW MODAL
  async openLayoutPreview(opts) {
    this.ensureStage();
    const modal = document.getElementById('view-layout-modal');
    const body  = document.getElementById('vl-modal-body');
    const badges = document.getElementById('vl-header-badges');

    setTextIfExists('vl-modal-kicker', opts.archiveName ? `ARCHIVE WIREFRAME • ${opts.archiveName}` : 'LIVE ORION VIEW WIREFRAME');
    setTextIfExists('vl-modal-title', 'Loading layout blueprint...');
    badges.innerHTML = '';
    body.innerHTML = '<div class="swhub-chart-loading">Building column &amp; widget wireframe...</div>';
    modal.classList.remove('hidden');

    try {
      const res = await SwHubApi.postJson('/api/modules/views/layout', opts);
      if (!res.ok) {
        body.innerHTML = `<div class="swhub-chart-empty">Could not load layout: ${escHtml(SwHubCloak.maskFreeText(res.error))}</div>`;
        return;
      }
      this.lastLayoutData = res.data;
      this.renderLayoutBlueprint(res.data);
    } catch (err) {
      body.innerHTML = `<div class="swhub-chart-empty">Network error: ${escHtml(err.message)}</div>`;
    }
  },

  rerenderLayoutModal() {
    const modal = document.getElementById('view-layout-modal');
    if (modal && !modal.classList.contains('hidden') && this.lastLayoutData) {
      this.renderLayoutBlueprint(this.lastLayoutData);
    }
  },

  closeLayoutModal() {
    const modal = document.getElementById('view-layout-modal');
    if (modal) modal.classList.add('hidden');
  },

  buildWidgetSkeleton(kind) {
    switch (kind) {
      case 'chart':
        return `
          <svg class="vl-skel-svg" viewBox="0 0 200 44" preserveAspectRatio="none">
            <path d="M0,36 L25,28 L55,32 L85,14 L115,22 L148,10 L178,18 L200,8 L200,44 L0,44 Z" fill="rgba(0,115,174,0.14)" />
            <polyline points="0,36 25,28 55,32 85,14 115,22 148,10 178,18 200,8" fill="none" stroke="#0073ae" stroke-width="2" />
            <polyline points="0,40 30,35 65,37 95,26 130,30 165,24 200,20" fill="none" stroke="#f99d1c" stroke-width="1.6" />
          </svg>`;
      case 'table':
        return `
          <div class="vl-skel-table">
            <div class="vl-skel-th"></div>
            <div class="vl-skel-tr"></div>
            <div class="vl-skel-tr alt"></div>
            <div class="vl-skel-tr"></div>
          </div>`;
      case 'html':
        return `<div class="vl-skel-html"><span>&lt;/&gt;</span> Custom HTML / Script Widget</div>`;
      case 'gauge':
        return `
          <div class="vl-skel-gauge">
            <svg viewBox="0 0 80 42" width="76" height="40">
              <path d="M10,36 A30,30 0 0,1 70,36" fill="none" stroke="#e2e8f0" stroke-width="7" stroke-linecap="round" />
              <path d="M10,36 A30,30 0 0,1 55,11" fill="none" stroke="#28a745" stroke-width="7" stroke-linecap="round" />
            </svg>
            <div class="vl-skel-gauge-bars"><span></span><span style="width:70%"></span></div>
          </div>`;
      case 'tree':
        return `
          <div class="vl-skel-tree">
            <div class="vl-tree-l1"></div>
            <div class="vl-tree-l2"></div>
            <div class="vl-tree-l2" style="width:62%"></div>
            <div class="vl-tree-l1" style="width:74%"></div>
          </div>`;
      case 'map':
        return `
          <svg class="vl-skel-svg" viewBox="0 0 200 44">
            <line x1="35" y1="22" x2="100" y2="12" stroke="#94a3b8" stroke-width="1.5" />
            <line x1="100" y1="12" x2="165" y2="22" stroke="#94a3b8" stroke-width="1.5" />
            <line x1="35" y1="22" x2="100" y2="34" stroke="#94a3b8" stroke-width="1.5" />
            <line x1="100" y1="34" x2="165" y2="22" stroke="#94a3b8" stroke-width="1.5" />
            <circle cx="35" cy="22" r="5" fill="#28a745" />
            <circle cx="100" cy="12" r="6" fill="#0073ae" />
            <circle cx="100" cy="34" r="5" fill="#f99d1c" />
            <circle cx="165" cy="22" r="5" fill="#28a745" />
          </svg>`;
      case 'kpi':
        return `
          <div class="vl-skel-kpi">
            <div><span></span></div><div><span></span></div><div><span></span></div>
          </div>`;
      default:
        return `
          <div class="vl-skel-generic">
            <div style="width:85%"></div>
            <div style="width:65%"></div>
            <div style="width:74%"></div>
          </div>`;
    }
  },

  renderLayoutBlueprint(d) {
    const body   = document.getElementById('vl-modal-body');
    const badges = document.getElementById('vl-header-badges');

    const dispTitle = SwHubCloak.maskViewTitle(d.ViewTitle);
    const dispGroup = SwHubCloak.maskViewGroup(d.ViewGroupName);
    const srcLabel  = (d.Source === 'archive')
      ? `ARCHIVE • ${d.ArchiveName}`
      : `LIVE ORION VIEW • ViewID ${d.ViewID}`;

    setTextIfExists('vl-modal-kicker', `${srcLabel} • Group: ${dispGroup}`);
    setTextIfExists('vl-modal-title', dispTitle);

    const resList = asArray(d.Resources);
    const badgeParts = [
      `<span class="sw-tag sw-tag-blue">${escHtml(d.ViewType || 'Classic View')}</span>`,
      `<span class="sw-tag sw-tag-neutral">${d.Columns} Col${d.Columns === 1 ? '' : 's'} &bull; ${resList.length} Widget${resList.length === 1 ? '' : 's'}</span>`
    ];
    if (d.NOCView) {
      badgeParts.push(`<span class="sw-tag sw-tag-warn">NOC VIEW${d.NOCInterval ? ` (${d.NOCInterval}s)` : ''}</span>`);
    }
    if (d.HasCondition) {
      badgeParts.push(`<span class="sw-tag sw-tag-warn">VIEW LIMITATION</span>`);
    }
    badges.innerHTML = badgeParts.join('');

    const colCount = Math.max(1, Number(d.Columns) || 1);
    const rawWidths = asArray(d.ColumnWidths).slice(0, colCount).map(w => Number(w) || 0);
    const hasCustomWidths = rawWidths.some(w => w > 0);
    const fallbackWidth = Math.round(rawWidths.filter(w => w > 0).reduce((a, b) => a + b, 0) / Math.max(1, rawWidths.filter(w => w > 0).length)) || 450;
    const gridTemplate = rawWidths.map(w => {
      const weight = hasCustomWidths ? Math.max(180, w || fallbackWidth) : 1;
      return `minmax(180px, ${weight}fr)`;
    }).join(' ');

    const byCol = Array.from({ length: colCount }, () => []);
    resList.forEach(r => {
      const idx = Math.max(0, Math.min(colCount - 1, (Number(r.ViewColumn) || 1) - 1));
      byCol[idx].push(r);
    });

    const tabs = asArray(d.GroupTabs);
    let tabRailHtml = '';
    if (tabs.length > 1) {
      const tabBtns = tabs.map((t, tIdx) => {
        const tLabel = SwHubCloak.maskViewTitle(t.ViewTitle);
        return `<button type="button" class="vl-group-tab ${t.IsCurrent ? 'active' : ''}" data-tab-idx="${tIdx}">${escHtml(tLabel)}</button>`;
      }).join('');
      tabRailHtml = `
        <aside class="vl-tab-rail">
          <div class="vl-tab-rail-head">${escHtml(dispGroup)}</div>
          ${tabBtns}
        </aside>`;
    }

    const colsHtml = byCol.map((widgets, cIdx) => {
      const widthPx = rawWidths[cIdx] > 0 ? `${rawWidths[cIdx]}px` : 'Auto';
      const cards = widgets.length === 0
        ? '<div class="vl-col-empty">Empty column</div>'
        : widgets.map(w => {
            const wTitle = SwHubCloak.enabled ? SwHubCloak.maskFreeText(w.ResourceTitle || w.ResourceName || 'Widget') : (w.ResourceTitle || w.ResourceName || 'Widget');
            const wSub   = SwHubCloak.enabled ? SwHubCloak.maskFreeText(w.ResourceSubTitle || '') : (w.ResourceSubTitle || '');
            const fileShort = String(w.ResourceFile || '').split(/[\\/]/).pop() || w.ResourceName || '';
            return `
              <div class="vl-widget-card" title="${escHtml(w.ResourceFile || w.ResourceName || '')}">
                <div class="vl-widget-head">
                  <div class="vl-widget-title">${escHtml(wTitle)}</div>
                  <span class="vl-widget-kind">${escHtml(w.Kind || 'widget')}</span>
                </div>
                ${wSub ? `<div class="vl-widget-sub">${escHtml(wSub)}</div>` : ''}
                <div class="vl-widget-body">${this.buildWidgetSkeleton(w.Kind)}</div>
                ${fileShort ? `<div class="vl-widget-foot">${escHtml(fileShort)}</div>` : ''}
              </div>`;
          }).join('');

      return `
        <div class="vl-column">
          <div class="vl-col-header">Column ${cIdx + 1} <span>(${widthPx} &bull; ${widgets.length})</span></div>
          <div class="vl-col-stack">${cards}</div>
        </div>`;
    }).join('');

    body.innerHTML = `
      <div class="vl-browser-frame">
        <div class="vl-mock-orion-bar">
          <span class="vl-mock-dot"></span>
          <span class="vl-mock-title">${escHtml(dispTitle)}</span>
          <span class="vl-mock-sub">${escHtml(dispGroup)}</span>
        </div>
        <div class="vl-canvas-shell ${tabs.length > 1 ? 'has-tabs' : ''}">
          ${tabRailHtml}
          <div class="vl-columns-grid" style="grid-template-columns: ${gridTemplate};">
            ${colsHtml}
          </div>
        </div>
      </div>
    `;

    if (tabs.length > 1) {
      body.querySelectorAll('.vl-group-tab').forEach(btn => {
        btn.addEventListener('click', () => {
          const t = tabs[Number(btn.dataset.tabIdx)];
          if (!t || t.IsCurrent) return;
          if (d.Source === 'archive') {
            this.openLayoutPreview({ archiveName: d.ArchiveName, viewKey: t.Key });
          } else {
            this.openLayoutPreview({ viewId: Number(t.ViewID) });
          }
        });
      });
    }
  },
  // #endregion 04C-1. VIEW WIREFRAME LAYOUT PREVIEW MODAL

  async commitImport() {
    if (SwHubCloak.enabled) {
      alert('Live view imports are locked while Cloak / Demo Mode is active.');
      return;
    }

    const keys = Array.from(this.selectedPreviewKeys);
    if (keys.length === 0 || !this.activeArchive) return;

    const policy = document.getElementById('views-conflict-policy').value;
    const srv    = SwHubState.lastConn?.rawServer || SwHubState.health?.orionServer || 'Orion';
    const warnExtra = (policy === 'Replace')
      ? '\n\nWARNING: "Replace Existing Resources" will DELETE existing widgets on matching views before restoring from backup!'
      : '';

    const ok = confirm(`IMPORT ${keys.length} view(s) from "${this.activeArchive}" into "${srv}"?\n\nConflict policy: ${policy}${warnExtra}`);
    if (!ok) return;

    const btn    = document.getElementById('btn-views-import');
    const status = document.getElementById('views-import-status');
    btn.disabled = true;
    btn.textContent = 'Importing...';
    status.textContent = `Importing ${keys.length} view(s) into ${srv}...`;
    SwHubUI.log(`Importing ${keys.length} view(s) from ${this.activeArchive} (policy=${policy})...`, 'warn');

    try {
      const res = await SwHubApi.postJson('/api/modules/views/import', {
        archiveName: this.activeArchive,
        selectedKeys: keys,
        conflictPolicy: policy,
        commit: true
      });

      if (!res.ok) {
        status.textContent = `Import failed: ${res.error}`;
        SwHubUI.log(`Views import failed: ${res.error}`, 'err');
        return;
      }

      const d = res.data;
      const byKey = new Map(asArray(d.Results).map(x => [x.Key, x]));
      this.previewRows.forEach(r => {
        if (byKey.has(r.Key)) {
          const upd = byKey.get(r.Key);
          r.Status  = upd.Status;
          r.Message = upd.Message;
          if (upd.Status === 'IMPORTED' || upd.Status === 'SKIPPED') {
            this.selectedPreviewKeys.delete(r.Key);
          }
        }
      });

      status.textContent = `Import complete in ${(res.elapsedMs / 1000).toFixed(1)}s - Imported: ${d.ImportedCount}, Skipped: ${d.SkippedCount}, Failed: ${d.FailedCount}.`;
      SwHubUI.log(`Views import finished: ${d.ImportedCount} imported, ${d.SkippedCount} skipped, ${d.FailedCount} failed.`, d.FailedCount > 0 ? 'warn' : 'ok');

      this.viewsLoaded = false;
      this.renderPreviewTable();
      SwHubUI.loadLogs();
    } catch (err) {
      status.textContent = `Import network error: ${err.message}`;
    } finally {
      this.updateImportButton();
    }
  }
};
// #endregion 04C. MODULE CONTROLLER - ORION VIEWS IMPORT / EXPORT & WIREFRAME BLUEPRINT

// #region 05. BOOTSTRAP & KEYBOARD SHORTCUTS
window.addEventListener('DOMContentLoaded', async () => {
  SwHubCloak.ensureToggleButton();
  SwHubUI.log('Initializing SW-Hub Web Console...');

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      SwHubUI.closeCreditsModal();
      SwHubUI.closePermsModal();
      ViewsUI.closeLayoutModal();
    }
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