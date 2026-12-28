// ============================================================================
// web/assets/swhub-discover.js
// "I find your lack of interface descriptions disturbing."
// Controller for Up/Up Interface Discovery: Dry-Run SNMP scans, Shift+Click
// selection, Avengers node handoffs, and selective live Orion commits.
// ============================================================================

// #region 01. STATE & FILTER RESET
const DiscoverUI = {
  rows: [],
  visibleRows: [],
  selectedKeys: new Set(),
  lastClickedIdx: null,
  sortField: 'Node',
  sortAsc: true,

  // Nuke the filters from orbit. It's the only way to be sure.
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
  // #endregion 01. STATE & FILTER RESET

  // #region 02. AVENGERS HANDOFF & DRY-RUN SCAN
  // Catches unique nodes tossed over from Interface Explorer so weak meatbags
  // don't have to re-type 14 router names like it's 1997.
  async receiveNodesHandoff(nodeNames, autoScan = true) {
    const unique = Array.from(new Set(nodeNames.filter(Boolean)));
    if (unique.length === 0) return;

    // Anchor each node with ^...$ so "core-1" doesn't accidentally drag in "core-10" through "core-199"
    const expr = unique.map(n => `^${n}$`).join(' OR ');

    ['disc-vendor', 'disc-model', 'disc-firmware', 'disc-table-filter'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });

    const capEl = document.getElementById('disc-caption');
    if (capEl) {
      if (SwHubCloak.enabled) {
        // Keep the real nodes hidden in dataset while the projector only sees shiny fake names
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

  // Safe Dry-Run SNMP discovery - zero Orion objects harmed during this scan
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
  // #endregion 02. AVENGERS HANDOFF & DRY-RUN SCAN

  // #region 03. TABLE SORTING, FILTERING & RENDERING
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
      // Filter against what the human actually sees on screen (real or cloaked)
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

      // Already-added rows are retired to the hall of fame; skip click wiring
      if (!isAdded) {
        tr.addEventListener('click', (e) => this.handleRowClick(e, idx));
      }
      tbody.appendChild(tr);
    });

    document.getElementById('disc-master-check').checked = (selectableVisible > 0 && selectedVisible === selectableVisible);
  },
  // #endregion 03. TABLE SORTING, FILTERING & RENDERING

  // #region 04. SELECTION & LIVE COMMIT (POINT OF NO RETURN)
  // Full-row click + Shift+Click range selection, because clicking 47 tiny checkboxes
  // one by one is how carpal tunnel and villain origin stories begin.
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

    // Stage-safe demo guard: nobody wants to accidentally modify prod in front of a SWUG crowd
    if (SwHubCloak.enabled) {
      btn.disabled = true;
      btn.textContent = 'Commit Locked (Cloak Mode)';
    } else {
      btn.disabled = (count === 0);
      btn.textContent = `Commit Selected (${count})`;
    }
  },

  // Maximum effort: push only the checked interfaces into Orion with default pollers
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
      // Refresh top-level Orion interface KPI count so the dashboard flexes the new total
      SwHubUI.testConnection();
    } catch (err) {
      SwHubUI.log(`Commit network error: ${err.message}`, 'err');
    } finally {
      this.updateSelectionBadges();
    }
  }
  // #endregion 04. SELECTION & LIVE COMMIT (POINT OF NO RETURN)
};