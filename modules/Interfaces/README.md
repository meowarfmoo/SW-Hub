# /modules/Interfaces - Interface Management Modules

## Shared Filter Syntax (Both Modules)

Caption, Vendor, Model, and Firmware fields all use `ConvertTo-SwqlFilterClause` from `core\SwHub.Core.psm1`:
* **Boolean logic:** `%node-01% OR %node-02%`, `core AND NOT lab`
* **Starts / Ends with:** `^r1-` (or `r1-%`), `-agg$` (or `%-agg`)
* **Character ranges:** `node-11[0-9]` or `sw-[a-c][0-9]`
* **Wildcards:** `%` or `*` (plain text without wildcards auto-matches as contains)
* **Live dropdowns:** Vendor and Model/MachineType boxes offer live Orion values while still accepting typed patterns.

---

## 1. `Discover-UpInterfaces.ps1` (v1.2.1)

Discovers **unmonitored** interfaces on **Up SNMP nodes (`Status = 1`)** and adds **only** those that are operationally useful. Down/Unmanaged nodes are skipped automatically so discovery never stalls or crashes on unreachable gear.

### Filtering Rules (What Passes vs. What Gets Skipped)

An interface is included **only** when all four conditions are true:
1. **Unmonitored:** `InterfaceID -eq 0` (not already in Orion).
2. **Admin Up & Oper Up:** `ifAdminStatus -eq 1` and `ifOperStatus -eq 1`.
3. **Real Description Present:** Caption contains a description after `·` or `-`.
4. **Not Virtual / Fallback Noise:** Automatically rejects Cisco virtual sub-layers (`-mpls layer`, `-802.1Q`, `unrouted VLAN`) and bare port-abbreviation fallbacks (e.g., `TenGigabitEthernet1/1/1 - Te1/1/1`).

### Web Console Workflow

1. Open **Discover & Add Up/Up Interfaces** from the left sidebar.
2. Enter at least one node filter and click **Run Dry-Run Discovery**.
3. Sort/filter the preview table, select rows (click or `Shift+Click`), and click **Commit Selected**.
4. Committed rows flip in place to **`ADDED`** (green) and log to `logs\Discover-UpInterfaces_YYYY-MM-DD.log`.

### CLI Examples

```powershell
# Safe Dry-Run preview (default - makes zero changes)
.\modules\Interfaces\Discover-UpInterfaces.ps1 -CaptionLike "node-11[0-9]"

# Boolean filter across multiple nodes
.\modules\Interfaces\Discover-UpInterfaces.ps1 -CaptionLike "%node-01% OR %node-02%"

# Live Commit
.\modules\Interfaces\Discover-UpInterfaces.ps1 -CaptionLike "%my-node%" -Commit
```

---

## 2. `Search-Interfaces.ps1` (v1.0.1)

**Read-only** monitored interface explorer (`Orion.NPM.Interfaces`) with live, dynamic Interface Custom Property discovery and stacked CP filtering.

### Features
* **Always Live Schema:** Queries `Orion.CustomProperty` strictly for `Orion.NPM.InterfacesCustomProperties`. Newly created Interface CPs or newly added values appear immediately after clicking **Refresh CP Schema** (no code changes needed).
* **Stacked CP Filter Chips:** Combine multiple Interface CP filters using `Contains / LIKE`, `Equals`, `Is Blank / Null`, or `Is Not Blank`, with live value autocomplete.
* **Dynamic Columns:** Pick which Interface CP columns to display; any CP you filter on is included automatically.

### CLI Example

```powershell
.\modules\Interfaces\Search-Interfaces.ps1 -NodeCaptionLike "%core%" -StatusFilter Up -IncludeCpFields @("Area", "CircuitType")
```