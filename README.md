# SW-Hub: Standalone PowerShell Web Console for SolarWinds

> *"Maximum effort, minimum IIS trauma."* - Probably Deadpool, if he had to run a SolarWinds Configuration Wizard at 2:00 AM.

**SW-Hub** is a modular, zero-IIS-modification, standalone web console for SolarWinds Platform management powered by PowerShell (`HttpListener`), `SwisPowerShell`, and vanilla HTML/CSS/JS.

Built from the pre-MVP side of a "Breaker of Things" brain, SW-Hub bridges the gap between clicking through 40 GUI screens and living full-time in the Orion SDK. Drop it on your SolarWinds server for local `Trusted` auth, or fire it up on your laptop and connect remotely just like SWQL Studio.

---

## Screenshots

### Hub Overview & Live Connection Status
<img src="docs/images/overview-hub.png" alt="SW-Hub Overview Dashboard" width="100%" />

<details open>
  <summary><strong>Click to expand: Interface Explorer, Live Telemetry &amp; Polling-Aware Graphs</strong></summary>
  <br />
  <p><strong>Interface Explorer:</strong> Live Rx/Tx telemetry, Quick Status pills, Saved Presets, collapsible Interface Custom Property filters, full Select All/Deselect All, CSV export, inline/bulk Dry-Run <code>StatCollection</code> tuning, Hide Idle toggle, and one-click <strong>Send to Discovery</strong> node handoff.</p>
  <img src="docs/images/interface-explorer-cp.png" alt="Interface Explorer with Live Telemetry and Custom Properties" width="100%" />
  <br /><br />
  <p><strong>Polling-Aware Graphs:</strong> Zero-dependency SVG charts aligned to each interface's live <code>StatCollection</code> cadence (featuring <strong>In Max / Out Max</strong> primary peaks, synchronized click-and-drag timeframe zoom, Combined Total bandwidth rollup, and single or stitched Grid PNG export).</p>
  <img src="docs/images/interface-graphs.png" alt="Polling-Aware Interface Bandwidth Graphs and Combined Total" width="100%" />
</details>

<details open>
  <summary><strong>Click to expand: Volume Explorer &amp; Audit (Capacity Bars, Audit Presets &amp; Dry-Run Cleanup)</strong></summary>
  <br />
  <p><strong>Volume Explorer &amp; Audit:</strong> Fills the classic Orion Manage Nodes blind spot for <code>Orion.Volumes</code> with inline capacity bars, stale/orphaned mount audit pills, Volume Custom Property filters, Saved Presets, synced-zoom <code>Orion.VolumeUsageHistory</code> charts, CSV/Grid PNG exports, and Dry-Run removal previews.</p>
  <img src="docs/images/volume-explorer.png" alt="Volume Explorer and Audit Dashboard" width="100%" />
</details>

<details>
  <summary><strong>Click to expand: Orion Views Import / Export &amp; Wireframe Blueprint Previews</strong></summary>
  <br />
  <p><strong>Live Views &amp; Wireframe Preview:</strong> Browse classic Orion views, inspect an estimated proportional column/widget layout before exporting, and package selected or all views into a single <code>.zip</code> archive.</p>
  <img src="docs/images/views-export-preview.png" alt="Orion Views Browser with Wireframe Layout Preview" width="100%" />
  <br /><br />
  <p><strong>Dry-Run Archive Import:</strong> Upload or pick a local <code>.zip</code> backup, compare against live Orion (<code>NEW</code> vs. <code>EXISTS</code>), preview backed-up layouts offline, and selectively restore with conflict policies.</p>
  <img src="docs/images/views-import-dryrun.png" alt="Orion Views Dry-Run Archive Import Preview" width="100%" />
</details>

<details>
  <summary><strong>Click to expand: Interface Discovery (Dry-Run &amp; Selective Commit)</strong></summary>
  <br />
  <p><strong>Dry-Run Preview:</strong> Safely scans Up SNMP nodes for unmonitored Up/Up interfaces with descriptions before anything touches Orion.</p>
  <img src="docs/images/interface-discovery-dryrun.png" alt="Interface Discovery Dry-Run Preview" width="100%" />
  <br /><br />
  <p><strong>Selective Commit:</strong> Use checkboxes and <code>Shift+Click</code> ranges to add only the interfaces you actually want.</p>
  <img src="docs/images/interface-discovery-dryrun-add.png" alt="Interface Discovery Selective Commit" width="100%" />
</details>

<details>
  <summary><strong>Click to expand: Roadmap Preview / Plugin Drop-In Stage</strong></summary>
  <br />
  <p>Placeholder modules auto-register via <code>#HUB_META_*</code> headers so you can see what is coming next (or drop in your own scripts).</p>
  <img src="docs/images/roadmap-placeholder.png" alt="SW-Hub Roadmap Placeholder Stage" width="100%" />
</details>

---

## Core Design Principles

* **Zero IIS Modifications:** Runs entirely out of PowerShell's built-in `.NET HttpListener`. Your next SolarWinds upgrade will not wipe it out like Alderaan.
* **Dry-Run First:** Any module that writes back to Orion defaults to a safe preview mode first. Inspect, filter, and check the boxes before committing.
* **Plug-and-Play Modularity & Attribution:** Drop any `.ps1` script into `modules/<Category>/` with `#HUB_META_*` headers (including optional permissions, author, THWACK, GitHub, and credits tags) and SW-Hub automatically registers it in the sidebar, Overview grid, and **Info / Credits** modal.
* **Stage-Safe Cloak / Demo Mode (`Alt+Shift+C`):** One-click sanitization masks server names, accounts/AD groups, node captions, IPv4 addresses (RFC 5737), interface descriptions, volume captions/paths, view titles, Custom Properties, CSV/PNG exports, and console/log output without re-querying Orion, while locking live write actions for stress-free screenshots and demos.
* **Zero External Dependencies:** Vanilla HTML/CSS/JS and native SVG graphing. Runs cleanly in locked-down or air-gapped NOC networks with no external CDNs.
* **Multi-Server & Multi-Auth:** Supports per-server DPAPI-encrypted credential vaults (`C:\ProgramData\SwHub\`), SWIS Client Certificate auth (`-Certificate`), Windows `Trusted` auth, or isolated per-server RAM credentials from the Web UI.

---

## Section Documentation (Quick Cheat Sheets)

* **[`core/README.md`](core/README.md)** - Shared `SwHub.Core.psm1` engine, per-server DPAPI/Certificate/Trusted auth, SWQL Boolean/range filter parser, and live CP readers.
* **[`config/README.md`](config/README.md)** - `settings.json` keys (`SavedServers`, `ConnectionMode`, etc.), DPAPI vault details, and per-machine setup.
* **[`web/README.md`](web/README.md)** - Launching/stopping the Web Console, 3-zone top bar, Permissions modal, Cloak Mode, Explorer QoL, modular file map, and active JSON API routes.
* **[`modules/README.md`](modules/README.md)** - Plugin auto-registration contract (`#HUB_META_*` + attribution) and coding standards.
* **[`modules/Interfaces/README.md`](modules/Interfaces/README.md)** - Interface Discovery and Interface Explorer, `StatCollection` tuning & Synced Graphs reference.
* **[`modules/Volumes/README.md`](modules/Volumes/README.md)** - Volume Explorer & Audit, stale/orphaned mount presets, capacity telemetry, and Dry-Run cleanup reference.
* **[`modules/Views/README.md`](modules/Views/README.md)** - Orion Classic Views Import/Export Manager and Wireframe Layout Blueprint reference.

---

## Quick Start (Zero to Running in 60 Seconds)

### Prerequisites
* Windows PowerShell 5.1+ (or PowerShell 7+)
* `SwisPowerShell` module (`Install-Module -Name SwisPowerShell -Scope CurrentUser -Force`)

### Launch
```powershell
cd C:\Dev\SW-Hub

# 1. Create your local config (settings.json is git-ignored)
Copy-Item .\config\settings.example.json .\config\settings.json
notepad .\config\settings.json

# 2. (Optional) Save one-time DPAPI credentials for this machine/user
New-Item -ItemType Directory -Path "C:\ProgramData\SwHub" -Force | Out-Null
Import-Module .\core\SwHub.Core.psm1 -Force
Connect-SwHub

# 3. Fire up the local Web Console (opens http://localhost:8085)
.\web\Start-SwHubWeb.ps1 -OpenBrowser
```

---

## Folder Structure

```text
C:\Dev\SW-Hub\
|-- config\                  # settings.example.json + local settings.json (git-ignored)
|-- core\
|   `-- SwHub.Core.psm1      # Shared SWIS auth, per-server DPAPI vault, SWQL parser, live CP discovery, logging
|-- docs\
|   `-- images\              # Screenshots for README documentation
|-- exports\                 # Local ZIP view backups & report exports (git-ignored)
|-- logs\                    # Persistent daily activity & module logs (git-ignored)
|-- modules\
|   |-- Alerts\              # Manage-Alerts.ps1 (v0.1.0-preview)
|   |-- Interfaces\          # Discover-UpInterfaces.ps1, Search-Interfaces.ps1, Remove-Interfaces.ps1 (preview)
|   |-- Nodes\               # Manage-Nodes.ps1 (v0.1.0-preview)
|   |-- Reports\             # Export-HubReports.ps1 (v0.1.0-preview)
|   |-- Views\               # Manage-OrionViews.ps1 (v1.1.0 - Export, Dry-Run Import & Wireframe Preview)
|   `-- Volumes\             # Search-Volumes.ps1 (v1.0.0 - Volume Explorer & Audit)
`-- web\
    |-- Start-SwHubWeb.ps1   # Local HttpListener server & REST API
    |-- index.html           # SolarWinds-styled SPA console
    `-- assets\              # swhub.css, swhub-charts.js & modular swhub-*.js domain controllers
```

---

## What Works Today vs. The Roadmap

### Completed (M1 - v0.6.2)
* [x] **Core Hub, 3-Zone Top Bar, Plugin Scanner & Attribution:** Auto-discovers modules via `#HUB_META_*` headers (with built-in **Info / Credits** modal), centered server/permissions pills + `SavedServers` quick-switch dropdown, live SWIS health checks, and color-coded log viewer.
* [x] **Per-Server Credentials & Certificate Auth:** Isolated per-server RAM session credentials, per-server DPAPI vaults (`C:\ProgramData\SwHub\cred_<host>.xml`), non-secret `server_auth.json` persistence, and `Credential` / `Certificate` / `Trusted` auth selection in the Connection modal.
* [x] **Orion User Permissions Indicators & Clean Sidebar:** Reads active rights from `Orion.Accounts` (including Windows AD group inheritance), displays top-bar role & per-module access badges, pins core entity groups (`Nodes` / `Interfaces` / `Volumes`), and tucks `v0.1.0-preview` placeholders into a collapsed **Coming Soon** drawer.
* [x] **Cloak / Demo Mode (`Alt+Shift+C`):** Instant deterministic sanitization across KPIs, multi-server lists, accounts, tables, graphs, view wireframes, CSV/PNG exports, console drawer, and logs, with live write-action locking.
* [x] **Modular Frontend JS Architecture:** Focused domain controllers (`swhub-core.js`, `swhub-discover.js`, `swhub-interfaces.js`, `swhub-volumes.js`, `swhub-views.js`, and `swhub-charts.js`).
* [x] **Up/Up Interface Discovery (`Discover-UpInterfaces.ps1` v1.2.1):** Dry-Run SNMP discovery for Up nodes, filters out virtual noise and blank descriptions, `Shift+Click` selective commit.
* [x] **Interface Explorer & Graphs (`Search-Interfaces.ps1` v1.3.0):** Live Rx/Tx/Util/Error/Discard telemetry columns, Quick Status pills, Saved Presets, collapsible live Interface CP filters, polling-cycle-aware (`StatCollection`) SVG graphing (with **In Max / Out Max** primary peaks, synchronized click-and-drag zoom, single + stitched Grid PNG export, and Combined Total), Hide Idle / Flatlined toggles, CSV export, full Select All/Deselect All, inline/bulk Dry-Run `StatCollection` tuning, and **Send to Discovery** handoff.
* [x] **Volume Explorer & Audit (`Search-Volumes.ps1` v1.0.0):** Live capacity bars, stale/orphaned mount audit presets, Saved Presets, collapsible Volume CP filters, synced-zoom `Orion.VolumeUsageHistory` SVG charts (with single + stitched Grid PNG export), CSV export, clickable row selection, and Dry-Run-first volume cleanup.
* [x] **Orion Views Import / Export (`Manage-OrionViews.ps1` v1.1.0):** Port of Marc Netterfield's (`mesverrum`) ViewExporter/ViewImporter with live browsing, bulk `.zip` export, ZIP upload/download, Dry-Run archive comparison, conflict policies, and interactive **View Wireframe Blueprint** previews (live & offline).
* [x] **Roadmap Preview Modules:** 4 `v0.1.0-preview` placeholders tucked cleanly inside the collapsed **Coming Soon** drawer.

### Queued Next (Priority Order)
* [ ] **Shared Inline & Bulk Custom Property Editing (Volumes + Interfaces):** Add a shared CP Write Layer (`Set-SwHubCustomProperties` in `core\SwHub.Core.psm1`) with staged inline cell + bulk edits, Dry-Run `Before -> After` diff previews, and Cloak Mode write locks.
* [ ] **Saved Presets Polish (`Save` Overwrite / `Save As`):** One-click overwrite on the currently selected preset alongside `Save As` for creating new presets without re-typing names.
* [ ] **Discovery Scale, Node Explorer & Cleanup:** Vendor -> MachineType cascading, pre-scan node count preview, user-defined batching, live progress log, `-IncludeNoDescription` Alt Run toggle, Node Explorer & bulk operations, regex CP auto-assignment (`config/cp-rules.json`), metric-driven interface cleanup (`Remove-Interfaces.ps1`), JSONL telemetry KPIs, and SMTP exports.

---

*Conceived by a SolarWinds MVP who tried to give up tinkering and failed spectacularly, and co-piloted into existence with **G3-M1N1** (an over-caffeinated AI astromech droid who handled the heavy typing while the human supplied the ideas, legacy scripts, and chaos). Special thanks to **Marc Netterfield (`mesverrum`)** for letting us bring his classic View Exporter/Importer into the hub.*