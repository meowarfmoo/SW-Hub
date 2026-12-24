# SW-Hub - Modular SolarWinds Management Console

An upgrade-proof, plugin-based management hub for the **SolarWinds Platform** built on PowerShell, SWQL/SWIS, and a zero-dependency local Web Console styled to match the SolarWinds interface without Orion's wasted whitespace or touching IIS.

---

## Core Design Principles

* **Upgrade-Proof & Self-Contained:** Runs locally from `C:\Dev\SW-Hub` (laptop, jump box, or directly on an Orion server) with zero edits to SolarWinds web/IIS directories.
* **Dry-Run First, Commit Second:** Write-capable modules default to safe preview mode so changes are inspected, filtered, and selectively checked before anything touches Orion.
* **Plugin-Driven Architecture:** Drop any `.ps1` script with `#HUB_META_*` headers into `modules/<Category>/` and both the CLI launcher and Web Console register it automatically.
* **Single Core Engine:** All SWIS connections, DPAPI credential handling, advanced SWQL filter parsing, live Custom Property lookups, and logging flow through `core/SwHub.Core.psm1`.
* **Local & Remote Aware:** Automatically detects whether it is running on an Orion server (`Local` / Trusted) or remotely (`Remote` / DPAPI vault or RAM-only session credentials).

---

## Current Status

| Component | Version / State | Notes |
| :--- | :--- | :--- |
| **Core Engine (`core/SwHub.Core.psm1`)** | **Live** | Shared SWIS auth (`Auto`/`Local`/`Remote`), DPAPI vault, Boolean/range SWQL filter parser (`AND`/`OR`/`NOT`, `^`/`$`, `[0-9]`), Up-only node targeting (`Status = 1`), live Vendor/MachineType lookups, entity-scoped live CP schema/value readers, and daily logging. |
| **CLI Launcher (`Start-SwHub.ps1`)** | **Live** | Dynamic `#HUB_META_*` module scanner for `modules/`. |
| **Up/Up Interface Discovery (`modules/Interfaces/Discover-UpInterfaces.ps1`)** | **v1.2.1 (Live Verified)** | Skips Down/Unmanaged nodes automatically, null-guards empty SNMP responses, filters strictly for unmonitored Up/Up interfaces with real descriptions, and supports selective Web UI commits (`-NodeIds`, `-OnlyKeys`, `-SwisConnection`, `-PassThru`). |
| **Interface & CP Explorer (`modules/Interfaces/Search-Interfaces.ps1`)** | **v1.0.1 (Live Verified)** | Read-only monitored interface search with live `InterfacesCustomProperties` schema discovery, live value autocomplete, stacked CP filter chips, and dynamic CP columns. |
| **Web Console (`web/Start-SwHubWeb.ps1`)** | **Track A - M3A Complete** | Zero-dependency PowerShell HTTP server (`localhost:8085`), SolarWinds UI palette, live SWIS connection bar & KPI pulse, RAM-only server switcher, dynamic module sidebar, interactive Discovery & CP Search stages, and color-coded log viewer. |

---

## Section Documentation (Quick Cheat Sheets)

* **[`/core/README.md`](core/README.md)** - Shared `SwHub.Core.psm1` functions, filter parser, CP readers, and auth order.
* **[`/config/README.md`](config/README.md)** - `settings.json` keys, DPAPI vault details, and per-machine setup.
* **[`/web/README.md`](web/README.md)** - Launching/stopping the Web Console, file map, and active JSON API routes.
* **[`/modules/README.md`](modules/README.md)** - Plugin auto-registration contract (`#HUB_META_*`) and module coding standards.
* **[`/modules/Interfaces/README.md`](modules/Interfaces/README.md)** - Filter syntax, `Discover-UpInterfaces.ps1` rules, and `Search-Interfaces.ps1` usage.

---

## Repository Layout

```text
SW-Hub/
├── config/
│   ├── README.md
│   ├── settings.example.json       # Tracked config template
│   └── settings.json               # Local machine config (git-ignored)
├── core/
│   ├── README.md
│   └── SwHub.Core.psm1             # Shared SWIS, filter parser, CP engine & logging
├── modules/
│   ├── README.md
│   ├── Alerts/
│   ├── Interfaces/
│   │   ├── README.md
│   │   ├── Discover-UpInterfaces.ps1
│   │   └── Search-Interfaces.ps1
│   ├── Nodes/
│   ├── Reports/
│   └── Volumes/
├── web/
│   ├── README.md
│   ├── Start-SwHubWeb.ps1          # Built-in .NET HttpListener web server
│   ├── index.html                  # Hub shell, Overview, Module stages & Log Viewer
│   └── assets/
│       ├── swhub.css               # SolarWinds-themed compact UI
│       └── swhub.js                # API service layer & interactive UI controllers
├── logs/                           # Daily module & web logs (git-ignored)
├── legacy_inbox/                   # Staging area for older scripts (git-ignored)
├── Start-SwHub.ps1                 # CLI module launcher
├── Create-SwHubFolderStructure.ps1 # Initial directory scaffold script
└── README.md                       # You are here
```

---

## Quick Start (Per Machine)

### 1. Prerequisites
* Windows PowerShell 5.1+ or PowerShell 7+
* `SwisPowerShell` module installed (`Install-Module SwisPowerShell`)

### 2. One-Time Local Configuration
`config/settings.json` is intentionally git-ignored so each machine can target its own environment (`oriondev`, `orionprod`, or `Local` on-server) without Git conflicts.

```powershell
Copy-Item .\config\settings.example.json .\config\settings.json
```

Edit `config/settings.json` and set your target `OrionServer`, `ConnectionMode` (`Auto`, `Local`, or `Remote`), and `CredentialPath`.

### 3. Launch the Web Console
```powershell
.\web\Start-SwHubWeb.ps1 -OpenBrowser
```
Opens **`http://localhost:8085`** (pass `-Port <num>` to change ports). Press `Ctrl+C` in the terminal (or click **Stop** in the top-right nav bar) to shut down cleanly.

### 4. Run Modules via CLI (Example)
```powershell
# Safe Dry-Run preview (default - makes zero changes)
.\modules\Interfaces\Discover-UpInterfaces.ps1 -CaptionLike "node-11[0-9]"

# Live Commit (adds matching Up/Up interfaces with default pollers)
.\modules\Interfaces\Discover-UpInterfaces.ps1 -CaptionLike "%my-node%" -Commit
```

---

## Adding New Modules (Plugin Contract)

Any `.ps1` file placed inside `modules/<Category>/` with these metadata headers in the **first 12 lines** auto-registers in both the CLI launcher and Web Console:

```powershell
#HUB_META_NAME: Your Module Display Name
#HUB_META_CATEGORY: Interfaces
#HUB_META_VERSION: 1.0.0
#HUB_META_DESC: Concise summary of what this module does.
```

See [`modules/README.md`](modules/README.md) for the full coding standards (shared `SwHub.Core.psm1`, Dry-Run default, `-SwisConnection`, and `-PassThru`).

---

## Roadmap

### Track A - Web Console & Interactive Workflows
- [x] **M1 - Hub Shell & Theme:** Zero-dependency PowerShell web server, SolarWinds UI palette, live SWIS connection bar/modal, dynamic module scanner, and color-coded log viewer.
- [x] **M2 - Interactive Interface Discovery:** Web filter form, sortable/filterable Dry-Run preview table, full-row click & `Shift+Click` range selection, and selective **Commit Selected**.
- [x] **M3A - Dynamic Custom Properties (Read Layer & Filters):** Entity-scoped live CP schema/value readers, Boolean/range SWQL filter parser (`AND`/`OR`/`NOT`, `^`/`$`, `[0-9]`), live Vendor/MachineType dropdowns, and read-only Interface & CP Explorer (`Search-Interfaces.ps1`).
- [ ] **Discovery QoL & Scale Upgrades:**
  - [ ] Block browser autofill on Vendor/MachineType lookup inputs (plus Vendor -> MachineType cascading).
  - [ ] Pre-scan node count & preview list before launching SNMP discovery.
  - [ ] User-defined batching/chunking for large node groups (process in smaller chunks without losing place).
  - [ ] Live running progress log & progress bar during both Discovery and Commit (with Pause/Stop control).
  - [ ] Alt Run toggle (`-IncludeNoDescription`) to optionally bypass the interface description requirement during Discovery and selective Commit (off by default, virtual sub-layers still excluded).
- [ ] **Multi-Server & Telemetry:**
  - [ ] One-click 2-server toggle (Dev/Prod) in the top nav bar with per-server vaulted/cached credentials (no re-login on swap) and clear Prod visual banner.
  - [ ] Persistent JSONL telemetry ledger in `logs/` (`telemetry_YYYY-MM.jsonl`) for continuity across server restarts.
  - [ ] Hub Overview KPI squares (server start time, live uptime, signed-in user(s), work counts & timings per user/module) + exportable activity report.
- [ ] **Interface Search Graphing (`Search-Interfaces`):**
  - [ ] Inline row-expand graphs (Bandwidth, Utilization %, Errors, Discards, Packets, CRC/Late Collisions) adjusted to each interface's `StatCollection` polling cycle.
  - [ ] Default 3-day window with on-the-fly timeframe switcher (`1h` to `30d` / custom).
  - [ ] Checkbox + `Shift+Click` selection to launch a multi-interface Graph Grid for side-by-side comparison.
- [ ] **Exports & Internal SMTP Delivery:**
  - [ ] One-click CSV/JSON export for module tables and PNG/self-contained HTML export for Interface Search graphs.
  - [ ] Shared `Send-SwHubMail` helper and `settings.json` SMTP relay config (server, port, saved recipient groups) to email tables, graph snapshots, or activity reports directly from the Web Console.
- [ ] **M3B - Custom Properties (Cross-Module Filters, Writes & Auto-Rules):**
  - [ ] Reuse Node/Interface CP filters inside `Discover-UpInterfaces.ps1` (plus explicit "Up Nodes Only" badge) and future modules.
  - [ ] Pre-run defaults, inline/bulk preview editing, post-add CP tagging, and support for adding new CP values.
  - [ ] Regex/nomenclature auto-assignment rules (`config/cp-rules.json`) with "Auto-Matched" preview badges and manual override.
- [ ] **M4 - Generic Module Runner & Polish:** Metadata-driven auto-forms for dropped-in modules, log downloads, and optional dark mode toggle.

### Track B - Core PowerShell Module Expansion
- [ ] **Metric-Driven Interface Cleanup (`modules/Interfaces/Remove-Interfaces.ps1`):** Dry-run preview and selective deletion of monitored interfaces based on status duration, zero-traffic windows, blank descriptions, or Node/Interface CPs, with automatic pre-delete CSV/JSON audit snapshots.
- [ ] Nodes management (add, remove, edit, unmanage/remanage, Node CP filtering/editing).
- [ ] Volumes, Alerts & Reports helpers.

### Track C - Legacy Script Modernization & Hub Unification
- [ ] Audit and convert older scripts dropped into `legacy_inbox/` into standard `#HUB_META_*` modules.
- [ ] Integrate `Orion-Views-Manager` (Export/Import) as a `modules/Views/` plugin.
- [ ] Exportable read-only Orion-native JS widgets (`/Orion/Services/Information.asmx/QueryWithParameters`) for embedding directly inside SolarWinds dashboards.