// ============================================================================
// web/assets/swhub-interfaces.js
// "Look at all those blinking lights... half of them are probably 0 bps."
// Controller for Interface Explorer & Graphs: live telemetry columns, dynamic
// Interface Custom Property filters, polling-aware SVG charts, Graph Grid,
// Saved Presets, CSV/PNG Exports, and handoff straight into Interface Discovery.
// ============================================================================

// #region 01. TELEMETRY COLUMN DEFINITIONS & STATE
const TELEMETRY_COLUMN_DEFS = [
  { key: 'Inbps',           label: 'Rx (Live)',    type: 'bits',  defaultOn: true },
  { key: 'Outbps',          label: 'Tx (Live)',    type: 'bits',  defaultOn: true },
  { key: 'InPercentUtil',   label: 'Rx Util %',    type: 'pct',   defaultOn: true },
  { key: 'OutPercentUtil',  label: 'Tx Util %',    type: 'pct',   defaultOn: true },
  { key: 'StatCollection',  label: 'Poll',         type: 'poll',  defaultOn: true },
  { key: 'ErrorsThisHour',  label: 'Err (1h)',     type: 'warn0', defaultOn: false },
  { key: 'ErrorsToday',     label: 'Err (Today)',  type: 'warn0', defaultOn: false },
  { key: 'DiscardsToday',   label: 'Disc (Today)', type: 'warn0', defaultOn: false },
  { key: 'InBandwidth',     label: 'Speed',        type: 'bits',  defaultOn: false },
  { key: 'TypeDescription', label: 'Type',         type: 'text',  defaultOn: false }
];

const IFS_STATUS_PILLS = [
  { key: '',          label: 'All Statuses' },
  { key: 'Up',        label: 'Up Only' },
  { key: 'Down',      label: 'Down Only' },
  { key: 'Unmanaged', label: 'Unmanaged' },
  { key: 'Other',     label: 'Other' }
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

  // Graphing & multi-select state (capped at 25 because nobody needs 400 simultaneous SVGs)
  selectedIfIds: new Set(),
  lastClickedIdx: null,
  expandedIfIds: new Set(),
  gridOpen: false,
  graphMinutes: 4320,
  graphMetric: 'bandwidth',
  graphFitMode: 'auto',
  hideFlatlinedGraphs: false,
  metricCache: new Map(),
  // #endregion 01. TELEMETRY COLUMN DEFINITIONS & STATE

  // #region 02. GRAPH TOOLBAR, STATUS PILLS, PRESETS & COLUMN PICKERS
  ensureGraphControls() {
    const panelBody = document.querySelector('#stage-search-interfaces .panel-body');
    if (panelBody && !document.getElementById('ifs-preset-bar')) {
      const presetBar = document.createElement('div');
      presetBar.id = 'ifs-preset-bar';
      presetBar.className = 'swhub-preset-bar';
      presetBar.innerHTML = `
        <span class="preset-label">Saved Presets:</span>
        <select id="ifs-preset-select" class="ifs-graph-select" onchange="IfSearchUI.applySelectedPreset()">
          <option value="">-- Select Saved Preset --</option>
        </select>
        <button type="button" class="sw-btn-mini" onclick="IfSearchUI.saveCurrentPreset()">Save</button>
        <button type="button" class="sw-btn-mini" onclick="IfSearchUI.deleteSelectedPreset()">Delete</button>
        <button type="button" class="sw-btn-mini" onclick="IfSearchUI.exportPresets()">Export JSON</button>
        <button type="button" class="sw-btn-mini" onclick="document.getElementById('ifs-preset-file').click()">Import JSON</button>
        <input type="file" id="ifs-preset-file" accept=".json" class="hidden" onchange="IfSearchUI.importPresets(this)" />
      `;
      panelBody.insertBefore(presetBar, panelBody.firstChild);
    }

    if (panelBody && !document.getElementById('ifs-status-pills')) {
      const pillBar = document.createElement('div');
      pillBar.id = 'ifs-status-pills';
      pillBar.className = 'vol-audit-bar';
      const presetBar = document.getElementById('ifs-preset-bar');
      panelBody.insertBefore(pillBar, presetBar || panelBody.firstChild);

      const statusSel = document.getElementById('ifs-status');
      if (statusSel && !statusSel.dataset.pillSynced) {
        statusSel.dataset.pillSynced = '1';
        statusSel.addEventListener('change', () => this.renderStatusPills());
      }
    }

    const toolbar = document.querySelector('#stage-search-interfaces .table-toolbar');
    if (toolbar && !document.getElementById('btn-ifs-export-csv')) {
      const csvBtn = document.createElement('button');
      csvBtn.id = 'btn-ifs-export-csv';
      csvBtn.type = 'button';
      csvBtn.className = 'sw-btn sw-btn-secondary';
      csvBtn.textContent = 'Export CSV';
      csvBtn.title = 'Download currently filtered & visible columns as CSV';
      csvBtn.addEventListener('click', () => this.exportCsv());
      const tipEl = toolbar.querySelector('.toolbar-tip');
      if (tipEl) toolbar.insertBefore(csvBtn, tipEl);
      else toolbar.appendChild(csvBtn);
    }

    if (document.getElementById('ifs-graph-toolbar')) return;
    const thead = document.getElementById('ifs-thead');
    const tableWrap = thead ? thead.closest('.table-wrap') || thead.closest('table') : null;
    if (!tableWrap) return;

    const bar = document.createElement('div');
    bar.id = 'ifs-graph-toolbar';
    bar.className = 'ifs-graph-toolbar';
    bar.innerHTML = `
      <div class="ifs-graph-bar-group">
        <button type="button" id="btn-ifs-graph-selected" class="sw-btn sw-btn-primary" disabled onclick="IfSearchUI.openGraphGrid()">
          Graph Selected (0)
        </button>
        <button type="button" id="btn-ifs-send-disc" class="btn-handoff" disabled onclick="IfSearchUI.sendSelectedNodesToDiscovery()" title="Jump to Interface Discovery with the unique nodes from your selected rows pre-populated">
          Send to Discovery (0 nodes)
        </button>
        <button type="button" id="btn-ifs-clear-sel" class="sw-btn sw-btn-secondary" onclick="IfSearchUI.clearGraphSelection()">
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
        <div class="panel-header-right">
          <button type="button" class="sw-btn sw-btn-secondary" onclick="IfSearchUI.exportGridPng()" title="Stitch all visible Graph Grid charts into one PNG download">Export Grid PNG</button>
          <button type="button" class="sw-btn sw-btn-secondary" onclick="IfSearchUI.closeGraphGrid()">Close Graph Grid</button>
        </div>
      </div>
      <div id="ifs-grid-combined"></div>
      <div id="ifs-grid-cards" class="ifs-grid-cards"></div>
    `;

    tableWrap.parentNode.insertBefore(bar, tableWrap);
    tableWrap.parentNode.insertBefore(gridPanel, tableWrap);
  },

  renderStatusPills() {
    const bar = document.getElementById('ifs-status-pills');
    const sel = document.getElementById('ifs-status');
    if (!bar || !sel) return;
    const current = sel.value || '';

    bar.innerHTML = IFS_STATUS_PILLS.map(p => {
      const activeCls = (current === p.key) ? 'active' : '';
      return `<button type="button" class="vol-audit-pill ${activeCls}" onclick="IfSearchUI.selectStatusPill('${escHtml(p.key)}')">${escHtml(p.label)}</button>`;
    }).join('');
  },

  selectStatusPill(statusKey) {
    const sel = document.getElementById('ifs-status');
    if (sel) sel.value = statusKey;
    this.renderStatusPills();
    this.runSearch();
  },

  renderPresetBar() {
    const sel = document.getElementById('ifs-preset-select');
    if (!sel || typeof SwHubPresets === 'undefined') return;
    const items = SwHubPresets.list('interfaces');
    const curVal = sel.value;
    sel.innerHTML = '<option value="">-- Select Saved Preset --</option>' +
      items.map(p => `<option value="${escHtml(p.name)}">${escHtml(p.name)}</option>`).join('');
    if (items.some(p => p.name === curVal)) sel.value = curVal;
  },

  saveCurrentPreset() {
    if (typeof SwHubPresets === 'undefined') return;
    const name = prompt('Enter a name for this Interface Explorer preset:');
    if (!name || !name.trim()) return;

    const state = {
      nodeCaptionLike:       SwHubCloak.getInputRealValue('ifs-node').trim(),
      interfaceCaptionLike:  SwHubCloak.getInputRealValue('ifs-caption').trim(),
      vendor:                document.getElementById('ifs-vendor')?.value.trim() || '',
      statusFilter:          document.getElementById('ifs-status')?.value || '',
      maxRows:               document.getElementById('ifs-max')?.value || '250',
      hideIdle:              !!document.getElementById('ifs-hide-idle')?.checked,
      cpFilters:             this.cpFilters,
      selectedCpCols:        Array.from(this.selectedCpCols),
      selectedTelemetryCols: Array.from(this.selectedTelemetryCols)
    };

    SwHubPresets.save('interfaces', name.trim(), state);
    this.renderPresetBar();
    document.getElementById('ifs-preset-select').value = name.trim();
    SwHubUI.log(`Saved Interface preset '${name.trim()}'.`, 'ok');
  },

  applySelectedPreset() {
    const sel = document.getElementById('ifs-preset-select');
    if (!sel || !sel.value) return;
    const preset = SwHubPresets.list('interfaces').find(p => p.name === sel.value);
    if (!preset) return;
    const s = preset.state;

    const setInput = (id, val) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.value = val || '';
      delete el.dataset.realVal;
      delete el.dataset.cloakedDisplay;
    };

    setInput('ifs-node', s.nodeCaptionLike);
    setInput('ifs-caption', s.interfaceCaptionLike);
    setInput('ifs-vendor', s.vendor);
    if (document.getElementById('ifs-status')) document.getElementById('ifs-status').value = s.statusFilter || '';
    if (document.getElementById('ifs-max')) document.getElementById('ifs-max').value = s.maxRows || '250';
    if (document.getElementById('ifs-hide-idle')) document.getElementById('ifs-hide-idle').checked = !!s.hideIdle;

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
    this.renderStatusPills();
    this.renderCpChips();
    SwHubUI.log(`Loaded Interface preset '${preset.name}'.`, 'info');
    this.runSearch();
  },

  deleteSelectedPreset() {
    const sel = document.getElementById('ifs-preset-select');
    if (!sel || !sel.value) return;
    if (!confirm(`Delete saved preset '${sel.value}'?`)) return;
    SwHubPresets.remove('interfaces', sel.value);
    this.renderPresetBar();
    SwHubUI.log(`Deleted Interface preset '${sel.value}'.`, 'warn');
  },

  exportPresets() {
    if (!SwHubPresets.exportJson('interfaces', 'swhub-interface-presets')) {
      alert('No saved Interface presets to export yet.');
    }
  },

  async importPresets(inputEl) {
    const file = inputEl?.files?.[0];
    if (!file) return;
    try {
      const text  = await file.text();
      const count = SwHubPresets.importJsonText('interfaces', text);
      this.renderPresetBar();
      SwHubUI.log(`Imported ${count} Interface preset(s) from ${file.name}.`, 'ok');
    } catch (err) {
      alert(`Failed to import presets: ${err.message}`);
    } finally {
      inputEl.value = '';
    }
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
  // #endregion 02. GRAPH TOOLBAR, STATUS PILLS, PRESETS & COLUMN PICKERS

  // #region 03. LIVE INTERFACE CUSTOM PROPERTY SCHEMA & FILTER BUILDER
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
  // #endregion 03. LIVE INTERFACE CUSTOM PROPERTY SCHEMA & FILTER BUILDER

  // #region 04. SEARCH EXECUTION, SELECTION, CSV EXPORT & HANDOFF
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
    this.renderStatusPills();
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

  getVisibleColumnDefs() {
    const baseCols = [
      { key: 'StatusText', label: 'Status' },
      { key: 'Node',       label: 'Node' },
      { key: 'IPAddress',  label: 'IP Address' },
      { key: 'Caption',    label: 'Interface Caption' },
      { key: 'Vendor',     label: 'Vendor' }
    ];
    const telCols = TELEMETRY_COLUMN_DEFS.filter(c => this.selectedTelemetryCols.has(c.key));
    const cpCols  = this.includedCpFields.map(f => ({ key: `CP:${f}`, label: f, isCp: true }));
    return { baseCols, telCols, cpCols, allCols: [...baseCols, ...telCols, ...cpCols] };
  },

  exportCsv() {
    if (!this.visibleRows || this.visibleRows.length === 0) {
      alert('No visible interface rows to export.');
      return;
    }

    const { allCols } = this.getVisibleColumnDefs();
    const headers = allCols.map(c => c.label);
    const telMap  = new Map(TELEMETRY_COLUMN_DEFS.map(c => [c.key, c]));

    const csvRows = this.visibleRows.map(r => allCols.map(c => {
      const tel = telMap.get(c.key);
      if (tel) {
        const raw = r[tel.key];
        if (tel.type === 'bits')  return fmtBitsShort(raw);
        if (tel.type === 'pct')   return `${Number(raw || 0).toFixed(1)}%`;
        if (tel.type === 'poll')  return raw ? `${raw}m` : '9m';
        return raw ?? '';
      }
      return this.getDisplayCellValue(r, c.key);
    }));

    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    SwHubExport.downloadCsv(`swhub-interfaces-${stamp}.csv`, headers, csvRows);
    SwHubUI.log(`Exported ${csvRows.length} interface row(s) to CSV${SwHubCloak.enabled ? ' (Cloak-masked)' : ''}.`, 'ok');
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
    if (typeof DiscoverUI === 'undefined') {
      SwHubUI.log('Discovery module controller (swhub-discover.js) is not loaded.', 'err');
      return;
    }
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

  applySelectionChange(idx, interfaceId, targetState, isShift) {
    const id = Number(interfaceId);
    if (isShift && this.lastClickedIdx !== null) {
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

  handleCheckClick(e, idx, interfaceId) {
    e.stopPropagation();
    this.applySelectionChange(idx, interfaceId, e.target.checked, e.shiftKey);
  },

  handleRowClick(e, idx, interfaceId) {
    if (e.target.closest('button, input, a, select, label')) return;
    const id = Number(interfaceId);
    const nextState = !this.selectedIfIds.has(id);
    this.applySelectionChange(idx, id, nextState, e.shiftKey);
  },
  // #endregion 04. SEARCH EXECUTION, SELECTION, CSV EXPORT & HANDOFF

  // #region 05. POLLING-AWARE METRICS & SVG GRAPHING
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
      const it = items[0];
      const dispNode = SwHubCloak.maskNode(it.node);
      const dispCap  = SwHubCloak.maskInterfaceCaption(it.caption);
      window.SwHubCharts.renderChart(slot, it, {
        metric:  this.graphMetric,
        minutes: this.graphMinutes,
        fitMode: this.graphFitMode,
        height:  230,
        title:   `${dispNode} - ${dispCap}`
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
          height:  240,
          title:   combined.node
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
          const dispNode = SwHubCloak.maskNode(it.node);
          const dispCap  = SwHubCloak.maskInterfaceCaption(it.caption);
          window.SwHubCharts.renderChart(target, it, {
            metric:  this.graphMetric,
            minutes: this.graphMinutes,
            fitMode: this.graphFitMode,
            height:  215,
            title:   `${dispNode} - ${dispCap}`
          });
        }
      });
    } catch (err) {
      cardsEl.innerHTML = `<div class="swhub-chart-empty">Error loading Graph Grid: ${escHtml(SwHubCloak.maskFreeText(err.message))}</div>`;
    }
  },

  async exportGridPng() {
    const panel = document.getElementById('ifs-graph-grid-panel');
    const title = document.getElementById('ifs-grid-title')?.textContent || 'Interface Graph Grid';
    const sub   = document.getElementById('ifs-grid-sub')?.textContent || '';
    const ok = await window.SwHubCharts.exportGridPng(panel, title, sub);
    if (ok) {
      SwHubUI.log(`Exported stitched Interface Graph Grid PNG${SwHubCloak.enabled ? ' (Cloak-masked)' : ''}.`, 'ok');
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
  // #endregion 05. POLLING-AWARE METRICS & SVG GRAPHING

  // #region 06. DYNAMIC TABLE RENDERER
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

    const { telCols, allCols } = this.getVisibleColumnDefs();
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
        <tr class="${isSel ? 'row-selected' : ''}" onclick="IfSearchUI.handleRowClick(event, ${idx}, ${id})">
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
  // #endregion 06. DYNAMIC TABLE RENDERER
};