# modules/Interfaces

> *"I find your lack of interface descriptions disturbing."*

This folder houses the interface management modules for **SW-Hub**. Every script here can be driven either through the local Web Console (`Start-SwHubWeb.ps1`) or directly from PowerShell CLI.

---

## Modules in This Folder

| Script | Version | Status | Purpose |
|---|---|---|---|
| `Discover-UpInterfaces.ps1` | `v1.2.1` | **Active** | Dry-Run SNMP discovery for Up/Up unmonitored interfaces with descriptions, plus selective commit with default pollers. |
| `Search-Interfaces.ps1` | `v1.2.0` | **Active** | **Interface Explorer & Graphs:** Live Rx/Tx telemetry, Quick Status pills, Saved Presets, collapsible Interface CP filters, polling-aware SVG graphing (with PNG download), Export CSV, Hide Idle/Flatlined toggles, clickable row selection, and one-click **Send to Discovery** handoff. |
| `Remove-Interfaces.ps1` | `v0.1.0-preview` | **Preview** | Planned metric-driven interface cleanup (Down duration, zero-traffic windows, blank descriptions, CPs) with pre-delete audit snapshots. |

---

## Visual Walkthrough

<details open>
  <summary><strong>1. Interface Explorer, Live Telemetry &amp; Polling-Aware Graphs</strong></summary>
  <br />
  <p>Inspect monitored interfaces with live Rx/Tx/Util/Error columns, Quick Status pills, Saved Presets (<code>localStorage</code> + JSON export/import), collapsible Interface Custom Property filters, clickable row selection, CSV export, and cross-module <strong>Send to Discovery</strong> node handoff.</p>
  <img src="../../docs/images/interface-explorer-cp.png" alt="Interface Explorer with Live Telemetry and Custom Properties" width="100%" />
  <br /><br />
  <p>Expand inline charts per row or select multiple interfaces for a side-by-side Graph Grid + Combined Total bandwidth rollup, automatically normalized to each interface's <code>StatCollection</code> polling interval (with one-click <strong>PNG</strong> download per chart).</p>
  <img src="../../docs/images/interface-graphs.png" alt="Polling-Aware Interface Bandwidth Graphs" width="100%" />
</details>

<details>
  <summary><strong>2. Up/Up Interface Discovery (Dry-Run Preview)</strong></summary>
  <br />
  <p>Filters target Up SNMP nodes using Boolean logic (<code>AND</code>/<code>OR</code>/<code>NOT</code>), wildcards (<code>%</code>), and ranges (<code>node-11[0-9]</code>) before listing unmonitored Up/Up interfaces.</p>
  <img src="../../docs/images/interface-discovery-dryrun.png" alt="Interface Discovery Dry-Run Preview" width="100%" />
</details>

<details>
  <summary><strong>3. Selective Commit (Add Selected Interfaces)</strong></summary>
  <br />
  <p>Select individual rows or use <code>Shift+Click</code> ranges to commit only the interfaces you want added to Orion.</p>
  <img src="../../docs/images/interface-discovery-dryrun-add.png" alt="Interface Discovery Selective Commit" width="100%" />
</details>

---

## Quick CLI Examples

```powershell
# Dry-Run discovery on matching Cisco nodes (no changes made to Orion)
.\modules\Interfaces\Discover-UpInterfaces.ps1 -CaptionLike "node-11[0-9]" -Vendor "Cisco"

# Query monitored interfaces with live telemetry and skip idle ports (< 1 Kbps)
.\modules\Interfaces\Search-Interfaces.ps1 -NodeCaptionLike "%core%" -MinLiveBps 1000 -MaxRows 100
```