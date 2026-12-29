# modules/Interfaces

> *"I find your lack of interface descriptions disturbing."*

This folder houses the interface management modules for **SW-Hub**. Every script here can be driven either through the local Web Console (`Start-SwHubWeb.ps1`) or directly from PowerShell CLI.

---

## Modules in This Folder

| Script | Version | Status | Purpose |
|---|---|---|---|
| `Discover-UpInterfaces.ps1` | `v1.2.1` | **Active** | Dry-Run SNMP discovery for Up/Up unmonitored interfaces with descriptions, plus selective commit with default pollers. |
| `Search-Interfaces.ps1` | `v1.3.0` | **Active** | **Interface Explorer & Graphs:** Live Rx/Tx telemetry, Quick Status pills, Saved Presets, collapsible Interface CP filters, Max-primary polling-aware SVG graphing with synchronized drag-to-zoom and single/stitched Grid PNG export, Export CSV, inline/bulk Dry-Run `StatCollection` tuning, and one-click **Send to Discovery** handoff. |
| `Remove-Interfaces.ps1` | `v0.1.0-preview` | **Preview** | Planned metric-driven interface cleanup (Down duration, zero-traffic windows, blank descriptions, CPs) with pre-delete audit snapshots. |

---

## Visual Walkthrough

<details open>
  <summary><strong>1. Interface Explorer, Live Telemetry, StatCollection Tuning &amp; Synced Graphs</strong></summary>
  <br />
  <p>Inspect monitored interfaces with live Rx/Tx/Util/Error columns, Quick Status pills, Saved Presets (<code>localStorage</code> + JSON export/import), collapsible Interface Custom Property filters, full select/deselect-all support, CSV export, inline or bulk <code>StatCollection</code> polling interval tuning (Dry-Run first), and cross-module <strong>Send to Discovery</strong> node handoff.</p>
  <img src="../../docs/images/interface-explorer-cp.png" alt="Interface Explorer with Live Telemetry and Custom Properties" width="100%" />
  <br /><br />
  <p>Expand inline charts per row or select up to 25 interfaces for a side-by-side Graph Grid + Combined Total bandwidth rollup (highlighting <strong>In Max / Out Max</strong> peaks with <strong>In Avg / Out Avg</strong> reference lines), normalized to each interface's <code>StatCollection</code> polling interval. Click-and-drag any chart to zoom all open graphs simultaneously, or export single / stitched Grid PNGs.</p>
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

# Dry-Run preview updating StatCollection polling interval to 5 minutes on specific InterfaceIDs
.\modules\Interfaces\Search-Interfaces.ps1 -Action SetStatCollection -InterfaceIds 101, 102 -StatCollectionMinutes 5

# Commit StatCollection=5m change to Orion.NPM.Interfaces
.\modules\Interfaces\Search-Interfaces.ps1 -Action SetStatCollection -InterfaceIds 101, 102 -StatCollectionMinutes 5 -Commit
```