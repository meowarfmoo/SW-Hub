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
  <p><strong>Interface Explorer:</strong> Live Rx/Tx telemetry, collapsible Interface Custom Property filters, Hide Idle toggle, and one-click <strong>Send to Discovery</strong> node handoff.</p>
  <img src="docs/images/interface-explorer-cp.png" alt="Interface Explorer with Live Telemetry and Custom Properties" width="100%" />
  <br /><br />
  <p><strong>Polling-Aware Graphs:</strong> Zero-dependency SVG charts aligned to each interface's live <code>StatCollection</code> cadence, with inline row expand, Combined Total bandwidth rollup, and multi-interface Graph Grid.</p>
  <img src="docs/images/interface-graphs.png" alt="Polling-Aware Interface Bandwidth Graphs and Combined Total" width="100%" />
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
* **Plug-and-Play Modularity & Attribution:** Drop any `.ps1` script into `modules/<Category>/` with `#HUB_META_*` headers (including optional author, THWACK, GitHub, and credits tags) and SW-Hub automatically registers it in the sidebar, Overview grid, and **Info / Credits** modal.
* **Zero External Dependencies:** Vanilla HTML/CSS/JS and native SVG graphing—runs cleanly in locked-down or air-gapped NOC networks with no external CDNs.
* **Local or Remote:** Supports Windows `Trusted` auth on the Orion server, DPAPI-encrypted local credential vaults (`C:\ProgramData\SwHub\`), or RAM-only session credentials from the Web UI.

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
|   `-- SwHub.Core.psm1      # Shared SWIS auth, Boolean/range SWQL parser, live CP discovery, logging
|-- docs\
|   `-- images\              # Screenshots for README documentation
|-- logs\                    # Persistent daily activity & module logs
|-- modules\
|   |-- Alerts\              # Manage-Alerts.ps1 (v0.1.0-preview)
|   |-- Interfaces\          # Discover-UpInterfaces.ps1, Search-Interfaces.ps1, Remove-Interfaces.ps1 (preview)
|   |-- Nodes\               # Manage-Nodes.ps1 (v0.1.0-preview)
|   |-- Reports\             # Export-HubReports.ps1 (v0.1.0-preview)
|   `-- Volumes\             # Audit-Volumes.ps1 (v0.1.0-preview)
`-- web\
    |-- Start-SwHubWeb.ps1   # Local HttpListener server & REST API
    |-- index.html           # SolarWinds-styled SPA console
    `-- assets\              # swhub.css, swhub.js & swhub-charts.js (zero external dependencies)
```

---

## What Works Today vs. The Roadmap

### Completed (M1 - M3A+)
* [x] **Core Hub, Plugin Scanner & Attribution:** Auto-discovers modules via `#HUB_META_*` headers (with optional author/THWACK/GitHub/credits fields rendered in an **Info / Credits** modal), live SWIS health checks, and built-in log viewer.
* [x] **Up/Up Interface Discovery (`Discover-UpInterfaces.ps1` v1.2.1):** Dry-Run SNMP discovery for Up nodes, filters out virtual noise (MPLS/802.1Q/unrouted VLANs) and blank descriptions, `Shift+Click` selective commit.
* [x] **Interface Explorer & Graphs (`Search-Interfaces.ps1` v1.2.0):**
  * Live Rx/Tx telemetry, Util %, Errors, Discards, Speed, and Polling Interval columns with toggleable pickers.
  * Collapsible live Interface Custom Property filter builder + Boolean/range SWQL filters (`AND`/`OR`/`NOT`, `[0-9]` ranges, `^`/`$` anchors).
  * Polling-cycle-aware (`StatCollection`) zero-dependency SVG graphing (Bandwidth, Utilization %, Errors, Discards, Packets) with inline row expand, multi-interface Graph Grid, Combined Total bandwidth rollup, and Hide Idle / Hide Flatlined toggles.
  * Cross-module **Send to Discovery** handoff to jump straight from selected interfaces to Interface Discovery with unique nodes pre-populated.
* [x] **Roadmap Preview Modules:** 5 `v0.1.0-preview` placeholders wired into the sidebar with a clean "Coming Soon" stage.
* [x] **Cloak / Demo Mode (`Alt+Shift+C`):** One-click top-bar sanitization that deterministically masks server names, node captions, IPv4 addresses (RFC 5737), interface descriptions, Custom Properties, and console/log output for clean screenshots and live demos while locking live Commits.

### Queued Next
* [ ] **Explorer QoL (Phase 2):** Saved search presets (localStorage + JSON export/import), quick-click pill filtering, client-side CSV / single PNG / stitched Grid PNG exports, and optional row-click selection.
* [ ] **Sidebar & Workflow Polish:** Pinned **Nodes → Interfaces → Volumes** ordering, collapsible Roadmap drawer, favorites/grouping controls, and `#HUB_META_HANDOFFS` workflow indicators.
* [ ] **Discovery QoL & Scale Upgrades:** Autofill fix + Vendor → MachineType cascading, pre-scan node count preview, user-defined batching, live progress log, and `-IncludeNoDescription` Alt Run toggle.
* [ ] **Multi-Server & Telemetry:** One-click 2-server toggle (Dev/Prod) in the top nav bar + persistent JSONL telemetry KPIs.
* [ ] **M3B & Track B:** Unified Node Explorer & Volume Explorer, Node CP targeting/editing, regex auto-assignment (`config/cp-rules.json`), metric-driven interface cleanup (`Remove-Interfaces.ps1`), Views Import/Export module, and SMTP report delivery.

---

*Conceived by a SolarWinds MVP who tried to give up tinkering and failed spectacularly, and co-piloted into existence with **G3-M1N1** (an over-caffeinated AI astromech droid who handled the heavy typing while the human supplied the ideas, legacy scripts, and chaos).*