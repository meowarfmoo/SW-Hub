# SW-Hub: Standalone PowerShell Web Console for SolarWinds

> *"Maximum effort, minimum IIS trauma."* - Probably Deadpool, if he had to run a SolarWinds Configuration Wizard at 2:00 AM.

**SW-Hub** is a modular, zero-IIS-modification, standalone web console for SolarWinds Platform management powered by PowerShell (`HttpListener`), `SwisPowerShell`, and vanilla HTML/CSS/JS.

Built from the pre-MVP side of a "Breaker of Things" brain, SW-Hub bridges the gap between clicking through 40 GUI screens and living full-time in the Orion SDK. Drop it on your SolarWinds server for local `Trusted` auth, or fire it up on your laptop and connect remotely just like SWQL Studio.

---

## Screenshots

### Hub Overview & Live Connection Status
<img src="docs/images/overview-hub.png" alt="SW-Hub Overview Dashboard" width="100%" />

<details>
  <summary><strong>Click to expand: Interface Discovery (Dry-Run & Selective Commit)</strong></summary>
  <br />
  <p><strong>Dry-Run Preview:</strong> Safely scans Up SNMP nodes for unmonitored Up/Up interfaces with descriptions before anything touches Orion.</p>
  <img src="docs/images/interface-discovery-dryrun.png" alt="Interface Discovery Dry-Run Preview" width="100%" />
  <br /><br />
  <p><strong>Selective Commit:</strong> Use checkboxes and <code>Shift+Click</code> ranges to add only the interfaces you actually want.</p>
  <img src="docs/images/interface-discovery-dryrun-add.png" alt="Interface Discovery Selective Commit" width="100%" />
</details>

<details>
  <summary><strong>Click to expand: Interface & Custom Property Explorer</strong></summary>
  <br />
  <p>Auto-discovers live Interface Custom Properties directly from Orion with stacked CP filters and instant table search.</p>
  <img src="docs/images/interface-explorer-cp.png" alt="Interface and Custom Property Explorer" width="100%" />
</details>

<details>
  <summary><strong>Click to expand: Roadmap Preview / Plugin Drop-In Stage</strong></summary>
  <br />
  <p>Placeholder modules auto-register via <code>#HUB_META_*</code> headers so you can see what is coming next (or drop in your own scripts).</p>
  <img src="docs/images/roadmap-placeholder.png" alt="SW-Hub Roadmap Placeholder Stage" width="100%" />
</details>

<!-- FUTURE SCREENSHOT SLOT (Uncomment when ready to add more)
<details>
  <summary><strong>Click to expand: Interface Bandwidth Graphs</strong></summary>
  <br />
  <img src="docs/images/interface-graphs.png" alt="Interface Bandwidth Graphs" width="100%" />
</details>
-->

---

## Core Design Principles

* **Zero IIS Modifications:** Runs entirely out of PowerShell's built-in `.NET HttpListener`. Your next SolarWinds upgrade will not wipe it out like Alderaan.
* **Dry-Run First:** Any module that writes back to Orion defaults to a safe preview mode first. Inspect, filter, and check the boxes before committing.
* **Plug-and-Play Modularity:** Drop any `.ps1` script into `modules/<Category>/` with `#HUB_META_*` headers at the top and SW-Hub automatically registers it in the sidebar and Overview grid.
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
    `-- assets\              # swhub.css & swhub.js (zero external dependencies)
```

---

## What Works Today vs. The Roadmap

### Completed (M1 - M3A)
* [x] **Core Hub & Plugin Scanner:** Auto-discovers modules via `#HUB_META_*` headers, live SWIS health checks, and built-in log viewer.
* [x] **Up/Up Interface Discovery (`Discover-UpInterfaces.ps1`):** Dry-Run SNMP discovery for Up nodes, filters out virtual noise (MPLS/802.1Q/unrouted VLANs) and blank descriptions, `Shift+Click` selective commit.
* [x] **Interface & Custom Property Explorer (`Search-Interfaces.ps1`):** Live Orion Interface CP schema/value discovery, stacked CP filters, Boolean/range SWQL filter parser (`AND`/`OR`, `[0-9]` ranges, `^`/`$` anchors), and live Node lookups (`Vendor` / `MachineType`).
* [x] **Roadmap Preview Modules:** 5 `v0.1.0-preview` placeholders wired into the sidebar with a clean "Coming Soon" stage.

### Queued Next
* [ ] **Interface Search Graphing (`Search-Interfaces`):** Polling-cycle-aware (`StatCollection`) Bandwidth, Utilization %, Errors, Discards, and Packets graphs (inline row expand + multi-interface Graph Grid, 3-day default with on-the-fly timeframe switcher).
* [ ] **Discovery QoL & Scale Upgrades:**
  * [ ] Block browser autofill on `Vendor` / `MachineType` lookup inputs (plus Vendor -> MachineType cascading).
  * [ ] Pre-scan node count & preview list before launching SNMP discovery.
  * [ ] User-defined batching/chunking for large node groups.
  * [ ] Live running progress log & progress bar during both Discovery and Commit.
  * [ ] Alt Run toggle (`-IncludeNoDescription`) to optionally bypass the description requirement.
* [ ] **Multi-Server & Telemetry:**
  * [ ] One-click 2-server toggle (Dev/Prod) in the top nav bar with per-server vaulted/cached credentials.
  * [ ] Persistent JSONL telemetry ledger in `logs/` + Hub Overview KPI squares (uptime, active user, work counts & timings).
* [ ] **M3B & Track B:** Node CP targeting/editing, regex auto-assignment (`config/cp-rules.json`), metric-driven interface cleanup (`Remove-Interfaces.ps1`), and one-click CSV/PNG/HTML exports with internal SMTP delivery.

---

*Conceived by a SolarWinds MVP who tried to give up tinkering and failed spectacularly, and co-piloted into existence with **G3-M1N1** (an over-caffeinated AI astromech droid who handled the heavy typing while the human supplied the ideas, legacy scripts, and chaos).*