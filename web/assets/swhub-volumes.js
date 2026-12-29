// ============================================================================
// web/assets/swhub-volumes.js
// "We're gonna need a bigger disk... or fewer orphaned mount points."
// Controller for Volume Explorer & Audit: capacity bars, stale/orphaned mount
// presets, Volume Custom Property filters, synchronized zoom SVG history charts,
// Saved Presets, CSV/PNG Exports, and Dry-Run-first volume cleanup.
// ============================================================================

// #region 01. TELEMETRY COLUMN DEFINITIONS & AUDIT PRESETS
const VOL_TELEMETRY_DEFS = [
  { key: 'CapacityBar',          label: 'Capacity',    type: 'capbar', defaultOn: true },
  { key: 'VolumeSpaceAvailable', label: 'Free',        type: 'bytes',  defaultOn: true },
  { key: 'VolumeResponding',     label: 'Responding',  type: 'resp',   defaultOn: true },
  { key: 'SyncAgeMinutes',       label: 'Last Sync',   type: 'age',    defaultOn: true },
  { key: 'AuditFlags',           label: 'Audit Flags', type: 'flags',  defaultOn: true },
  { key: 'VolumeSpaceUsed',      label: 'Used',        type: 'bytes',  defaultOn: false },
  { key: 'VolumeSize',           label: 'Total Size',  type: 'bytes',  defaultOn: false },
  { key: 'StatCollection',       label: 'Poll',        type: 'poll',   defaultOn: false },
  { key: 'Vendor',               label: 'Node Vendor', type: 'text',   defaultOn: false }
];

const VOL_AUDIT_PRESETS = [
  { key: '',             label: 'All Volumes',          summaryKey: null },
  { key: 'AnyIssue',     label: 'Any Issue',            summaryKey: null },
  { key: 'Orphaned',     label: 'Orphaned Mounts',      summaryKey: 'Orphaned' },
  { key: 'Unresponsive', label: 'Unresponsive / Down',  summaryKey: 'Unresponsive' },
  { key: 'StaleSync',    label: 'Stale Sync',           summaryKey: 'StaleSync' },
  { key: 'CriticalCap',  label: 'Critical (>= 90%)',    summaryKey: 'CriticalCap' },
  { key: 'WarningCap',   label: 'Warning (80-89%)',     summaryKey: 'WarningCap' },
  { key: 'ZeroSize',     label: 'Zero-Size / Unpolled', summaryKey: 'ZeroSize' }
];

const VolumeUI = {
  stageInjected: false,
  schema: [],
  schemaLoaded: false,
  valuesCache: new Map(),
  cpFilters: [],
  selectedCpCols: new Set(),
  selectedTelemetryCols: new Set(VOL_TELEMETRY_DEFS.filter(c => c.defaultOn).map(c => c.key)),
  auditPreset: '',
  issueSummary: null,

  rows: [],
  visibleRows: [],
  includedCpFields: [],
  sortField: 'Node',
  sortAsc: true,

  selectedVolIds: new Set(),
  lastClickedIdx: null,
  expandedVolIds: new Set(),
  gridOpen: false,
  graphMinutes: 4320,
  graphMetric: 'volUtil',
  graphFitMode: 'auto',
  graphZoomRange: null,
  metricCache: new Map(),

  cleanupPreview: null,
  // #endregion 01. TELEMETRY COLUMN DEFINITIONS & AUDIT PRESETS

  // #region 02. STAGE DOM INJECTION, PRESETS & COLUMN PICKERS
  ensureStage() {
    if (this.stageInjected || document.getElementById('stage-search-volumes')) {
      this.stageInjected = true;
      return;
    }

    const viewMod = document.getElementById('view-module');
    const generic = document.getElementById('stage-generic');
    if (!viewMod) return;

    const stage = document.createElement('div');
    stage.id = 'stage-search-volumes';
    stage.className = 'hidden';
    stage.innerHTML = `
      <!-- Panel 1: Volume Explorer & Audit Filters -->
      <div class="sw-panel">
        <div class="panel-header">
          <div class="panel-header-left">
            <h2>1. Volume Explorer &amp; Audit Filters</h2>
            <span class="sw-tag sw-tag-blue" id="vol-schema-badge">0 Volume CPs loaded</span>
          </div>
          <div class="panel-header-right">
            <button class="sw-btn sw-btn-secondary" onclick="VolumeUI.loadSchema(true)" title="Re-query Orion.CustomProperty for newly added Volume CPs or values">Refresh CP Schema</button>
          </div>
        </div>
        <div class="panel-body">
          <div class="vol-audit-bar" id="vol-audit-pills"></div>

          <div class="swhub-preset-bar" id="vol-preset-bar">
            <span class="preset-label">Saved Presets:</span>
            <select id="vol-preset-select" class="ifs-graph-select" onchange="VolumeUI.applySelectedPreset()">
              <option value="">-- Select Saved Preset --</option>
            </select>
            <button type="button" class="sw-btn-mini" onclick="VolumeUI.saveCurrentPreset()">Save</button>
            <button type="button" class="sw-btn-mini" onclick="VolumeUI.deleteSelectedPreset()">Delete</button>
            <button type="button" class="sw-btn-mini" onclick="VolumeUI.exportPresets()">Export JSON</button>
            <button type="button" class="sw-btn-mini" onclick="document.getElementById('vol-preset-file').click()">Import JSON</button>
            <input type="file" id="vol-preset-file" accept=".json" class="hidden" onchange="VolumeUI.importPresets(this)" />
          </div>

          <div class="filter-grid">
            <div class="form-row">
              <label for="vol-node">Node Caption</label>
              <input type="text" id="vol-node" placeholder="e.g. %sql% OR app-[0-9] (AND / OR / NOT)" />
            </div>
            <div class="form-row">
              <label for="vol-caption">Volume Caption / Mount</label>
              <input type="text" id="vol-caption" placeholder="e.g. %C:\\% OR %/var% OR %Data%" />
            </div>
            <div class="form-row">
              <label for="vol-vendor">Vendor</label>
              <input type="text" id="vol-vendor" list="hub-vendors-list" placeholder="e.g. Windows OR Linux" />
            </div>
            <div class="form-row">
              <label for="vol-type">Volume Type</label>
              <select id="vol-type">
                <option value="">All Volume Types</option>
                <option value="StorageOnly" selected>Storage Disks Only (Fixed / Mount / Net)</option>
                <option value="Fixed Disk">Fixed Disk</option>
                <option value="Mount Point">Mount Point</option>
                <option value="Network Disk">Network Disk</option>
                <option value="NonDisk">Non-Disk (RAM / Virtual Mem / CD)</option>
              </select>
            </div>
            <div class="form-row">
              <label for="vol-status">Volume Status</label>
              <select id="vol-status">
                <option value="">All Statuses</option>
                <option value="Up">Up Only</option>
                <option value="Warning">Warning Only</option>
                <option value="Critical">Critical Only</option>
                <option value="Down">Down Only</option>
                <option value="Unknown">Unknown Only</option>
                <option value="Unmanaged">Unmanaged Only</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div class="form-row">
              <label for="vol-min-pct">Min % Used</label>
              <select id="vol-min-pct">
                <option value="-1">Any Utilization</option>
                <option value="50">50%+</option>
                <option value="75">75%+</option>
                <option value="80">80%+ (Warning)</option>
                <option value="90">90%+ (Critical)</option>
                <option value="95">95%+</option>
              </select>
            </div>
            <div class="form-row">
              <label for="vol-stale-mins">Stale Sync Cutoff</label>
              <select id="vol-stale-mins">
                <option value="360">6 Hours</option>
                <option value="1440" selected>24 Hours (Default)</option>
                <option value="4320">3 Days</option>
                <option value="10080">7 Days</option>
                <option value="43200">30 Days</option>
              </select>
            </div>
            <div class="form-row">
              <label for="vol-max">Max Rows</label>
              <select id="vol-max">
                <option value="100">100</option>
                <option value="250" selected>250</option>
                <option value="500">500</option>
                <option value="1000">1000</option>
              </select>
            </div>
          </div>

          <!-- Collapsible Volume CP Filter Builder -->
          <details class="cp-col-picker" id="vol-cp-builder-details">
            <summary>Volume Custom Property Filter Builder (<span id="vol-cp-filter-count">0</span> active)</summary>
            <div class="cp-builder-inner">
              <div class="cp-builder-row">
                <select id="vol-cp-field" onchange="VolumeUI.onCpFieldChange()">
                  <option value="">-- Select Volume CP --</option>
                </select>
                <select id="vol-cp-op" onchange="VolumeUI.onCpOpChange()">
                  <option value="LIKE">Contains / LIKE</option>
                  <option value="EQ">Equals</option>
                  <option value="BLANK">Is Blank / Null</option>
                  <option value="NOT_BLANK">Is Not Blank</option>
                </select>
                <input type="text" id="vol-cp-val" list="vol-cp-datalist" placeholder="Type or pick a live CP value..." />
                <datalist id="vol-cp-datalist"></datalist>
                <button class="sw-btn sw-btn-secondary" onclick="VolumeUI.addCpFilter()">+ Add CP Filter</button>
              </div>
              <div class="cp-field-hint" id="vol-cp-hint">Select a Volume Custom Property to see its data type and live value suggestions.</div>
            </div>
          </details>
          <div class="cp-chips" id="vol-cp-chips"></div>

          <!-- Collapsible Telemetry Columns Picker -->
          <details class="cp-col-picker">
            <summary>Choose Visible Telemetry &amp; Audit Columns (<span id="vol-tel-col-count">5</span> selected)</summary>
            <div class="cp-col-toolbar">
              <button class="sw-btn-mini" onclick="VolumeUI.selectAllTelemetryCols()">All</button>
              <button class="sw-btn-mini" onclick="VolumeUI.resetDefaultTelemetryCols()">Defaults</button>
              <button class="sw-btn-mini" onclick="VolumeUI.clearTelemetryCols()">None</button>
              <span class="panel-hint">Capacity bars, free space, sync age, and audit flags straight from Orion.Volumes.</span>
            </div>
            <div class="cp-col-grid" id="vol-tel-col-grid"></div>
          </details>

          <!-- Collapsible Dynamic Volume CP Columns Picker -->
          <details class="cp-col-picker">
            <summary>Choose Visible Volume CP Columns (<span id="vol-col-count">0</span> selected)</summary>
            <div class="cp-col-toolbar">
              <button class="sw-btn-mini" onclick="VolumeUI.selectAllCpCols()">All</button>
              <button class="sw-btn-mini" onclick="VolumeUI.clearCpCols()">None</button>
              <span class="panel-hint">Filtered CPs are always included automatically.</span>
            </div>
            <div class="cp-col-grid" id="vol-cp-col-grid"></div>
          </details>

          <div class="filter-actions">
            <button class="sw-btn sw-btn-primary" id="btn-vol-search" onclick="VolumeUI.runSearch()">Search Volumes</button>
            <button class="sw-btn sw-btn-secondary" onclick="VolumeUI.clearAll()">Clear Filters</button>
            <span class="scan-status-text" id="vol-status-meta">Ready. Enter filters or pick an Audit preset and click Search Volumes.</span>
          </div>
        </div>
      </div>

      <!-- Panel 2: Matching Monitored Volumes, Graphs & Dry-Run Cleanup -->
      <div class="sw-panel">
        <div class="panel-header">
          <div class="panel-header-left">
            <h2>2. Matching Monitored Volumes</h2>
            <span class="sw-tag sw-tag-neutral" id="vol-count-badge">0 shown</span>
            <span class="sw-tag sw-tag-blue" id="vol-selected-badge">0 selected</span>
          </div>
          <div class="panel-header-right">
            <button class="sw-btn sw-btn-secondary" id="btn-vol-preview-del" onclick="VolumeUI.previewRemoval()" disabled title="Preview stale/orphaned volume removal safely without touching Orion">Preview Removal (Dry-Run)</button>
            <button class="sw-btn sw-btn-commit" id="btn-vol-commit-del" onclick="VolumeUI.commitRemoval()" disabled title="Remove selected volumes from Orion.Volumes (requires AllowNodeManagement)">Commit Removal (0)</button>
          </div>
        </div>

        <!-- Dry-Run / Commit Cleanup Preview Drawer -->
        <div id="vol-cleanup-panel" class="vol-cleanup-panel hidden"></div>

        <!-- Graph Toolbar -->
        <div id="vol-graph-toolbar" class="ifs-graph-toolbar">
          <div class="ifs-graph-bar-group">
            <button type="button" id="btn-vol-graph-selected" class="sw-btn sw-btn-primary" disabled onclick="VolumeUI.openGraphGrid()">
              Graph Selected (0)
            </button>
            <button type="button" class="sw-btn sw-btn-secondary" onclick="VolumeUI.selectFlaggedVisible()" title="Select all visible volumes that have one or more audit flags">
              Select Flagged Visible
            </button>
            <button type="button" class="sw-btn sw-btn-secondary" onclick="VolumeUI.clearSelection()">
              Clear Selection
            </button>
          </div>
          <div class="ifs-graph-bar-group">
            <label class="ifs-graph-label">Metric:
              <select id="vol-graph-metric" class="ifs-graph-select" onchange="VolumeUI.onGraphOptionsChange()">
                <option value="volUtil" selected>Disk Used %</option>
                <option value="volSpace">Used vs Total Size</option>
              </select>
            </label>
            <label class="ifs-graph-label">Timeframe:
              <select id="vol-graph-minutes" class="ifs-graph-select" onchange="VolumeUI.onGraphOptionsChange()">
                <option value="60">1 Hour</option>
                <option value="360">6 Hours</option>
                <option value="1440">24 Hours</option>
                <option value="4320" selected>3 Days (Default)</option>
                <option value="10080">7 Days</option>
                <option value="20160">14 Days</option>
                <option value="43200">30 Days</option>
              </select>
            </label>
            <label class="ifs-graph-label" title="Aligns chart buckets with each volume's StatCollection polling interval.">Polling Fit:
              <select id="vol-graph-fit" class="ifs-graph-select" onchange="VolumeUI.onGraphFitChange()">
                <option value="auto" selected>Auto-Fit (Polling-Aware)</option>
                <option value="raw">Raw (Connect All)</option>
                <option value="15">15-Min Buckets</option>
                <option value="30">30-Min Buckets</option>
                <option value="60">1-Hour Buckets</option>
              </select>
            </label>
          </div>
        </div>

        <!-- Multi-Volume Graph Grid -->
        <div id="vol-graph-grid-panel" class="ifs-graph-grid-panel hidden">
          <div class="ifs-grid-header">
            <div>
              <strong id="vol-grid-title">Multi-Volume Graph Grid</strong>
              <span class="ifs-grid-sub" id="vol-grid-sub"></span>
            </div>
            <div class="panel-header-right">
              <button type="button" id="btn-vol-grid-reset-zoom" class="sw-btn sw-btn-secondary hidden" onclick="VolumeUI.setGraphZoom(null)">Reset Zoom</button>
              <button type="button" class="sw-btn sw-btn-secondary" onclick="VolumeUI.exportGridPng()" title="Stitch all visible Graph Grid charts into one PNG download">Export Grid PNG</button>
              <button type="button" class="sw-btn sw-btn-secondary" onclick="VolumeUI.closeGraphGrid()">Close Graph Grid</button>
            </div>
          </div>
          <div id="vol-grid-cards" class="ifs-grid-cards"></div>
        </div>

        <div class="table-toolbar">
          <input type="text" id="vol-table-filter" class="toolbar-search" placeholder="Instant filter across Node, IP, Volume Caption, Type, Audit Flags, or CP values..." oninput="VolumeUI.renderTable()" />
          <button type="button" class="sw-btn sw-btn-secondary" onclick="VolumeUI.exportCsv()" title="Download currently filtered &amp; visible columns as CSV">Export CSV</button>
          <span class="toolbar-tip">Tip: Click any row &bull; Shift+Click for range select &bull; Graph Grid caps at 25 volumes</span>
        </div>

        <div class="table-wrap">
          <table class="sw-table" id="vol-table">
            <thead id="vol-thead"></thead>
            <tbody id="vol-tbody">
              <tr><td class="empty-state">Run a search or click an Audit preset above to inspect monitored volumes, capacity telemetry, and stale/orphaned mounts.</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;

    if (generic) viewMod.insertBefore(stage, generic);
    else viewMod.appendChild(stage);

    ['vol-node', 'vol-caption', 'vol-vendor'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('keydown', e => { if (e.key === 'Enter') VolumeUI.runSearch(); });
    });
    const cpValEl = document.getElementById('vol-cp-val');
    if (cpValEl) cpValEl.addEventListener('keydown', e => { if (e.key === 'Enter') VolumeUI.addCpFilter(); });

    this.stageInjected = true;
    this.renderAuditPills();
    this.renderPresetBar();
    this.renderTelemetryColumnPicker();
  },

  renderPresetBar() {
    const sel = document.getElementById('vol-preset-select');
    if (!sel || typeof SwHubPresets === 'undefined') return;
    const items = SwHubPresets.list('volumes');
    const curVal = sel.value;
    sel.innerHTML = '<option value="">-- Select Saved Preset --</option>' +
      items.map(p => `<option value="${escHtml(p.name)}">${escHtml(p.name)}</option>`).join('');
    if (items.some(p => p.name === curVal)) sel.value = curVal;
  },

  saveCurrentPreset() {
    if (typeof SwHubPresets === 'undefined') return;
    const name = prompt('Enter a name for this Volume Explorer preset:');
    if (!name || !name.trim()) return;

    const state = {
      nodeCaptionLike:       SwHubCloak.getInputRealValue('vol-node').trim(),
      volumeCaptionLike:     SwHubCloak.getInputRealValue('vol-caption').trim(),
      vendor:                document.getElementById('vol-vendor')?.value.trim() || '',
      volumeTypeFilter:      document.getElementById('vol-type')?.value || '',
      statusFilter:          document.getElementById('vol-status')?.value || '',
      auditPreset:           this.auditPreset || '',
      minPercentUsed:        document.getElementById('vol-min-pct')?.value || '-1',
      staleMinutes:          document.getElementById('vol-stale-mins')?.value || '1440',
      maxRows:               document.getElementById('vol-max')?.value || '250',
      cpFilters:             this.cpFilters,
      selectedCpCols:        Array.from(this.selectedCpCols),
      selectedTelemetryCols: Array.from(this.selectedTelemetryCols)
    };

    SwHubPresets.save('volumes', name.trim(), state);
    this.renderPresetBar();
    document.getElementById('vol-preset-select').value = name.trim();
    SwHubUI.log(`Saved Volume preset '${name.trim()}'.`, 'ok');
  },

  applySelectedPreset() {
    const sel = document.getElementById('vol-preset-select');
    if (!sel || !sel.value) return;
    const preset = SwHubPresets.list('volumes').find(p => p.name === sel.value);
    if (!preset) return;
    const s = preset.state;

    const setInput = (id, val) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.value = val || '';
      delete el.dataset.realVal;
      delete el.dataset.cloakedDisplay;
    };

    setInput('vol-node', s.nodeCaptionLike);
    setInput('vol-caption', s.volumeCaptionLike);
    setInput('vol-vendor', s.vendor);
    if (document.getElementById('vol-type')) document.getElementById('vol-type').value = s.volumeTypeFilter ?? 'StorageOnly';
    if (document.getElementById('vol-status')) document.getElementById('vol-status').value = s.statusFilter || '';
    if (document.getElementById('vol-min-pct')) document.getElementById('vol-min-pct').value = s.minPercentUsed ?? '-1';
    if (document.getElementById('vol-stale-mins')) document.getElementById('vol-stale-mins').value = s.staleMinutes || '1440';
    if (document.getElementById('vol-max')) document.getElementById('vol-max').value = s.maxRows || '250';

    this.auditPreset = s.auditPreset || '';
    this.cpFilters = Array.isArray(s.cpFilters) ? s.cpFilters.map(f => ({ ...f })) : [];
    if (Array.isArray(s.selectedCpCols)) {
      this.selectedCpCols = new Set(s.selectedCpCols);
      this.renderCpColumnPicker();
    }
    if (Array.isArray(s.selectedTelemetryCols)) {
      this.selectedTelemetryCols = new Set(s.selectedTelemetryCols);
      this.renderTelemetryColumnPicker();
    }

    if (SwHubCloak.enabled) SwHubCloak.syncFilterInputs();
    this.renderAuditPills();
    this.renderCpChips();
    SwHubUI.log(`Loaded Volume preset '${preset.name}'.`, 'info');
    this.runSearch();
  },

  deleteSelectedPreset() {
    const sel = document.getElementById('vol-preset-select');
    if (!sel || !sel.value) return;
    if (!confirm(`Delete saved preset '${sel.value}'?`)) return;
    SwHubPresets.remove('volumes', sel.value);
    this.renderPresetBar();
    SwHubUI.log(`Deleted Volume preset '${sel.value}'.`, 'warn');
  },

  exportPresets() {
    if (!SwHubPresets.exportJson('volumes', 'swhub-volume-presets')) {
      alert('No saved Volume presets to export yet.');
    }
  },

  async importPresets(inputEl) {
    const file = inputEl?.files?.[0];
    if (!file) return;
    try {
      const text  = await file.text();
      const count = SwHubPresets.importJsonText('volumes', text);
      this.renderPresetBar();
      SwHubUI.log(`Imported ${count} Volume preset(s) from ${file.name}.`, 'ok');
    } catch (err) {
      alert(`Failed to import presets: ${err.message}`);
    } finally {
      inputEl.value = '';
    }
  },

  renderAuditPills() {
    const bar = document.getElementById('vol-audit-pills');
    if (!bar) return;

    bar.innerHTML = VOL_AUDIT_PRESETS.map(p => {
      const activeCls = (this.auditPreset === p.key) ? 'active' : '';
      const cnt = (p.summaryKey && this.issueSummary && this.issueSummary[p.summaryKey] !== undefined)
        ? ` <span class="vol-pill-cnt">${Number(this.issueSummary[p.summaryKey])}</span>`
        : '';
      return `
        <button type="button" class="vol-audit-pill ${activeCls}" onclick="VolumeUI.selectAuditPreset('${escHtml(p.key)}')">
          ${escHtml(p.label)}${cnt}
        </button>`;
    }).join('');
  },

  selectAuditPreset(presetKey) {
    this.auditPreset = presetKey;
    this.renderAuditPills();
    this.runSearch();
  },

  renderTelemetryColumnPicker() {
    const grid = document.getElementById('vol-tel-col-grid');
    if (!grid) return;
    setTextIfExists('vol-tel-col-count', this.selectedTelemetryCols.size);
    grid.innerHTML = VOL_TELEMETRY_DEFS.map(c => {
      const checked = this.selectedTelemetryCols.has(c.key) ? 'checked' : '';
      return `
        <label class="cp-col-item">
          <input type="checkbox" value="${escHtml(c.key)}" ${checked} onchange="VolumeUI.toggleTelemetryCol(this)" />
          <span>${escHtml(c.label)}</span>
        </label>`;
    }).join('');
  },

  toggleTelemetryCol(el) {
    if (el.checked) this.selectedTelemetryCols.add(el.value);
    else this.selectedTelemetryCols.delete(el.value);
    setTextIfExists('vol-tel-col-count', this.selectedTelemetryCols.size);
    this.renderTable();
  },

  selectAllTelemetryCols() {
    VOL_TELEMETRY_DEFS.forEach(c => this.selectedTelemetryCols.add(c.key));
    this.renderTelemetryColumnPicker();
    this.renderTable();
  },

  resetDefaultTelemetryCols() {
    this.selectedTelemetryCols = new Set(VOL_TELEMETRY_DEFS.filter(c => c.defaultOn).map(c => c.key));
    this.renderTelemetryColumnPicker();
    this.renderTable();
  },

  clearTelemetryCols() {
    this.selectedTelemetryCols.clear();
    this.renderTelemetryColumnPicker();
    this.renderTable();
  },
  // #endregion 02. STAGE DOM INJECTION, PRESETS & COLUMN PICKERS

  // #region 03. LIVE VOLUME CUSTOM PROPERTY SCHEMA & FILTER BUILDER
  async ensureSchemaLoaded() {
    this.ensureStage();
    if (!this.schemaLoaded) {
      await this.loadSchema(false);
    }
  },

  async loadSchema(force = false) {
    if (force) this.valuesCache.clear();
    const badge = document.getElementById('vol-schema-badge');
    if (badge) badge.textContent = 'Loading CPs...';
    SwHubUI.log('Loading live Volume Custom Property schema from Orion...');

    try {
      const data = await SwHubApi.getJson('/api/cp/schema?entity=Volumes');
      if (!data.ok) {
        if (badge) badge.textContent = 'Schema error';
        SwHubUI.log(`Failed to load Volume CP schema: ${data.error}`, 'err');
        return;
      }

      this.schema = asArray(data.fields);
      this.schemaLoaded = true;
      if (badge) badge.textContent = `${this.schema.length} Volume CPs loaded`;

      const sel = document.getElementById('vol-cp-field');
      if (sel) {
        sel.innerHTML = '<option value="">-- Select Volume CP --</option>' +
          this.schema.map(cp => {
            const tag = cp.IsRestricted ? ' [Dropdown]' : '';
            return `<option value="${escHtml(cp.Field)}">${escHtml(cp.Field)} (${escHtml(cp.DataType)}${tag})</option>`;
          }).join('');
      }

      if (this.selectedCpCols.size === 0) {
        this.schema.slice(0, 4).forEach(cp => this.selectedCpCols.add(cp.Field));
      }

      this.renderCpColumnPicker();
      SwHubUI.log(`Loaded ${this.schema.length} Volume Custom Properties from ${data.server}.`, 'ok');
    } catch (err) {
      if (badge) badge.textContent = 'Schema error';
      SwHubUI.log(`Volume CP schema network error: ${err.message}`, 'err');
    }
  },

  renderCpColumnPicker() {
    const grid = document.getElementById('vol-cp-col-grid');
    if (!grid) return;
    setTextIfExists('vol-col-count', this.selectedCpCols.size);

    if (this.schema.length === 0) {
      grid.innerHTML = '<div class="empty-state">No Volume Custom Properties found in Orion.</div>';
      return;
    }

    grid.innerHTML = this.schema.map(cp => {
      const checked = this.selectedCpCols.has(cp.Field) ? 'checked' : '';
      return `
        <label class="cp-col-item" title="${escHtml(cp.Description || cp.DataType)}">
          <input type="checkbox" value="${escHtml(cp.Field)}" ${checked} onchange="VolumeUI.toggleCpCol(this)" />
          <span>${escHtml(cp.Field)}</span>
        </label>`;
    }).join('');
  },

  toggleCpCol(el) {
    if (el.checked) this.selectedCpCols.add(el.value);
    else this.selectedCpCols.delete(el.value);
    setTextIfExists('vol-col-count', this.selectedCpCols.size);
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
    const field = document.getElementById('vol-cp-field').value;
    const hint  = document.getElementById('vol-cp-hint');
    const dl    = document.getElementById('vol-cp-datalist');
    dl.innerHTML = '';

    if (!field) {
      hint.textContent = 'Select a Volume Custom Property to see its data type and live value suggestions.';
      return;
    }

    const def = this.schema.find(c => c.Field === field);
    hint.textContent = `Loading live values for ${field}...`;

    try {
      let valData = this.valuesCache.get(field);
      if (!valData) {
        valData = await SwHubApi.getJson(`/api/cp/values?entity=Volumes&field=${encodeURIComponent(field)}`);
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
    const op = document.getElementById('vol-cp-op').value;
    const valInput = document.getElementById('vol-cp-val');
    const noVal = (op === 'BLANK' || op === 'NOT_BLANK');
    valInput.disabled = noVal;
    if (noVal) valInput.value = '';
  },

  addCpFilter() {
    const field = document.getElementById('vol-cp-field').value;
    const op    = document.getElementById('vol-cp-op').value;
    const val   = SwHubCloak.getInputRealValue('vol-cp-val').trim();

    if (!field) {
      alert('Select a Volume Custom Property first.');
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
    const valEl = document.getElementById('vol-cp-val');
    valEl.value = '';
    delete valEl.dataset.realVal;
    delete valEl.dataset.cloakedDisplay;
  },

  removeCpFilter(idx) {
    this.cpFilters.splice(idx, 1);
    this.renderCpChips();
  },

  renderCpChips() {
    setTextIfExists('vol-cp-filter-count', this.cpFilters.length);
    const container = document.getElementById('vol-cp-chips');
    if (!container) return;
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
          <button onclick="VolumeUI.removeCpFilter(${idx})" title="Remove filter">&times;</button>
        </span>`;
    }).join('');
  },
  // #endregion 03. LIVE VOLUME CUSTOM PROPERTY SCHEMA & FILTER BUILDER

  // #region 04. SEARCH EXECUTION, SELECTION & CSV EXPORT
  clearAll() {
    ['vol-node', 'vol-caption', 'vol-vendor', 'vol-cp-val', 'vol-table-filter'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.value = '';
        delete el.dataset.realVal;
        delete el.dataset.cloakedDisplay;
      }
    });
    document.getElementById('vol-type').value = 'StorageOnly';
    document.getElementById('vol-status').value = '';
    document.getElementById('vol-min-pct').value = '-1';
    document.getElementById('vol-stale-mins').value = '1440';

    this.auditPreset = '';
    this.issueSummary = null;
    this.cpFilters = [];
    this.rows = [];
    this.selectedVolIds.clear();
    this.expandedVolIds.clear();
    this.graphZoomRange = null;
    this.cleanupPreview = null;
    this.closeGraphGrid();
    this.closeCleanupPanel();
    this.renderAuditPills();
    this.renderCpChips();
    setTextIfExists('vol-status-meta', 'Filters cleared.');
    this.renderTable();
  },

  async runSearch() {
    this.ensureStage();
    const btn  = document.getElementById('btn-vol-search');
    const meta = document.getElementById('vol-status-meta');
    btn.disabled = true;
    btn.textContent = 'Querying Orion...';
    meta.textContent = 'Querying Orion.Volumes with capacity telemetry & Custom Properties...';

    const minPctRaw = Number(document.getElementById('vol-min-pct').value);
    const payload = {
      nodeCaptionLike:   SwHubCloak.getInputRealValue('vol-node').trim(),
      volumeCaptionLike: SwHubCloak.getInputRealValue('vol-caption').trim(),
      vendor:            document.getElementById('vol-vendor').value.trim(),
      volumeTypeFilter:  document.getElementById('vol-type').value,
      statusFilter:      document.getElementById('vol-status').value,
      auditPreset:       this.auditPreset,
      minPercentUsed:    isNaN(minPctRaw) ? -1 : minPctRaw,
      staleMinutes:      Number(document.getElementById('vol-stale-mins').value) || 1440,
      maxRows:           Number(document.getElementById('vol-max').value) || 250,
      cpFilters:         this.cpFilters,
      includeCpFields:   Array.from(this.selectedCpCols)
    };

    try {
      const data = await SwHubApi.postJson('/api/modules/search-volumes/query', payload);
      if (!data.ok) {
        meta.textContent = `Search error: ${SwHubCloak.maskFreeText(data.error)}`;
        SwHubUI.log(`Volume search failed: ${data.error}`, 'err');
        return;
      }

      this.rows = asArray(data.results);
      this.includedCpFields = asArray(data.includedCpFields);
      this.issueSummary = data.issueSummary || null;
      this.selectedVolIds.clear();
      this.expandedVolIds.clear();
      this.lastClickedIdx = null;
      this.graphZoomRange = null;
      this.cleanupPreview = null;
      this.closeGraphGrid();
      this.closeCleanupPanel();
      this.renderAuditPills();

      const srvName = SwHubCloak.maskServer(data.server);
      meta.textContent = `Returned ${this.rows.length} volume(s) from ${srvName} in ${(data.elapsedMs / 1000).toFixed(2)}s.`;
      SwHubUI.log(`Volume Explorer returned ${this.rows.length} row(s) with ${this.includedCpFields.length} CP column(s).`, 'ok');
      this.renderTable();
    } catch (err) {
      meta.textContent = `Network error: ${err.message}`;
      SwHubUI.log(`Volume search network error: ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Search Volumes';
    }
  },

  sortBy(field) {
    if (this.sortField === field) this.sortAsc = !this.sortAsc;
    else { this.sortField = field; this.sortAsc = true; }
    this.renderTable();
  },

  getCellValue(row, field) {
    if (field === 'CapacityBar') {
      return (row.VolumePercentUsed === null || row.VolumePercentUsed === undefined) ? -1 : Number(row.VolumePercentUsed);
    }
    if (field === 'AuditFlags') {
      return asArray(row.AuditFlags).join(',');
    }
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
    if (field === 'Caption')     return SwHubCloak.maskVolumeCaption(raw);
    if (field.startsWith('CP:')) return SwHubCloak.maskCpValue(raw);
    return raw;
  },

  getVisibleColumnDefs() {
    const baseCols = [
      { key: 'StatusText', label: 'Status' },
      { key: 'Node',       label: 'Node' },
      { key: 'IPAddress',  label: 'IP Address' },
      { key: 'Caption',    label: 'Volume Caption' },
      { key: 'VolumeType', label: 'Type' }
    ];
    const telCols = VOL_TELEMETRY_DEFS.filter(c => this.selectedTelemetryCols.has(c.key));
    const cpCols  = this.includedCpFields.map(f => ({ key: `CP:${f}`, label: f, isCp: true }));
    return { baseCols, telCols, cpCols, allCols: [...baseCols, ...telCols, ...cpCols] };
  },

  exportCsv() {
    if (!this.visibleRows || this.visibleRows.length === 0) {
      alert('No visible volume rows to export.');
      return;
    }

    const { allCols } = this.getVisibleColumnDefs();
    const headers = allCols.map(c => c.label);
    const telMap  = new Map(VOL_TELEMETRY_DEFS.map(c => [c.key, c]));

    const csvRows = this.visibleRows.map(r => allCols.map(c => {
      const tel = telMap.get(c.key);
      if (tel) {
        if (tel.type === 'capbar') {
          const sz  = Number(r.VolumeSize || 0);
          const pct = (r.VolumePercentUsed === null || r.VolumePercentUsed === undefined) ? null : Number(r.VolumePercentUsed);
          if (sz <= 0 || pct === null) return 'N/A';
          return `${pct.toFixed(1)}% (${this.fmtBytes(r.VolumeSpaceUsed)} / ${this.fmtBytes(sz)})`;
        }
        if (tel.type === 'bytes') return Number(r.VolumeSize || 0) > 0 ? this.fmtBytes(r[tel.key]) : '';
        if (tel.type === 'age')   return this.formatAge(r.SyncAgeMinutes);
        if (tel.type === 'flags') return asArray(r.AuditFlags).join(' | ');
        if (tel.type === 'poll')  return r.StatCollection ? `${r.StatCollection}m` : '15m';
        return r[tel.key] ?? '';
      }
      return this.getDisplayCellValue(r, c.key);
    }));

    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    SwHubExport.downloadCsv(`swhub-volumes-${stamp}.csv`, headers, csvRows);
    SwHubUI.log(`Exported ${csvRows.length} volume row(s) to CSV${SwHubCloak.enabled ? ' (Cloak-masked)' : ''}.`, 'ok');
  },

  updateSelectionBadges() {
    const count      = this.selectedVolIds.size;
    const graphBtn   = document.getElementById('btn-vol-graph-selected');
    const previewBtn = document.getElementById('btn-vol-preview-del');
    const commitBtn  = document.getElementById('btn-vol-commit-del');

    setTextIfExists('vol-selected-badge', `${count} selected`);

    if (graphBtn) {
      graphBtn.disabled = (count === 0);
      graphBtn.textContent = count > 25 ? `Graph Selected (25 of ${count})` : `Graph Selected (${count})`;
    }
    if (previewBtn) {
      previewBtn.disabled = (count === 0);
    }
    if (commitBtn) {
      commitBtn.textContent = `Commit Removal (${count})`;
      if (SwHubCloak.enabled) {
        commitBtn.disabled = true;
        commitBtn.title = 'Locked while Cloak Mode is active (disable Cloak Mode to modify Orion)';
      } else {
        commitBtn.disabled = (count === 0);
        commitBtn.title = 'Remove selected volumes from Orion.Volumes (requires AllowNodeManagement)';
      }
    }
  },

  selectFlaggedVisible() {
    let added = 0;
    this.visibleRows.forEach(r => {
      if (asArray(r.AuditFlags).length > 0) {
        this.selectedVolIds.add(Number(r.VolumeID));
        added++;
      }
    });
    if (added === 0) {
      SwHubUI.log('No flagged volumes in current visible view.', 'warn');
    }
    this.renderTable();
  },

  clearSelection() {
    this.selectedVolIds.clear();
    this.lastClickedIdx = null;
    this.renderTable();
  },

  toggleMasterCheck(el) {
    if (el.checked) {
      this.visibleRows.forEach(r => this.selectedVolIds.add(Number(r.VolumeID)));
    } else {
      this.visibleRows.forEach(r => this.selectedVolIds.delete(Number(r.VolumeID)));
    }
    this.renderTable();
  },

  applySelectionChange(idx, volumeId, targetState, isShift) {
    const id = Number(volumeId);
    if (isShift && this.lastClickedIdx !== null) {
      const start = Math.min(this.lastClickedIdx, idx);
      const end   = Math.max(this.lastClickedIdx, idx);
      for (let i = start; i <= end; i++) {
        const r = this.visibleRows[i];
        if (r) {
          if (targetState) this.selectedVolIds.add(Number(r.VolumeID));
          else this.selectedVolIds.delete(Number(r.VolumeID));
        }
      }
    } else {
      if (targetState) this.selectedVolIds.add(id);
      else this.selectedVolIds.delete(id);
    }

    this.lastClickedIdx = idx;
    this.renderTable();
  },

  handleCheckClick(e, idx, volumeId) {
    e.stopPropagation();
    this.applySelectionChange(idx, volumeId, e.target.checked, e.shiftKey);
  },

  handleRowClick(e, idx, volumeId) {
    if (e.target.closest('button, input, a, select, label')) return;
    const id = Number(volumeId);
    const nextState = !this.selectedVolIds.has(id);
    this.applySelectionChange(idx, id, nextState, e.shiftKey);
  },
  // #endregion 04. SEARCH EXECUTION, SELECTION & CSV EXPORT

  // #region 05. POLLING-AWARE VOLUME HISTORY GRAPHING & SYNCHRONIZED ZOOM
  async fetchVolumeMetrics(ids) {
    const metric  = this.graphMetric;
    const minutes = this.graphMinutes;
    const missing = ids.filter(id => !this.metricCache.has(`${id}:${metric}:${minutes}`));

    if (missing.length > 0) {
      SwHubUI.log(`Fetching ${metric} history (${minutes}m) for ${missing.length} volume(s)...`);
      const data = await SwHubApi.postJson('/api/modules/search-volumes/metrics', {
        volumeIds: missing,
        minutes,
        metric
      });
      if (!data.ok) {
        SwHubUI.log(`Volume metrics query failed: ${data.error}`, 'err');
        throw new Error(data.error || 'Volume metrics query failed');
      }
      asArray(data.volumes).forEach(item => {
        this.metricCache.set(`${item.volumeId}:${metric}:${minutes}`, item);
      });
      SwHubUI.log(`Loaded volume history in ${(data.elapsedMs / 1000).toFixed(2)}s.`, 'ok');
    }

    return ids.map(id => this.metricCache.get(`${id}:${metric}:${minutes}`)).filter(Boolean);
  },

  async setGraphZoom(zoomRange) {
    this.graphZoomRange = zoomRange;
    const resetBtn = document.getElementById('btn-vol-grid-reset-zoom');
    if (resetBtn) resetBtn.classList.toggle('hidden', !zoomRange);
    await this.rerenderOpenGraphs();
  },

  async toggleInlineGraph(volumeId) {
    const id = Number(volumeId);
    if (this.expandedVolIds.has(id)) {
      this.expandedVolIds.delete(id);
      this.renderTable();
      return;
    }

    this.expandedVolIds.add(id);
    this.renderTable();
    await this.renderInlineChartSlot(id);
  },

  async renderInlineChartSlot(volumeId) {
    const slot = document.getElementById(`vol-inline-chart-${volumeId}`);
    if (!slot) return;
    slot.innerHTML = '<div class="swhub-chart-loading">Loading polling-aware volume history from Orion...</div>';

    try {
      const items = await this.fetchVolumeMetrics([volumeId]);
      if (items.length === 0) {
        slot.innerHTML = '<div class="swhub-chart-empty">No history returned for this volume.</div>';
        return;
      }
      const it = items[0];
      const dispNode = SwHubCloak.maskNode(it.node);
      const dispCap  = SwHubCloak.maskVolumeCaption(it.caption);
      window.SwHubCharts.renderChart(slot, it, {
        metric:       this.graphMetric,
        minutes:      this.graphMinutes,
        fitMode:      this.graphFitMode,
        zoomRange:    this.graphZoomRange,
        onZoomChange: (range) => this.setGraphZoom(range),
        height:       230,
        title:        `${dispNode} - ${dispCap}`
      });
    } catch (err) {
      slot.innerHTML = `<div class="swhub-chart-empty">Error: ${escHtml(SwHubCloak.maskFreeText(err.message))}</div>`;
    }
  },

  async openGraphGrid() {
    const allIds = Array.from(this.selectedVolIds);
    if (allIds.length === 0) return;
    const ids = allIds.slice(0, 25);
    if (allIds.length > 25) {
      SwHubUI.log(`Graph Grid capped at first 25 of ${allIds.length} selected volumes.`, 'warn');
    }

    this.gridOpen = true;
    const panel     = document.getElementById('vol-graph-grid-panel');
    const cardsEl   = document.getElementById('vol-grid-cards');
    const resetBtn  = document.getElementById('btn-vol-grid-reset-zoom');
    const metricDef = window.SwHubCharts.METRIC_DEFS[this.graphMetric];

    if (resetBtn) resetBtn.classList.toggle('hidden', !this.graphZoomRange);
    panel.classList.remove('hidden');
    cardsEl.innerHTML = '<div class="swhub-chart-loading">Querying Orion.VolumeUsageHistory...</div>';

    try {
      const items = await this.fetchVolumeMetrics(ids);
      const tfStr = this.graphMinutes >= 1440 ? `${this.graphMinutes / 1440}d` : `${this.graphMinutes / 60}h`;
      const zoomNote = this.graphZoomRange ? ' • Zoomed (Drag to refine / Reset Zoom)' : ' • Drag any chart to zoom';
      setTextIfExists('vol-grid-title', `Graph Grid - ${metricDef.label} (${items.length} shown)`);
      setTextIfExists('vol-grid-sub', `Timeframe: ${tfStr} • Fit: ${this.graphFitMode}${zoomNote}`);

      if (items.length === 0) {
        cardsEl.innerHTML = '<div class="swhub-chart-empty">No volume history returned for the selected timeframe.</div>';
        return;
      }

      cardsEl.innerHTML = items.map(it => {
        const dispNode = SwHubCloak.maskNode(it.node);
        const dispCap  = SwHubCloak.maskVolumeCaption(it.caption);
        return `
          <div class="ifs-graph-card">
            <div class="ifs-graph-card-head">
              <strong>${escHtml(dispNode)}</strong>
              <span class="ifs-graph-card-sub">${escHtml(dispCap)}</span>
            </div>
            <div id="vol-grid-chart-${it.volumeId}"></div>
          </div>`;
      }).join('');

      items.forEach(it => {
        const target = document.getElementById(`vol-grid-chart-${it.volumeId}`);
        if (target) {
          const dispNode = SwHubCloak.maskNode(it.node);
          const dispCap  = SwHubCloak.maskVolumeCaption(it.caption);
          window.SwHubCharts.renderChart(target, it, {
            metric:       this.graphMetric,
            minutes:      this.graphMinutes,
            fitMode:      this.graphFitMode,
            zoomRange:    this.graphZoomRange,
            onZoomChange: (range) => this.setGraphZoom(range),
            height:       215,
            title:        `${dispNode} - ${dispCap}`
          });
        }
      });
    } catch (err) {
      cardsEl.innerHTML = `<div class="swhub-chart-empty">Error loading Graph Grid: ${escHtml(SwHubCloak.maskFreeText(err.message))}</div>`;
    }
  },

  async exportGridPng() {
    const panel = document.getElementById('vol-graph-grid-panel');
    const title = document.getElementById('vol-grid-title')?.textContent || 'Volume Graph Grid';
    const sub   = document.getElementById('vol-grid-sub')?.textContent || '';
    const ok = await window.SwHubCharts.exportGridPng(panel, title, sub);
    if (ok) {
      SwHubUI.log(`Exported stitched Volume Graph Grid PNG${SwHubCloak.enabled ? ' (Cloak-masked)' : ''}.`, 'ok');
    }
  },

  closeGraphGrid() {
    this.gridOpen = false;
    const panel = document.getElementById('vol-graph-grid-panel');
    if (panel) panel.classList.add('hidden');
  },

  async onGraphOptionsChange() {
    this.graphMetric    = document.getElementById('vol-graph-metric').value;
    this.graphMinutes   = Number(document.getElementById('vol-graph-minutes').value) || 4320;
    this.graphZoomRange = null;
    await this.rerenderOpenGraphs();
  },

  async onGraphFitChange() {
    this.graphFitMode = document.getElementById('vol-graph-fit').value;
    await this.rerenderOpenGraphs();
  },

  async rerenderOpenGraphs() {
    if (this.gridOpen && this.selectedVolIds.size > 0) {
      await this.openGraphGrid();
    }
    for (const id of this.expandedVolIds) {
      await this.renderInlineChartSlot(id);
    }
  },
  // #endregion 05. POLLING-AWARE VOLUME HISTORY GRAPHING & SYNCHRONIZED ZOOM

  // #region 06. DRY-RUN CLEANUP PREVIEW & COMMIT
  closeCleanupPanel() {
    this.cleanupPreview = null;
    const panel = document.getElementById('vol-cleanup-panel');
    if (panel) {
      panel.classList.add('hidden');
      panel.innerHTML = '';
    }
  },

  async previewRemoval() {
    const ids = Array.from(this.selectedVolIds);
    if (ids.length === 0) return;

    const panel = document.getElementById('vol-cleanup-panel');
    panel.classList.remove('hidden');
    panel.innerHTML = '<div class="swhub-chart-loading">Generating Dry-Run removal preview from Orion.Volumes...</div>';

    try {
      const data = await SwHubApi.postJson('/api/modules/search-volumes/remove', {
        volumeIds:    ids,
        staleMinutes: Number(document.getElementById('vol-stale-mins')?.value) || 1440,
        commit:       false
      });

      if (!data.ok) {
        panel.innerHTML = `<div class="swhub-chart-empty">Preview failed: ${escHtml(SwHubCloak.maskFreeText(data.error))}</div>`;
        SwHubUI.log(`Volume removal preview failed: ${data.error}`, 'err');
        return;
      }

      this.cleanupPreview = data;
      this.renderCleanupPanel();
      SwHubUI.log(`Dry-Run removal preview ready for ${data.matched} volume(s). Zero Orion objects modified.`, 'warn');
    } catch (err) {
      panel.innerHTML = `<div class="swhub-chart-empty">Network error: ${escHtml(err.message)}</div>`;
    }
  },

  async commitRemoval() {
    if (SwHubCloak.enabled) {
      alert('Commit actions are locked while Cloak Mode is active. Disable Cloak Mode first.');
      return;
    }

    const ids = Array.from(this.selectedVolIds);
    if (ids.length === 0) return;

    const msg = `Remove ${ids.length} selected volume(s) from SolarWinds Orion monitoring?\n\nThis deletes the Orion.Volumes objects (it does NOT format or touch disks on the target servers), and historical stats for those VolumeIDs will be detached.`;
    if (!confirm(msg)) return;

    const panel = document.getElementById('vol-cleanup-panel');
    panel.classList.remove('hidden');
    panel.innerHTML = '<div class="swhub-chart-loading">Executing Remove-SwisObject in Orion...</div>';

    try {
      const data = await SwHubApi.postJson('/api/modules/search-volumes/remove', {
        volumeIds:    ids,
        staleMinutes: Number(document.getElementById('vol-stale-mins')?.value) || 1440,
        commit:       true
      });

      if (!data.ok) {
        panel.innerHTML = `<div class="swhub-chart-empty">Commit failed: ${escHtml(SwHubCloak.maskFreeText(data.error))}</div>`;
        SwHubUI.log(`Volume removal commit failed: ${data.error}`, 'err');
        return;
      }

      this.cleanupPreview = data;
      this.renderCleanupPanel();
      SwHubUI.log(`Volume removal committed: ${data.removedCount} removed, ${data.failedCount} failed.`, data.failedCount > 0 ? 'warn' : 'ok');

      const removedIds = new Set(asArray(data.results).filter(r => r.ActionStatus === 'REMOVED').map(r => Number(r.VolumeID)));
      if (removedIds.size > 0) {
        this.rows = this.rows.filter(r => !removedIds.has(Number(r.VolumeID)));
        removedIds.forEach(id => {
          this.selectedVolIds.delete(id);
          this.expandedVolIds.delete(id);
        });
        this.renderTable();
      }
    } catch (err) {
      panel.innerHTML = `<div class="swhub-chart-empty">Network error: ${escHtml(err.message)}</div>`;
    }
  },

  renderCleanupPanel() {
    const panel = document.getElementById('vol-cleanup-panel');
    const data  = this.cleanupPreview;
    if (!panel || !data) return;

    const isCommit   = (data.mode === 'COMMIT');
    const cloakLock  = SwHubCloak.enabled;
    const rows       = asArray(data.results);
    const modeTagCls = isCommit ? 'sw-tag-blue' : 'sw-tag-warn';
    const modeText   = isCommit
      ? `COMMIT COMPLETE (${data.removedCount} removed, ${data.failedCount} failed)`
      : `DRY-RUN PREVIEW (${data.matched} volume(s) staged - ZERO CHANGES MADE)`;

    const rowsHtml = rows.map(r => {
      const dispNode = SwHubCloak.maskNode(r.Node);
      const dispCap  = SwHubCloak.maskVolumeCaption(r.Caption);
      const stCls = r.ActionStatus === 'REMOVED' ? 'pill-added' : (r.ActionStatus === 'FAILED' ? 'pill-failed' : 'pill-dry');
      const ageStr = this.formatAge(r.SyncAgeMinutes);
      return `
        <tr>
          <td><span class="sw-pill ${stCls}">${escHtml(r.ActionStatus)}</span></td>
          <td><strong>${escHtml(dispNode)}</strong></td>
          <td class="caption-cell">${escHtml(dispCap)}</td>
          <td>${escHtml(r.VolumeType || '-')}</td>
          <td class="mono-cell">${escHtml(r.VolumeResponding || '-')}</td>
          <td class="mono-cell">${escHtml(ageStr)}</td>
          <td>${this.renderFlagsHtml(r.AuditFlags)}</td>
          <td>${escHtml(SwHubCloak.maskFreeText(r.Message || ''))}</td>
        </tr>`;
    }).join('');

    const commitActionBtn = !isCommit
      ? `<button type="button" id="btn-vol-confirm-commit" class="sw-btn sw-btn-commit" onclick="VolumeUI.commitRemoval()" ${cloakLock ? 'disabled title="Locked while Cloak Mode is active"' : ''}>Confirm &amp; Remove (${rows.length})</button>`
      : '';

    panel.innerHTML = `
      <div class="ifs-grid-header">
        <div>
          <span class="sw-tag ${modeTagCls}">${escHtml(modeText)}</span>
          <span class="ifs-grid-sub">Target: ${escHtml(SwHubCloak.maskServer(data.server))}</span>
        </div>
        <div class="panel-header-right">
          ${commitActionBtn}
          <button type="button" class="sw-btn sw-btn-secondary" onclick="VolumeUI.closeCleanupPanel()">Close</button>
        </div>
      </div>
      <div class="table-wrap" style="max-height: 240px;">
        <table class="sw-table">
          <thead>
            <tr>
              <th>Action</th>
              <th>Node</th>
              <th>Volume Caption</th>
              <th>Type</th>
              <th>Resp</th>
              <th>Last Sync</th>
              <th>Audit Flags</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>${rowsHtml || '<tr><td colspan="8" class="empty-state">No matching volumes found.</td></tr>'}</tbody>
        </table>
      </div>
    `;
  },
  // #endregion 06. DRY-RUN CLEANUP PREVIEW & COMMIT

  // #region 07. FORMATTING & DYNAMIC TABLE RENDERER
  fmtBytes(bytesVal) {
    if (window.SwHubCharts?.fmtBytes) return window.SwHubCharts.fmtBytes(bytesVal);
    const n = Number(bytesVal || 0);
    if (n >= 1024 ** 4) return `${(n / (1024 ** 4)).toFixed(2)} TB`;
    if (n >= 1024 ** 3) return `${(n / (1024 ** 3)).toFixed(1)} GB`;
    if (n >= 1024 ** 2) return `${(n / (1024 ** 2)).toFixed(1)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
    return `${Math.round(n)} B`;
  },

  formatAge(mins) {
    if (mins === null || mins === undefined || isNaN(mins)) return 'Never';
    const m = Number(mins);
    if (m < 2) return 'Just now';
    if (m < 60) return `${Math.round(m)}m ago`;
    if (m < 1440) return `${(m / 60).toFixed(1)}h ago`;
    return `${(m / 1440).toFixed(1)}d ago`;
  },

  renderFlagsHtml(flags) {
    const list = asArray(flags);
    if (list.length === 0) return '<span class="cp-cell-empty">-</span>';
    const meta = {
      CRITICAL_CAP:   { cls: 'vol-flag-crit', text: 'CRIT %' },
      WARN_CAP:       { cls: 'vol-flag-warn', text: 'WARN %' },
      ORPHANED:       { cls: 'vol-flag-crit', text: 'ORPHANED' },
      NOT_RESPONDING: { cls: 'vol-flag-crit', text: 'NO RESP' },
      STALE_SYNC:     { cls: 'vol-flag-warn', text: 'STALE' },
      ZERO_SIZE:      { cls: 'vol-flag-muted', text: '0-SIZE' }
    };
    return `<div class="vol-flag-wrap">${list.map(f => {
      const m = meta[f] || { cls: 'vol-flag-muted', text: f };
      return `<span class="vol-flag ${m.cls}">${escHtml(m.text)}</span>`;
    }).join('')}</div>`;
  },

  renderTelemetryCell(row, colDef) {
    if (colDef.type === 'capbar') {
      const size = Number(row.VolumeSize || 0);
      const used = Number(row.VolumeSpaceUsed || 0);
      const pct  = (row.VolumePercentUsed === null || row.VolumePercentUsed === undefined) ? null : Number(row.VolumePercentUsed);

      if (size <= 0 || pct === null) {
        return '<td class="mono-cell cp-cell-empty">N/A (0 B)</td>';
      }

      const clamped = Math.max(0, Math.min(100, pct));
      const barCls  = clamped >= 90 ? 'cap-crit' : (clamped >= 80 ? 'cap-warn' : 'cap-ok');
      return `
        <td class="vol-cap-cell">
          <div class="vol-cap-top">
            <span class="mono-cell ${clamped >= 90 ? 'tel-warn-high' : (clamped >= 80 ? 'tel-warn-med' : '')}">${pct.toFixed(1)}%</span>
            <span class="vol-cap-sub">${escHtml(this.fmtBytes(used))} / ${escHtml(this.fmtBytes(size))}</span>
          </div>
          <div class="vol-cap-track"><div class="vol-cap-fill ${barCls}" style="width:${clamped}%"></div></div>
        </td>`;
    }

    if (colDef.type === 'bytes') {
      const sz = Number(row.VolumeSize || 0);
      if (sz <= 0) return '<td class="mono-cell cp-cell-empty">-</td>';
      return `<td class="mono-cell">${escHtml(this.fmtBytes(row[colDef.key]))}</td>`;
    }

    if (colDef.type === 'resp') {
      const v = String(row.VolumeResponding || '').trim().toUpperCase();
      if (v === 'Y') return '<td><span class="sw-pill pill-up">Y</span></td>';
      if (v === 'N') return '<td><span class="sw-pill pill-down">N</span></td>';
      return '<td class="cp-cell-empty">-</td>';
    }

    if (colDef.type === 'age') {
      const ageMins = row.SyncAgeMinutes;
      const isStale = asArray(row.AuditFlags).includes('STALE_SYNC');
      const cls = isStale ? 'tel-warn-high' : '';
      return `<td class="mono-cell ${cls}" title="${escHtml(row.LastSyncUtc || 'Never')}">${escHtml(this.formatAge(ageMins))}</td>`;
    }

    if (colDef.type === 'flags') {
      return `<td>${this.renderFlagsHtml(row.AuditFlags)}</td>`;
    }

    if (colDef.type === 'poll') {
      return `<td class="mono-cell">${row.StatCollection ? `${row.StatCollection}m` : '15m'}</td>`;
    }

    return `<td>${escHtml(row[colDef.key] || '-')}</td>`;
  },

  renderTable() {
    this.ensureStage();
    const thead = document.getElementById('vol-thead');
    const tbody = document.getElementById('vol-tbody');
    if (!thead || !tbody) return;

    const q = (document.getElementById('vol-table-filter')?.value || '').trim().toLowerCase();

    const { telCols, allCols } = this.getVisibleColumnDefs();
    const totalColSpan = allCols.length + 2;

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

    const allVisibleSelected  = filtered.length > 0 && filtered.every(r => this.selectedVolIds.has(Number(r.VolumeID)));
    const someVisibleSelected = !allVisibleSelected && filtered.some(r => this.selectedVolIds.has(Number(r.VolumeID)));

    thead.innerHTML = '<tr>' +
      `<th class="col-check"><input type="checkbox" id="vol-master-check" ${allVisibleSelected ? 'checked' : ''} onchange="VolumeUI.toggleMasterCheck(this)" title="Select or deselect all visible volumes" /></th>` +
      '<th style="width:74px;">Graph</th>' +
      allCols.map(c => {
        const cls = (this.sortField === c.key) ? (this.sortAsc ? 'sortable sort-asc' : 'sortable sort-desc') : 'sortable';
        return `<th class="${cls}" onclick="VolumeUI.sortBy('${escHtml(c.key)}')">${escHtml(c.label)}</th>`;
      }).join('') + '</tr>';

    const masterCheck = document.getElementById('vol-master-check');
    if (masterCheck) masterCheck.indeterminate = someVisibleSelected;

    setTextIfExists('vol-count-badge', `${filtered.length} / ${this.rows.length} shown`);
    this.updateSelectionBadges();

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${totalColSpan}" class="empty-state">No matching monitored volumes.</td></tr>`;
      return;
    }

    let html = '';
    filtered.forEach((r, idx) => {
      const id        = Number(r.VolumeID);
      const isSel     = this.selectedVolIds.has(id);
      const isExp     = this.expandedVolIds.has(id);
      const statusCls = (r.StatusCode === 1) ? 'pill-up' : ((r.StatusCode === 2 || r.StatusCode === 14) ? 'pill-down' : 'pill-dry');

      const dispNode = SwHubCloak.maskNode(r.Node);
      const dispIp   = SwHubCloak.maskIp(r.IPAddress);
      const dispCap  = SwHubCloak.maskVolumeCaption(r.Caption);
      const telCells = telCols.map(c => this.renderTelemetryCell(r, c)).join('');
      const cpCells  = this.includedCpFields.map(f => {
        const rawVal  = r.CustomProps ? (r.CustomProps[f] ?? '') : '';
        const dispVal = SwHubCloak.maskCpValue(rawVal);
        return dispVal
          ? `<td class="cp-cell">${escHtml(dispVal)}</td>`
          : `<td class="cp-cell cp-cell-empty">-</td>`;
      }).join('');

      html += `
        <tr class="${isSel ? 'row-selected' : ''}" onclick="VolumeUI.handleRowClick(event, ${idx}, ${id})">
          <td class="col-check">
            <input type="checkbox" ${isSel ? 'checked' : ''} onclick="VolumeUI.handleCheckClick(event, ${idx}, ${id})" />
          </td>
          <td>
            <button type="button" class="btn-row-graph ${isExp ? 'active' : ''}" onclick="VolumeUI.toggleInlineGraph(${id})">
              ${isExp ? 'Hide' : 'Graph'}
            </button>
          </td>
          <td><span class="sw-pill ${statusCls}">${escHtml(r.StatusText || r.StatusCode)}</span></td>
          <td><strong>${escHtml(dispNode)}</strong></td>
          <td class="mono-cell">${escHtml(dispIp)}</td>
          <td class="caption-cell">${escHtml(dispCap)}</td>
          <td>${escHtml(r.VolumeType || '-')}</td>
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
                  <button type="button" class="btn-row-graph" onclick="VolumeUI.toggleInlineGraph(${id})">&times; Close</button>
                </div>
                <div id="vol-inline-chart-${id}"></div>
              </div>
            </td>
          </tr>`;
      }
    });

    tbody.innerHTML = html;

    this.expandedVolIds.forEach(id => {
      if (document.getElementById(`vol-inline-chart-${id}`)) {
        this.renderInlineChartSlot(id);
      }
    });
  }
  // #endregion 07. FORMATTING & DYNAMIC TABLE RENDERER
};