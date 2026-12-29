# web/ - Local SW-Hub Web Console

> *"Where we're going, we don't need IIS."*

This folder contains the standalone PowerShell HTTP server (`Start-SwHubWeb.ps1`), the single-page web interface (`index.html`), and its zero-dependency modular frontend assets (`swhub.css`, `swhub-charts.js`, `swhub-core.js`, `swhub-discover.js`, `swhub-interfaces.js`, `swhub-volumes.js`, and `swhub-views.js`).

---

## How to Run

From `C:\Dev\SW-Hub`:

```powershell
# Default port (http://localhost:8085) and auto-open browser
.\web\Start-SwHubWeb.ps1 -OpenBrowser

# Custom port
.\web\Start-SwHubWeb.ps1 -Port 8086 -OpenBrowser
```

Press `Ctrl+C` in the terminal or click **Stop** in the top-right bar of the console to shut the listener down cleanly.

---

## Key Shell Features

* **3-Zone Anchored Top Bar & Per-Server Quick Switch:** Brand on the left, live SWIS server pill + `SavedServers` quick-switch dropdown + Permissions pill centered independently, and fixed-width **Cloak** + action buttons on the right so resizing the server label never shifts a button under your cursor.
* **Per-Server Auth & DPAPI Vault:** RAM session credentials and `server_auth.json` auth methods (`Auto`, `Credential`, `Certificate`, `Trusted`) are isolated per server hostname, with optional one-click **Save credentials to local DPAPI vault** per host in the Connection modal.
* **Orion User Permissions Indicators:** Live `Orion.Accounts` lookup (supporting direct accounts and Windows AD group inheritance) renders a top-bar role pill (`ADMIN`, `SCOPED`, `READ-ONLY`, `PERMS ?`), per-module access badges, and an advisory Permissions inspection modal.
* **Clean Sidebar Navigation:** Pins core entity categories (`Nodes` -> `Interfaces` -> `Volumes`) above a subtle divider before utility categories (`Views`), and tucks `v0.1.0-preview` placeholders into a collapsed **Coming Soon** drawer.
* **Explorer QoL & Synced Charting:** Full Select All / Deselect All toggle (`Shift+Click` range select), quick-click Status & Audit pills, saved search presets (`localStorage` + JSON export/import via `SwHubPresets`), client-side **Export CSV** (`SwHubExport`), **In Max / Out Max** primary bandwidth series, synchronized click-and-drag timeframe zoom across all open charts, single **PNG** + stitched **Export Grid PNG**, and inline/bulk Dry-Run `StatCollection` polling tuning.
* **Cloak / Demo Mode (`Alt+Shift+C`):** Deterministically masks server/web engine names (`orion-demo-01.example.local`, etc.), local paths, account/AD group names, node captions, IPv4 addresses (RFC 5737), interface descriptions, volume captions/paths, view/group titles, CP values, CSV/PNG exports, and console/log output without re-querying Orion, while locking live Commits, Removals, `StatCollection` writes, and Imports.
* **Info / Credits Modal:** Auto-injected into every module header from `#HUB_META_*` script tags with clickable THWACK/GitHub/email links and a copy-paste contributor template.

---

## File Map

| File | Role |
|---|---|
| `Start-SwHubWeb.ps1` | Local `.NET HttpListener` server, per-server RAM credential isolation, `#HUB_META_*` scanner (top 30 lines), `Orion.Accounts` permissions inspector, static/ZIP file serving, and JSON API router. |
| `index.html` | Single-page console shell: top nav bar, dynamic sidebar, Overview KPIs, module stages, Log Viewer, and multi-server Auth/Connection modal. |
| `assets/swhub.css` | SolarWinds UI palette, 3-zone topbar grid, permissions badges, quick-server/preset/StatCollection bars, responsive tables, capacity bars, CP filter chips, Cloak Mode, charts, Views tabs, and Wireframe Blueprint modal styles. |
| `assets/swhub-charts.js` | Zero-dependency vanilla SVG chart engine with `StatCollection` polling-cycle normalization, Max-primary bandwidth series, synchronized drag-to-zoom, hover crosshairs, byte/bit/pct formatters, Combined Total rollup, single PNG, and stitched Grid PNG export. |
| `assets/swhub-core.js` | `SwHubApi`, `SwHubState`, `SwHubPresets`, `SwHubExport`, `SwHubCloak` engine, `SwHubUI` shell, Per-Server Auth Switcher, Permissions modal, Info/Credits modal, clean sidebar renderer, logs, and bootstrap. |
| `assets/swhub-discover.js` | `DiscoverUI` controller for Up/Up Interface Discovery Dry-Run and selective commit. |
| `assets/swhub-interfaces.js` | `IfSearchUI` controller for Interface Explorer, live telemetry, Quick Status pills, Saved Presets, Interface CP filters, synced-zoom polling-aware charts, inline/bulk Dry-Run `StatCollection` tuning, CSV/Grid PNG export, and **Send to Discovery** handoff. |
| `assets/swhub-volumes.js` | `VolumeUI` controller for Volume Explorer & Audit, capacity bars, audit presets, Saved Presets, Volume CP filters, synced-zoom `Orion.VolumeUsageHistory` charts, CSV/Grid PNG export, and Dry-Run cleanup. |
| `assets/swhub-views.js` | `ViewsUI` controller for Orion Views Export, Dry-Run Import, and interactive Wireframe Layout Blueprint modal. |

---

## Active API Endpoints

### Core, Permissions & Lookups
* `GET /api/health` - Returns active server, `savedServers`, per-server `serverProfiles` (`authType`, vault/session status), connection mode, and cached permissions.
* `POST /api/connection/test` - Tests or switches the active SWIS server, mode, and auth type (`Auto`, `Credential`, `Certificate`, `Trusted`), optionally saving DPAPI credentials per server, and returns live Node/Interface counts plus `Orion.Accounts` permissions.
* `GET /api/modules` - Dynamically scans `modules/` for `#HUB_META_*` scripts (including permissions and attribution headers).
* `GET /api/lookups/nodes` - Returns live distinct `Vendor` and `MachineType` values for filter dropdowns.
* `GET /api/cp/schema?entity=<Entity>` - Pulls live Custom Property definitions scoped to `Interfaces`, `Nodes`, `Volumes`, or `Alerts`.
* `GET /api/cp/values?entity=<Entity>&field=<Name>` - Returns configured + live distinct values for a Custom Property.
* `GET /api/logs` / `GET /api/logs?file=<name>` - Lists daily logs or tails the last 400 lines of a specific log.
* `POST /api/shutdown` - Cleanly stops the local listener loop.

### Interfaces Modules
* `POST /api/modules/discover-interfaces/scan` - Runs `Discover-UpInterfaces.ps1` in safe Dry-Run mode.
* `POST /api/modules/discover-interfaces/commit` - Commits only the user-selected `NodeID:ifIndex` rows.
* `POST /api/modules/search-interfaces/query` - Runs `Search-Interfaces.ps1` with live telemetry, optional `minLiveBps` idle filter, and stacked CP filters.
* `POST /api/modules/search-interfaces/stat-collection` - Runs `Search-Interfaces.ps1 -Action SetStatCollection` in Dry-Run preview mode (or commits `StatCollection` updates when `commit: true`).
* `POST /api/modules/search-interfaces/metrics` - Queries `Orion.NPM.InterfaceTraffic` / `InterfaceErrors` alongside live `StatCollection` intervals for polling-aware graphing.

### Volumes Module
* `POST /api/modules/search-volumes/query` - Runs `Search-Volumes.ps1` with capacity telemetry, audit presets, stale sync detection, and stacked Volume CP filters.
* `POST /api/modules/search-volumes/metrics` - Queries `Orion.VolumeUsageHistory` (`PercentDiskUsed`, `DiskUsed`, `DiskSize`) alongside live `StatCollection` intervals.
* `POST /api/modules/search-volumes/remove` - Runs `Search-Volumes.ps1 -Action PreviewDelete` in Dry-Run mode (or commits `Remove-SwisObject` when `commit: true`).

### Orion Views Manager
* `GET /api/modules/views/list` - Lists live classic Orion views with column and widget counts.
* `POST /api/modules/views/export` - Exports selected ViewIDs (or all views) into a `.zip` archive under `exports/views/`.
* `GET /api/modules/views/archives` - Lists local `.zip` archives in `exports/views/`.
* `POST /api/modules/views/upload?fileName=<name>` - Uploads an existing `.zip` backup into `exports/views/`.
* `GET /api/modules/views/download?file=<name>` - Downloads a `.zip` archive from `exports/views/`.
* `POST /api/modules/views/preview` - Unpacks a `.zip` archive in `$env:TEMP` and runs a Dry-Run comparison against live `Orion.Views`.
* `POST /api/modules/views/layout` - Returns column widths, sibling ViewGroup tabs, and widget metadata for the Wireframe Blueprint modal (live or offline archive).
* `POST /api/modules/views/import` - Selectively commits checked views using the chosen conflict policy (`Skip`, `CreateCopy`, `Add`, `Replace`).

---

## Console Views

<details open>
  <summary><strong>Overview Dashboard &amp; Live Health</strong></summary>
  <br />
  <img src="../docs/images/overview-hub.png" alt="SW-Hub Overview Dashboard" width="100%" />
</details>

<details>
  <summary><strong>Volume Explorer &amp; Audit (Capacity Bars &amp; Audit Presets)</strong></summary>
  <br />
  <img src="../docs/images/volume-explorer.png" alt="Volume Explorer and Audit Dashboard" width="100%" />
</details>

<details>
  <summary><strong>Polling-Aware Interface Graphs &amp; Combined Total</strong></summary>
  <br />
  <img src="../docs/images/interface-graphs.png" alt="Polling-Aware Interface Bandwidth Graphs" width="100%" />
</details>

<details>
  <summary><strong>Orion Views Browser, Wireframe Blueprint &amp; Dry-Run Import</strong></summary>
  <br />
  <img src="../docs/images/views-export-preview.png" alt="Orion Views Wireframe Blueprint Preview" width="100%" />
  <br /><br />
  <img src="../docs/images/views-import-dryrun.png" alt="Orion Views Dry-Run Archive Import" width="100%" />
</details>

<details>
  <summary><strong>Auto-Registered Preview / Drop-In Module Stage</strong></summary>
  <br />
  <p>Any script in <code>modules/&lt;Category&gt;/</code> with <code>#HUB_META_*</code> headers automatically appears in the sidebar and routes here until a custom UI stage is built.</p>
  <img src="../docs/images/roadmap-placeholder.png" alt="SW-Hub Placeholder Module Stage" width="100%" />
</details>