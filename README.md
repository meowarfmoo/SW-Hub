# SW-Hub — Modular SolarWinds Management Console

An upgrade-proof, plugin-based management hub for the **SolarWinds Platform** built on PowerShell, SWQL/SWIS, and a zero-dependency local Web Console styled to match the SolarWinds interface—without Orion's wasted whitespace or touching IIS.

---

## Core Design Principles

* **Upgrade-Proof & Self-Contained:** Runs locally from `C:\Dev\SW-Hub` (laptop, jump box, or directly on an Orion server) with zero edits to SolarWinds web/IIS directories.
* **Dry-Run First, Commit Second:** Write-capable modules default to safe preview mode so changes are inspected, filtered, and selectively checked before anything touches Orion.
* **Plugin-Driven Architecture:** Drop any `.ps1` script with `#HUB_META_*` headers into `modules/<Category>/` and both the CLI launcher and Web Console register it automatically.
* **Single Core Engine:** All SWIS connections, DPAPI credential handling, node targeting, and logging flow through `core/SwHub.Core.psm1`.
* **Local & Remote Aware:** Automatically detects whether it is running on an Orion server (`Local` / Trusted) or remotely (`Remote` / DPAPI vault or RAM-only session credentials).

---

## Current Status

| Component | Version / State | Notes |
| :--- | :--- | :--- |
| **Core Engine (`core/SwHub.Core.psm1`)** | **Live** | Shared SWIS connection manager (`Auto`/`Local`/`Remote`), DPAPI credential vault, parameterized SWQL node targeting, and structured daily logging. |
| **CLI Launcher (`Start-SwHub.ps1`)** | **Live** | Dynamic `#HUB_META_*` module scanner for `modules/`. |
| **Up/Up Interface Discovery (`modules/Interfaces/Discover-UpInterfaces.ps1`)** | **v1.2.0 (Live Verified)** | Dry-run & selective live `-Commit` verified on `oriondev` via both CLI and Web UI. Filters strictly for unmonitored Up/Up interfaces with real descriptions (excludes virtual Cisco/MPLS layers and bare port abbreviations). Supports `-NodeIds`, `-OnlyKeys`, `-SwisConnection`, `-AsJson`, and `-PassThru`. |
| **Web Console (`web/Start-SwHubWeb.ps1`)** | **Track A — M2 Complete** | Zero-dependency PowerShell HTTP server (`localhost:8085`), SolarWinds UI color theme, live SWIS connection bar & KPI pulse, RAM-only server switcher, dynamic module sidebar, interactive Interface Discovery table (sort, filter, `Shift+Click`, selective **Commit**), and color-coded log viewer. |

---

## Section Documentation (Quick Cheat Sheets)

Each major directory includes its own focused `README.md` covering parameters, rules, and usage:

* **[`/core/README.md`](core/README.md)** — Shared `SwHub.Core.psm1` functions and `Auto` / `Local` / `Remote` auth order.
* **[`/config/README.md`](config/README.md)** — `settings.json` keys, DPAPI vault details, and per-machine setup.
* **[`/web/README.md`](web/README.md)** — Launching/stopping the Web Console, file map, and active JSON API routes.
* **[`/modules/README.md`](modules/README.md)** — Plugin auto-registration contract (`#HUB_META_*`) and module coding standards.
* **[`/modules/Interfaces/README.md`](modules/Interfaces/README.md)** — `Discover-UpInterfaces.ps1` filtering rules, Web UI workflow, and CLI examples.

---

## Repository Layout

```text
SW-Hub/
├── config/
│   ├── README.md                   # Config keys & new-machine setup guide
│   ├── settings.example.json       # Tracked config template (copy to settings.json per machine)
│   └── settings.json               # Local machine config (git-ignored)
├── core/
│   ├── README.md                   # Shared engine reference
│   └── SwHub.Core.psm1             # Shared SWIS, auth, targeting & logging engine
├── modules/
│   ├── README.md                   # Plugin contract & authoring standards
│   ├── Alerts/
│   ├── Interfaces/
│   │   ├── README.md               # Interface discovery rules & usage
│   │   └── Discover-UpInterfaces.ps1
│   ├── Nodes/
│   ├── Reports/
│   └── Volumes/
├── web/
│   ├── README.md                   # Web Console launch & API reference
│   ├── Start-SwHubWeb.ps1          # Built-in .NET HttpListener web server
│   ├── index.html                  # Hub shell, Overview, Module stages & Log Viewer
│   └── assets/
│       ├── swhub.css               # SolarWinds-themed compact UI
│       └── swhub.js                # API service layer & interactive UI controllers
├── logs/                           # Daily module & web logs (git-ignored)
├── legacy_inbox/                   # Staging area for older scripts awaiting conversion (git-ignored)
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
Opens **`http://localhost:8085`** (pass `-Port <num>` to change ports). Press `Ctrl+C` in the terminal—or click **Stop** in the top-right nav bar—to shut down cleanly.

### 4. Run Modules via CLI (Example)
```powershell
# Safe Dry-Run preview on a single node (default — zero changes)
.\modules\Interfaces\Discover-UpInterfaces.ps1 -CaptionLike "%my-node%"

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

### Track A — Web Console & Interactive Workflows
- [x] **M1 — Hub Shell & Theme:** Zero-dependency PowerShell web server, SolarWinds UI palette, live SWIS connection bar/modal, dynamic module scanner, and color-coded log viewer.
- [x] **M2 — Interactive Interface Discovery:** Web filter form, sortable/filterable Dry-Run preview table, full-row click & `Shift+Click` range selection, and selective **Commit Selected**.
- [ ] **M3 — Custom Properties (CP) Engine:**
  - [ ] Pre-run default Node/Interface CP assignment.
  - [ ] Inline & bulk on-the-fly CP editing directly in the Dry-Run preview table.
  - [ ] Post-add CP tagging for newly added or existing entities.
  - [ ] Regex/nomenclature auto-assignment rules (`config/cp-rules.json`) with *"Auto-Matched"* preview badges and manual override.
- [ ] **M4 — Generic Module Runner & Polish:** Metadata-driven auto-forms for any dropped-in module, log downloads, and optional dark mode toggle.

### Track B — Core PowerShell Module Expansion
- [ ] Nodes management (add, remove, edit, unmanage/remanage, bulk CP updates).
- [ ] Interfaces & Volumes management.
- [ ] Alerts & Reports helpers.

### Track C — Legacy Script Modernization & Hub Unification
- [ ] Audit and convert older scripts dropped into `legacy_inbox/` into standard `#HUB_META_*` modules.
- [ ] Integrate `Orion-Views-Manager` (Export/Import) as a `modules/Views/` plugin.
- [ ] Exportable read-only Orion-native JS widgets (`/Orion/Services/Information.asmx/QueryWithParameters`) for embedding directly inside SolarWinds dashboards.