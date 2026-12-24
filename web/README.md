# /web - SW-Hub Local Web Console

Zero-dependency browser interface for `SW-Hub`, powered by PowerShell's built-in `.NET HttpListener` and styled to match the SolarWinds Platform color scheme without touching IIS.

## How to Launch

From `C:\Dev\SW-Hub`:

```powershell
.\web\Start-SwHubWeb.ps1 -OpenBrowser
```

* **Default URL:** `http://localhost:8085` (override with `-Port 8086` if needed).
* **How to Stop:** Press `Ctrl+C` in the terminal or click **Stop** in the top-right nav bar.

## File Map

| File | Role |
| :--- | :--- |
| `Start-SwHubWeb.ps1` | Local HTTP server, RAM-only session state, static file server, and JSON API router. |
| `index.html` | Main shell: top nav bar, dynamic left sidebar, Overview KPI strip, Module stages, Log Viewer, and Switch Server modal. |
| `assets/swhub.css` | SolarWinds UI palette (`#222931`, `#F99D1C`, `#0073AE`, `#F2F4F7`), compact tables, and CP filter chips. |
| `assets/swhub.js` | `SwHubApi` fetch wrapper, `SwHubUI` core shell controller, and per-module controllers (`DiscoverUI`, `IfSearchUI`). |

## Active API Endpoints

* `GET /api/health` - Returns current server, connection mode, and credential vault status.
* `POST /api/connection/test` - Tests (or switches) the active SWIS target server/mode and returns live Node/Interface counts.
* `GET /api/modules` - Dynamically scans `modules\` for `#HUB_META_*` scripts.
* `GET /api/lookups/nodes` - Returns live distinct `Vendor` and `MachineType` values for searchable filter dropdowns.
* `GET /api/cp/schema?entity=Interfaces` - Pulls live Custom Property definitions strictly for the requested entity.
* `GET /api/cp/values?entity=Interfaces&field=<Name>` - Returns configured + live distinct values for a specific CP field.
* `POST /api/modules/discover-interfaces/scan` - Runs `Discover-UpInterfaces.ps1` in safe Dry-Run mode.
* `POST /api/modules/discover-interfaces/commit` - Commits only the user-checked `NodeID:ifIndex` rows.
* `POST /api/modules/search-interfaces/query` - Runs `Search-Interfaces.ps1` with stacked dynamic Interface CP filters.
* `GET /api/logs` / `GET /api/logs?file=<name>` - Lists daily logs or returns the last 400 lines of a specific log.
* `POST /api/shutdown` - Cleanly stops the local listener loop.

## Switching Servers Safely

Click the server pill in the top-right bar to switch between `oriondev` and `orionprod` (or supply one-off credentials). Overrides live **strictly in RAM** for that session and never modify `config\settings.json`. Switching servers automatically clears the cached CP schema so the new server's CPs load cleanly.