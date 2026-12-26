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

## File Map

| File | Role |
|---|---|
| `Start-SwHubWeb.ps1` | Local `.NET HttpListener` server, RAM-only session state, `#HUB_META_*` scanner, and JSON API router. |
| `index.html` | Single-page console shell: top nav bar, dynamic sidebar, Overview KPIs, module stages, Log Viewer, and Connection modal. |
| `assets/swhub.css` | SolarWinds UI palette, responsive tables, CP filter chips, Info/Credits modal, and chart layout styles. |
| `assets/swhub.js` | Core `SwHubUI` controller, `DiscoverUI`, `IfSearchUI` (telemetry, graphing, Discovery handoff), and modal helpers. |
| `assets/swhub-charts.js` | Zero-dependency vanilla SVG chart engine with `StatCollection` polling-cycle normalization, hover crosshairs, and Combined Total rollup. |

---

## Active API Endpoints

* `GET /api/health` — Returns active server, connection mode, and credential vault status.
* `POST /api/connection/test` — Tests or switches the active SWIS server/mode in RAM and returns live Node/Interface counts.
* `GET /api/modules` — Dynamically scans `modules/` for `#HUB_META_*` scripts (including optional author/links/credits headers).
* `GET /api/lookups/nodes` — Returns live distinct `Vendor` and `MachineType` values for filter dropdowns.
* `GET /api/cp/schema?entity=Interfaces` — Pulls live Custom Property definitions scoped to the requested entity.
* `GET /api/cp/values?entity=Interfaces&field=<Name>` — Returns configured + live distinct values for a Custom Property.
* `POST /api/modules/discover-interfaces/scan` — Runs `Discover-UpInterfaces.ps1` in safe Dry-Run mode.
* `POST /api/modules/discover-interfaces/commit` — Commits only the user-selected `NodeID:ifIndex` rows.
* `POST /api/modules/search-interfaces/query` — Runs `Search-Interfaces.ps1` with live telemetry, optional `minLiveBps` idle filter, and stacked CP filters.
* `POST /api/modules/search-interfaces/metrics` — Queries `Orion.NPM.InterfaceTraffic` / `InterfaceErrors` alongside live `StatCollection` intervals for polling-aware graphing.
* `GET /api/logs` / `GET /api/logs?file=<name>` — Lists daily logs or tails the last 400 lines of a specific log.
* `POST /api/shutdown` — Cleanly stops the local listener loop.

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
  <summary><strong>Auto-Registered Preview / Drop-In Module Stage</strong></summary>
  <br />
  <p>Any script in <code>modules/&lt;Category&gt;/</code> with <code>#HUB_META_*</code> headers automatically appears in the sidebar and routes here until a custom UI stage is built.</p>
  <img src="../docs/images/roadmap-placeholder.png" alt="SW-Hub Placeholder Module Stage" width="100%" />
</details>