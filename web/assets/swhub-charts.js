// ============================================================================
// web/assets/swhub-charts.js
// "Enhance. Stop. Move in. Pull out." - Zero-dependency SVG Chart Engine.
// Handles polling-cycle (StatCollection) normalization, hover tooltips,
// series toggles, and combined multi-interface traffic aggregation.
// ============================================================================

// #region 01. METRIC DEFINITIONS & FORMATTERS
window.SwHubCharts = (() => {
  const METRIC_DEFS = {
    bandwidth: {
      label: 'Bandwidth',
      unitType: 'bits',
      series: [
        { key: 'inAvg',  idx: 1, name: 'In Avg',  color: '#0073AE', area: true,  dash: false, agg: 'avg' },
        { key: 'outAvg', idx: 2, name: 'Out Avg', color: '#F99D1C', area: true,  dash: false, agg: 'avg' },
        { key: 'inMax',  idx: 3, name: 'In Max',  color: '#0369A1', area: false, dash: true,  agg: 'max' },
        { key: 'outMax', idx: 4, name: 'Out Max', color: '#C2410C', area: false, dash: true,  agg: 'max' }
      ]
    },
    utilization: {
      label: 'Utilization %',
      unitType: 'pct',
      series: [
        { key: 'inUtil',  idx: 1, name: 'In Util %',  color: '#0073AE', area: true, dash: false, agg: 'avg' },
        { key: 'outUtil', idx: 2, name: 'Out Util %', color: '#F99D1C', area: true, dash: false, agg: 'avg' }
      ]
    },
    errors: {
      label: 'Errors',
      unitType: 'count',
      series: [
        { key: 'inErr',   idx: 1, name: 'In Errors',       color: '#DC2626', area: false, dash: false, agg: 'sum' },
        { key: 'outErr',  idx: 2, name: 'Out Errors',      color: '#F59E0B', area: false, dash: false, agg: 'sum' },
        { key: 'crcErr',  idx: 3, name: 'CRC Align',       color: '#7C3AED', area: false, dash: true,  agg: 'sum' },
        { key: 'lateCol', idx: 4, name: 'Late Collisions', color: '#0F766E', area: false, dash: true,  agg: 'sum' }
      ]
    },
    discards: {
      label: 'Discards',
      unitType: 'count',
      series: [
        { key: 'inDisc',  idx: 1, name: 'In Discards',  color: '#D97706', area: true, dash: false, agg: 'sum' },
        { key: 'outDisc', idx: 2, name: 'Out Discards', color: '#2563EB', area: true, dash: false, agg: 'sum' }
      ]
    },
    packets: {
      label: 'Packets',
      unitType: 'count',
      series: [
        { key: 'inTot',  idx: 1, name: 'In Total Pkts',  color: '#0073AE', area: false, dash: false, agg: 'avg' },
        { key: 'outTot', idx: 2, name: 'Out Total Pkts', color: '#F99D1C', area: false, dash: false, agg: 'avg' },
        { key: 'inUni',  idx: 3, name: 'In Unicast',     color: '#0369A1', area: false, dash: true,  agg: 'avg' },
        { key: 'outUni', idx: 4, name: 'Out Unicast',    color: '#C2410C', area: false, dash: true,  agg: 'avg' }
      ]
    },
    volUtil: {
      label: 'Volume Utilization %',
      unitType: 'pct',
      series: [
        { key: 'pctUsed', idx: 1, name: 'Disk Used %', color: '#0073AE', area: true, dash: false, agg: 'avg' }
      ]
    },
    volSpace: {
      label: 'Volume Capacity',
      unitType: 'bytes',
      series: [
        { key: 'diskUsed', idx: 1, name: 'Space Used', color: '#F99D1C', area: true,  dash: false, agg: 'avg' },
        { key: 'diskSize', idx: 2, name: 'Total Size', color: '#0073AE', area: false, dash: true,  agg: 'max' }
      ]
    }
  };

  function fmtBits(val) {
    if (val === null || val === undefined || isNaN(val)) return '-';
    let n = Number(val);
    const units = ['bps', 'Kbps', 'Mbps', 'Gbps', 'Tbps'];
    let u = 0;
    while (Math.abs(n) >= 1000 && u < units.length - 1) { n /= 1000; u++; }
    return `${n.toFixed(u === 0 ? 0 : (Math.abs(n) >= 100 ? 1 : 2))} ${units[u]}`;
  }

  function fmtBytes(val) {
    if (val === null || val === undefined || isNaN(val)) return '-';
    let n = Number(val);
    const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    let u = 0;
    while (Math.abs(n) >= 1024 && u < units.length - 1) { n /= 1024; u++; }
    return `${n.toFixed(u === 0 ? 0 : (Math.abs(n) >= 100 ? 1 : 2))} ${units[u]}`;
  }

  function fmtPct(val) {
    if (val === null || val === undefined || isNaN(val)) return '-';
    return `${Number(val).toFixed(1)}%`;
  }

  function fmtCount(val) {
    if (val === null || val === undefined || isNaN(val)) return '-';
    const n = Number(val);
    if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
    return Number.isInteger(n) ? n.toLocaleString() : n.toFixed(1);
  }

  function formatValue(val, unitType) {
    if (unitType === 'bits')  return fmtBits(val);
    if (unitType === 'bytes') return fmtBytes(val);
    if (unitType === 'pct')   return fmtPct(val);
    return fmtCount(val);
  }

  function formatTimeAxis(ts, spanMinutes) {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (spanMinutes <= 1440) return `${hh}:${mm}`;
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    if (spanMinutes >= 20160) return `${mo}/${dd}`;
    return `${mo}/${dd} ${hh}:${mm}`;
  }

  function formatTooltipTime(ts) {
    const d = new Date(ts);
    return d.toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  // #endregion 01. METRIC DEFINITIONS & FORMATTERS

  // #region 02. POLLING-AWARE NORMALIZATION & BUCKETING
  function computeMedianDeltaMinutes(points) {
    if (!points || points.length < 2) return null;
    const deltas = [];
    for (let i = 1; i < points.length; i++) {
      const diff = (points[i][0] - points[i - 1][0]) / 60000;
      if (diff > 0.25) deltas.push(diff);
    }
    if (deltas.length === 0) return null;
    deltas.sort((a, b) => a - b);
    return Math.round(deltas[Math.floor(deltas.length / 2)]);
  }

  function resolveBucketMinutes(points, statCollection, fitMode) {
    const pollMin = Math.max(1, Number(statCollection) || 9);
    const medMin  = computeMedianDeltaMinutes(points);

    if (fitMode === 'raw') {
      return { bucketMin: 0, effectiveCadenceMin: Math.max(pollMin, medMin || pollMin), modeLabel: 'Raw (Connected)' };
    }
    if (fitMode !== 'auto') {
      const fixed = Math.max(1, Number(fitMode) || 15);
      return { bucketMin: fixed, effectiveCadenceMin: Math.max(fixed, pollMin, medMin || fixed), modeLabel: `${fixed}m Fit` };
    }

    // Auto-Fit: align to the coarser of StatCollection and actual Orion sample cadence
    const autoBucket = Math.max(pollMin, medMin || pollMin);
    return { bucketMin: autoBucket, effectiveCadenceMin: autoBucket, modeLabel: `Auto (${autoBucket}m)` };
  }

  function normalizeSeriesPoints(rawPoints, metricDef, statCollection, fitMode) {
    const sorted = (rawPoints || [])
      .filter(p => Array.isArray(p) && p.length >= 2 && p[0] != null)
      .slice()
      .sort((a, b) => a[0] - b[0]);

    const { bucketMin, effectiveCadenceMin, modeLabel } = resolveBucketMinutes(sorted, statCollection, fitMode);
    if (sorted.length === 0) {
      return { rows: [], bucketMin, effectiveCadenceMin, modeLabel };
    }

    // Raw mode: keep exact SWIS timestamps as-is
    if (bucketMin <= 0) {
      return { rows: sorted, bucketMin: 0, effectiveCadenceMin, modeLabel };
    }

    // Snap timestamps to aligned buckets so polling cadence matches chart resolution cleanly
    const bucketMs = bucketMin * 60000;
    const buckets  = new Map();

    for (const pt of sorted) {
      const bKey = Math.floor(pt[0] / bucketMs) * bucketMs;
      let acc = buckets.get(bKey);
      if (!acc) {
        acc = { ts: bKey, sums: {}, maxs: {}, cnts: {} };
        buckets.set(bKey, acc);
      }
      for (const s of metricDef.series) {
        const val = pt[s.idx];
        if (val !== null && val !== undefined && !isNaN(val)) {
          const n = Number(val);
          acc.sums[s.idx] = (acc.sums[s.idx] || 0) + n;
          acc.cnts[s.idx] = (acc.cnts[s.idx] || 0) + 1;
          acc.maxs[s.idx] = (acc.maxs[s.idx] === undefined) ? n : Math.max(acc.maxs[s.idx], n);
        }
      }
    }

    const out = [];
    Array.from(buckets.keys()).sort((a, b) => a - b).forEach(ts => {
      const acc = buckets.get(ts);
      const row = [ts];
      for (const s of metricDef.series) {
        const cnt = acc.cnts[s.idx] || 0;
        if (cnt === 0) {
          row[s.idx] = null;
        } else if (s.agg === 'max') {
          row[s.idx] = acc.maxs[s.idx];
        } else if (s.agg === 'sum') {
          row[s.idx] = acc.sums[s.idx];
        } else {
          row[s.idx] = acc.sums[s.idx] / cnt;
        }
      }
      out.push(row);
    });

    return { rows: out, bucketMin, effectiveCadenceMin, modeLabel };
  }

  function buildCombinedBandwidth(interfaces, fitMode) {
    // Align all selected interfaces to a shared bucket (>= slowest StatCollection) before summing
    const maxPoll = Math.max(...interfaces.map(i => Number(i.statCollection) || 9), 5);
    const sharedFit = (fitMode === 'auto' || fitMode === 'raw') ? String(Math.max(maxPoll, 15)) : fitMode;
    const bucketMin = Math.max(1, Number(sharedFit) || 15);
    const bucketMs  = bucketMin * 60000;
    const byBucket  = new Map();

    for (const iface of interfaces) {
      const perIf = new Map();
      for (const pt of (iface.points || [])) {
        if (!Array.isArray(pt) || pt[0] == null) continue;
        const bKey = Math.floor(pt[0] / bucketMs) * bucketMs;
        let a = perIf.get(bKey);
        if (!a) { a = { inAvg: 0, outAvg: 0, inMax: 0, outMax: 0, c: 0 }; perIf.set(bKey, a); }
        a.inAvg  += Number(pt[1] || 0);
        a.outAvg += Number(pt[2] || 0);
        a.inMax   = Math.max(a.inMax, Number(pt[3] || 0));
        a.outMax  = Math.max(a.outMax, Number(pt[4] || 0));
        a.c++;
      }
      perIf.forEach((a, bKey) => {
        let tot = byBucket.get(bKey);
        if (!tot) { tot = [bKey, 0, 0, 0, 0]; byBucket.set(bKey, tot); }
        tot[1] += a.inAvg / a.c;
        tot[2] += a.outAvg / a.c;
        tot[3] += a.inMax;
        tot[4] += a.outMax;
      });
    }

    const pts = Array.from(byBucket.values()).sort((a, b) => a[0] - b[0]);
    // Trim in-progress final bucket if multiple buckets exist so combined line doesn't dip artificially
    if (pts.length > 2) pts.pop();

    return {
      interfaceId: 'combined',
      node: `Combined Total (${interfaces.length} interfaces)`,
      caption: `Aligned to ${bucketMin}-min shared buckets (interface averages summed)`,
      statCollection: bucketMin,
      points: pts
    };
  }
  // #endregion 02. POLLING-AWARE NORMALIZATION & BUCKETING

  // #region 03. SVG RENDERER & INTERACTIVE TOOLTIP
  function renderChart(container, entityData, opts = {}) {
    const metricKey = opts.metric || 'bandwidth';
    const minutes   = Number(opts.minutes) || 4320;
    const fitMode   = opts.fitMode || 'auto';
    const height    = Number(opts.height) || 235;
    const metricDef = METRIC_DEFS[metricKey] || METRIC_DEFS.bandwidth;

    const norm = normalizeSeriesPoints(entityData.points, metricDef, entityData.statCollection, fitMode);
    const rows = norm.rows;
    const hiddenKeys = new Set();

    container.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'swhub-chart-wrap';

    // Header bar: Polling cadence badge + summary stats
    const pollBadge = `Poll: ${entityData.statCollection || 9}m &bull; Fit: ${norm.modeLabel}`;
    const header = document.createElement('div');
    header.className = 'swhub-chart-meta';
    header.innerHTML = `
      <span class="swhub-chart-pill">${pollBadge}</span>
      <span class="swhub-chart-pill">${rows.length} pt(s)</span>
      <span class="swhub-chart-stats"></span>
    `;
    wrap.appendChild(header);

    // Legend with clickable series toggles
    const legend = document.createElement('div');
    legend.className = 'swhub-chart-legend';
    metricDef.series.forEach(s => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'swhub-legend-btn';
      item.innerHTML = `<span class="swhub-legend-swatch" style="background:${s.color};${s.dash ? 'border-bottom:2px dashed #fff;' : ''}"></span>${s.name}`;
      item.addEventListener('click', () => {
        if (hiddenKeys.has(s.key)) hiddenKeys.delete(s.key);
        else hiddenKeys.add(s.key);
        item.classList.toggle('is-hidden', hiddenKeys.has(s.key));
        drawSvg();
      });
      legend.appendChild(item);
    });
    wrap.appendChild(legend);

    // SVG stage + floating tooltip
    const stage = document.createElement('div');
    stage.className = 'swhub-chart-stage';
    const tip = document.createElement('div');
    tip.className = 'swhub-chart-tooltip hidden';
    wrap.appendChild(stage);
    wrap.appendChild(tip);
    container.appendChild(wrap);

    function drawSvg() {
      if (rows.length === 0) {
        stage.innerHTML = '<div class="swhub-chart-empty">No polling data returned for this timeframe.</div>';
        return;
      }

      const activeSeries = metricDef.series.filter(s => !hiddenKeys.has(s.key));
      const W = Math.max(stage.clientWidth || 640, 320);
      const H = height;
      const pad = { top: 12, right: 16, bottom: 28, left: 66 };
      const plotW = W - pad.left - pad.right;
      const plotH = H - pad.top - pad.bottom;

      const minX = rows[0][0];
      const maxX = rows[rows.length - 1][0];
      const spanX = Math.max(maxX - minX, 60000);

      let maxY = 0;
      let peakPrimary = 0;
      let sumPrimary  = 0;
      let cntPrimary  = 0;

      for (const r of rows) {
        for (const s of activeSeries) {
          const v = r[s.idx];
          if (v !== null && v !== undefined && !isNaN(v)) {
            if (v > maxY) maxY = v;
          }
        }
        const pVal = r[metricDef.series[0].idx];
        if (pVal !== null && pVal !== undefined && !isNaN(pVal)) {
          sumPrimary += pVal;
          cntPrimary++;
          if (pVal > peakPrimary) peakPrimary = pVal;
        }
      }

      const statsEl = header.querySelector('.swhub-chart-stats');
      if (statsEl && cntPrimary > 0) {
        const avgStr  = formatValue(sumPrimary / cntPrimary, metricDef.unitType);
        const peakStr = formatValue(peakPrimary, metricDef.unitType);
        statsEl.textContent = `${metricDef.series[0].name} Avg: ${avgStr} | Peak: ${peakStr}`;
      }

      if (metricDef.unitType === 'pct') {
        maxY = Math.max(10, Math.min(100, Math.ceil(maxY / 10) * 10));
      } else {
        maxY = maxY <= 0 ? 10 : maxY * 1.12;
      }

      const xScale = ts => pad.left + ((ts - minX) / spanX) * plotW;
      const yScale = v  => pad.top + plotH - (Math.max(0, v) / maxY) * plotH;

      // Smart gap threshold: only break line on genuine polling outages (> 2.5x cadence), never on normal polling cycles
      const gapThresholdMs = (fitMode === 'raw')
        ? Number.POSITIVE_INFINITY
        : Math.max(norm.effectiveCadenceMin * 2.5, 15) * 60000;

      let svgParts = [];
      svgParts.push(`<svg class="swhub-svg" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none">`);

      // Horizontal gridlines & Y labels
      const yTicks = 4;
      for (let i = 0; i <= yTicks; i++) {
        const val = (maxY / yTicks) * i;
        const y   = yScale(val).toFixed(1);
        svgParts.push(`<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="#e2e8f0" stroke-width="1" />`);
        svgParts.push(`<text x="${pad.left - 8}" y="${Number(y) + 3.5}" text-anchor="end" font-size="10" fill="#64748b">${formatValue(val, metricDef.unitType)}</text>`);
      }

      // Vertical X ticks
      const xTicks = Math.min(6, Math.max(2, Math.floor(plotW / 115)));
      for (let i = 0; i <= xTicks; i++) {
        const ts = minX + (spanX / xTicks) * i;
        const x  = xScale(ts).toFixed(1);
        svgParts.push(`<line x1="${x}" y1="${pad.top}" x2="${x}" y2="${pad.top + plotH}" stroke="#f1f5f9" stroke-width="1" />`);
        svgParts.push(`<text x="${x}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#64748b">${formatTimeAxis(ts, minutes)}</text>`);
      }

      // Draw each active series (area fills first, then crisp strokes)
      for (const s of activeSeries) {
        const segments = [];
        let seg = [];
        let prevTs = null;

        for (const r of rows) {
          const val = r[s.idx];
          if (val === null || val === undefined || isNaN(val)) {
            if (seg.length) { segments.push(seg); seg = []; }
            prevTs = null;
            continue;
          }
          if (prevTs !== null && (r[0] - prevTs) > gapThresholdMs) {
            if (seg.length) { segments.push(seg); seg = []; }
          }
          seg.push([xScale(r[0]), yScale(val)]);
          prevTs = r[0];
        }
        if (seg.length) segments.push(seg);

        const baseY = (pad.top + plotH).toFixed(1);
        for (const pts of segments) {
          if (pts.length === 1) {
            svgParts.push(`<circle cx="${pts[0][0].toFixed(1)}" cy="${pts[0][1].toFixed(1)}" r="3" fill="${s.color}" />`);
            continue;
          }
          const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
          if (s.area) {
            const areaD = `${lineD} L${pts[pts.length - 1][0].toFixed(1)},${baseY} L${pts[0][0].toFixed(1)},${baseY} Z`;
            svgParts.push(`<path d="${areaD}" fill="${s.color}" fill-opacity="0.11" stroke="none" />`);
          }
          const dashAttr = s.dash ? ' stroke-dasharray="4 3"' : '';
          svgParts.push(`<path d="${lineD}" fill="none" stroke="${s.color}" stroke-width="${s.dash ? '1.4' : '2'}"${dashAttr} stroke-linejoin="round" />`);
        }
      }

      // Hover crosshair line & transparent hit area
      svgParts.push(`<line class="swhub-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 3" style="display:none;" />`);
      svgParts.push(`<rect class="swhub-hit" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair;" />`);
      svgParts.push(`</svg>`);

      stage.innerHTML = svgParts.join('');

      const svgEl = stage.querySelector('svg');
      const hitEl = stage.querySelector('.swhub-hit');
      const cross = stage.querySelector('.swhub-crosshair');

      hitEl.addEventListener('mousemove', (e) => {
        const rect = svgEl.getBoundingClientRect();
        const relX = ((e.clientX - rect.left) / rect.width) * W;
        const targetTs = minX + ((relX - pad.left) / plotW) * spanX;

        // Binary search nearest timestamp
        let lo = 0, hi = rows.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (rows[mid][0] < targetTs) lo = mid + 1;
          else hi = mid;
        }
        if (lo > 0 && Math.abs(rows[lo - 1][0] - targetTs) < Math.abs(rows[lo][0] - targetTs)) lo--;
        const pt = rows[lo];
        const cx = xScale(pt[0]);

        cross.setAttribute('x1', cx.toFixed(1));
        cross.setAttribute('x2', cx.toFixed(1));
        cross.style.display = 'block';

        const lines = activeSeries.map(s => {
          const valStr = formatValue(pt[s.idx], metricDef.unitType);
          return `<div><span class="swhub-tip-dot" style="background:${s.color}"></span>${s.name}: <strong>${valStr}</strong></div>`;
        }).join('');

        tip.innerHTML = `<div class="swhub-tip-time">${formatTooltipTime(pt[0])}</div>${lines}`;
        tip.classList.remove('hidden');

        const pxX = (cx / W) * rect.width;
        const tipW = tip.offsetWidth || 170;
        const leftPos = (pxX + tipW + 18 > rect.width) ? Math.max(6, pxX - tipW - 12) : (pxX + 12);
        tip.style.left = `${leftPos}px`;
        tip.style.top  = '46px';
      });

      hitEl.addEventListener('mouseleave', () => {
        cross.style.display = 'none';
        tip.classList.add('hidden');
      });
    }

    drawSvg();
  }
  // #endregion 03. SVG RENDERER & INTERACTIVE TOOLTIP

  return { METRIC_DEFS, renderChart, buildCombinedBandwidth, formatValue, fmtBytes };
})();