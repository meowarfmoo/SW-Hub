// ============================================================================
// web/assets/swhub-views.js
// "I've seen things you people wouldn't believe... 963 classic Orion views
// on fire off the shoulder of Orion."
// Controller for Orion Views Import / Export Manager & Wireframe Blueprints.
// Powered by Marc Netterfield's (mesverrum) ViewExporter / ViewImporter engine.
// ============================================================================

// #region 01. STATE & STAGE INJECTION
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

  // Self-injects the entire two-tab Views stage + Wireframe modal so index.html
  // never has to know what kind of dashboard hoarder you really are.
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
  // #endregion 01. STATE & STAGE INJECTION

  // #region 02. TAB 1 - LIVE VIEWS BROWSER & BULK ZIP EXPORT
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

  // Packs selected views (or the entire Orion museum) into one tidy .zip via 3 bulk queries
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
  // #endregion 02. TAB 1 - LIVE VIEWS BROWSER & BULK ZIP EXPORT

  // #region 03. TAB 2 - LOCAL ARCHIVES, UPLOAD & DRY-RUN IMPORT PREVIEW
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

  // Lets you drop in an older standalone Export-OrionViews.ps1 .zip straight from your desktop/Dropbox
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

  // Unpacks in %TEMP% and diffs against live Orion so you don't accidentally clobber the NOC wallboard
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
  // #endregion 03. TAB 2 - LOCAL ARCHIVES, UPLOAD & DRY-RUN IMPORT PREVIEW

  // #region 04. WIREFRAME LAYOUT BLUEPRINT MODAL (LIVE & OFFLINE)
  // "Help me, Obi-Wan Kenobi. Which of these four 'Network Summary' views is the real one?"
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

  // Tiny stunt-double graphics so you can tell a bandwidth chart from a Custom HTML franken-widget at a glance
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

    // Honor Orion's real Column1Width..Column6Width proportions (clamped so thin columns don't vanish)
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

    // Let users hop sideways across sibling tabs in the same ViewGroup without closing the modal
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
  // #endregion 04. WIREFRAME LAYOUT BLUEPRINT MODAL (LIVE & OFFLINE)

  // #region 05. LIVE IMPORT COMMIT (HANDLE WITH CARE)
  // "Hold onto your butts." - Pushes selected views & resources back into Orion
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

      // Force Tab 1 to refresh next time so any newly created or restored views show up
      this.viewsLoaded = false;
      this.renderPreviewTable();
      SwHubUI.loadLogs();
    } catch (err) {
      status.textContent = `Import network error: ${err.message}`;
    } finally {
      this.updateImportButton();
    }
  }
  // #endregion 05. LIVE IMPORT COMMIT (HANDLE WITH CARE)
};