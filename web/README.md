# web/ - Local SW-Hub Web Console

> *"Where we're going, we don't need IIS."*

This folder contains the standalone PowerShell HTTP server (`Start-SwHubWeb.ps1`), the single-page web interface (`index.html`), and its zero-dependency frontend assets (`swhub.css`, `swhub.js`, and `swhub-charts.js`).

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

* **3-Zone Anchored Top Bar:** Brand on the left, live SWIS server pill centered independently (ready for future Dev/Prod quick-toggle), and fixed-width **Cloak** + action buttons on the right so resizing the server label never shifts a button under your cursor.
* **Cloak / Demo Mode (`Alt+Shift+C`):** Deterministically masks server/web engine names, paths, node captions, IPv4 addresses (RFC 5737), interface descriptions, view/group titles, CP values, and console/log output without re-querying Orion, while locking live Commits and Imports.
* **Info / Credits Modal:** Auto-injected into every module header from `#HUB_META_*` script tags with clickable THWACK/GitHub/email links and a copy-paste contributor template.

---

## File Map

| File | Role |
|---|---|
| `Start-SwHubWeb.ps1` | Local `.NET HttpListener` server, RAM-only session state, `#HUB_META_*` scanner (top 30 lines), static/ZIP file serving, and JSON API router. |
| `index.html` | Single-page console shell: top nav bar, dynamic sidebar, Overview KPIs, module stages, Log Viewer, and Connection modal. |
| `assets/swhub.css` | SolarWinds UI palette, 3-zone topbar grid, responsive tables, CP filter chips, Cloak Mode, charts, Views tabs, and Wireframe Blueprint modal styles. |
| `assets/swhub.js` | `SwHubCloak` engine, `SwHubUI` core controller, `DiscoverUI`, `IfSearchUI` (telemetry, graphing, Discovery handoff), and `ViewsUI` (export, Dry-Run import, wireframe layout modal). |
| `assets/swhub-charts.js` | Zero-dependency vanilla SVG chart engine with `StatCollection` polling-cycle normalization, hover crosshairs, and Combined Total rollup. |

---

## Active API Endpoints

### Core & Lookups
* `GET /api/health` - Returns active server, connection mode, and credential vault status.
* `POST /api/connection/test` - Tests or switches the active SWIS server/mode in RAM and returns live Node/Interface counts.
* `GET /api/modules` - Dynamically scans `modules/` for `#HUB_META_*` scripts (including attribution headers).
* `GET /api/lookups/nodes` - Returns live distinct `Vendor` and `MachineType` values for filter dropdowns.
* `GET /api/cp/schema?entity=Interfaces` - Pulls live Custom Property definitions scoped to the requested entity.
* `GET /api/cp/values?entity=Interfaces&field=<Name>` - Returns configured + live distinct values for a Custom Property.
* `GET /api/logs` / `GET /api/logs?file=<name>` - Lists daily logs or tails the last 400 lines of a specific log.
* `POST /api/shutdown` - Cleanly stops the local listener loop.

### Interfaces Modules
* `POST /api/modules/discover-interfaces/scan` - Runs `Discover-UpInterfaces.ps1` in safe Dry-Run mode.
* `POST /api/modules/discover-interfaces/commit` - Commits only the user-selected `NodeID:ifIndex` rows.
* `POST /api/modules/search-interfaces/query` - Runs `Search-Interfaces.ps1` with live telemetry, optional `minLiveBps` idle filter, and stacked CP filters.
* `POST /api/modules/search-interfaces/metrics` - Queries `Orion.NPM.InterfaceTraffic` / `InterfaceErrors` alongside live `StatCollection` intervals for polling-aware graphing.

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