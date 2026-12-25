# modules/Interfaces

> *"I find your lack of interface descriptions disturbing."*

This folder houses the interface management modules for **SW-Hub**. Every script here can be driven either through the local Web Console (`Start-SwHubWeb.ps1`) or directly from PowerShell CLI.

---

## Modules in This Folder

| Script | Status | Purpose |
|---|---|---|
| `Discover-UpInterfaces.ps1` | **Active** | Dry-Run SNMP discovery for Up/Up unmonitored interfaces with descriptions, plus selective commit with default pollers. |
| `Search-Interfaces.ps1` | **Active** | Live Interface & Custom Property Explorer using Orion's live CP schema/values and Boolean/range SWQL filters. |
| `Remove-Interfaces.ps1` | **Preview (`v0.1.0-preview`)** | Planned metric-driven interface cleanup (Down duration, zero-traffic windows, blank descriptions, CPs) with pre-delete audit snapshots. |

---

## Visual Walkthrough

<details open>
  <summary><strong>1. Up/Up Interface Discovery (Dry-Run Preview)</strong></summary>
  <br />
  <p>Filters target Up SNMP nodes using Boolean logic (<code>AND</code>/<code>OR</code>), wildcards (<code>%</code>), and ranges (<code>node-11[0-9]</code>) before listing unmonitored Up/Up interfaces.</p>
  <img src="../../docs/images/interface-discovery-dryrun.png" alt="Interface Discovery Dry-Run Preview" width="100%" />
</details>

<details>
  <summary><strong>2. Selective Commit (Add Selected Interfaces)</strong></summary>
  <br />
  <p>Select individual rows or use <code>Shift+Click</code> ranges to commit only the interfaces you want added to Orion.</p>
  <img src="../../docs/images/interface-discovery-dryrun-add.png" alt="Interface Discovery Selective Commit" width="100%" />
</details>

<details>
  <summary><strong>3. Interface & Custom Property Explorer</strong></summary>
  <br />
  <p>Dynamically pulls Interface Custom Properties and live values straight from Orion so new CPs show up automatically with zero code edits.</p>
  <img src="../../docs/images/interface-explorer-cp.png" alt="Interface and Custom Property Explorer" width="100%" />
</details>

<!-- FUTURE SCREENSHOT SLOT
<details>
  <summary><strong>4. Polling-Aware Interface Graphs</strong></summary>
  <br />
  <img src="../../docs/images/interface-graphs.png" alt="Interface Bandwidth Graphs" width="100%" />
</details>
-->

---

## Quick CLI Examples

```powershell
# Dry-Run discovery on matching Cisco nodes (no changes made to Orion)
.\modules\Interfaces\Discover-UpInterfaces.ps1 -CaptionLike "r1-*" -Vendor "Cisco"

# Query monitored interfaces with live Custom Properties
.\modules\Interfaces\Search-Interfaces.ps1 -NodeCaptionLike "core-*" -MaxRows 100
```