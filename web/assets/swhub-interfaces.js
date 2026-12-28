// ============================================================================
// web/assets/swhub-interfaces.js
// "Look at all those blinking lights... half of them are probably 0 bps."
// Controller for Interface Explorer & Graphs: live telemetry columns, dynamic
// Interface Custom Property filters, polling-aware SVG charts, Graph Grid,
// and the Avengers handoff straight into Interface Discovery.
// ============================================================================

// #region 01. TELEMETRY COLUMN DEFINITIONS & STATE
// Columns we can toggle on/off without forcing Orion to re-query the database.
// Keeping the noisy error/discard counters off by default so the table fits on a normal monitor.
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

  // Graphing & multi-select state (capped at 25 because nobody needs 400 simultaneous SVGs)
  selectedIfIds: new Set(),
  lastClickedIdx: null,
  expandedIfIds: new Set(),
  gridOpen: false,
  graphMinutes: 4320, // 3 days default - long enough to spot weekday patterns, short enough to load fast
  graphMetric: 'bandwidth',
  graphFitMode: 'auto',
  hideFlatlinedGraphs: false,
  metricCache: new Map(),
  // #endregion 01. TELEMETRY COLUMN DEFINITIONS & STATE

  // #region 02. GRAPH TOOLBAR & TELEMETRY COLUMN PICKER
  // Injects the Graph toolbar & Multi-Interface Graph Grid panel right above the table
  // so index.html stays blissfully ignorant of our graphing shenanigans.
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
  // #endregion 02. GRAPH TOOLBAR & TELEMETRY COLUMN PICKER

  // #region 03. LIVE INTERFACE CUSTOM PROPERTY SCHEMA & FILTER BUILDER
  async ensureSchemaLoaded() {
    if (!this.schemaLoaded) {
      await this.loadSchema(false);
    }
  },

  // Pulls whatever bizarre Custom Properties your Orion admins invented over the last 12 years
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

      // Pre-select the first 4 CPs so the table isn't lonely on first load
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

  // Lazy-loads and caches distinct live CP values so we don't DDoS Orion every time you poke the dropdown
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
    // Automatically add the filtered CP as a visible table column so you can actually verify your filter worked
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

  // #region 04. SEARCH EXECUTION, SELECTION & DISCOVERY HANDOFF
  // Reset everything back to factory fresh (minus the regrets)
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

    // Hide Idle filters out interfaces pushing less than 1 Kbps (goodbye, 500 dead access ports)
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

  // "Avengers, assemble!" - Toss the unique parent nodes straight over to Interface Discovery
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

  // Capped at 25 because graphing 250 interfaces at once is how browser tabs meet their maker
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
  // #endregion 04. SEARCH EXECUTION, SELECTION & DISCOVERY HANDOFF

  // #region 05. POLLING-AWARE METRICS & SVG GRAPHING
  // Fetches only the uncached interface/metric/timeframe combos so switching Polling Fit stays instant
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

  // "He's dead, Jim." - Detects interfaces that stayed flatlined across the whole selected window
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

      // When graphing 2+ bandwidth circuits, auto-build a Combined Total rollup card at the top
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
  // #endregion 05. POLLING-AWARE METRICS & SVG GRAPHING

  // #region 06. DYNAMIC TABLE RENDERER
  renderTelemetryCell(row, colDef) {
    const val = row[colDef.key];
    if (colDef.type === 'bits') {
      return `<td class="mono-cell">${escHtml(fmtBitsShort(val))}</td>`;
    }
    if (colDef.type === 'pct') {
      const n = Number(val || 0);
      // 80%+ gets the angry red paint; 50%+ gets the "maybe check on that" amber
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

    // Re-hydrate any open inline charts after a sort or column toggle
    this.expandedIfIds.forEach(id => {
      if (document.getElementById(`ifs-inline-chart-${id}`)) {
        this.renderInlineChartSlot(id);
      }
    });
  }
  // #endregion 06. DYNAMIC TABLE RENDERER
};