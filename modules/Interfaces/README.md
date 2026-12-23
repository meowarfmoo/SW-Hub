# /modules/Interfaces — Interface Management Modules

## `Discover-UpInterfaces.ps1` (v1.2.0)

Discovers **unmonitored** interfaces on targeted SNMP nodes and adds **only** those that are operationally useful—keeping junk/blank ports out of Orion.

### Filtering Rules (What Passes vs. What Gets Skipped)

An interface is included **only** when all four conditions are true:
1. **Unmonitored:** `InterfaceID -eq 0` (not already in Orion).
2. **Admin Up & Oper Up:** `ifAdminStatus -eq 1` and `ifOperStatus -eq 1`.
3. **Real Description Present:** Caption contains a description after `·` or `-`.
4. **Not Virtual / Fallback Noise:** Automatically rejects:
   * Cisco virtual sub-layers (`-mpls layer`, `-802.1Q`, `unrouted VLAN`).
   * Cisco blank-alias fallbacks where the right side is just a bare port abbreviation (e.g., `TenGigabitEthernet1/1/1 - Te1/1/1`).

### Using via Web Console (Recommended)

1. Launch `.\web\Start-SwHubWeb.ps1 -OpenBrowser` and open **Discover & Add Up/Up Interfaces** from the left sidebar.
2. Enter at least one filter (e.g., Node Caption `%r1-r1%`) and click **Run Dry-Run Discovery**.
3. Sort/filter the preview table, select rows (click or `Shift+Click` for ranges), and click **Commit Selected**.
4. Committed rows update in place to **`ADDED`** (green) and are logged to `logs\Discover-UpInterfaces_YYYY-MM-DD.log`.

### Using via CLI

```powershell
# Safe Dry-Run preview (default — makes zero changes)
.\modules\Interfaces\Discover-UpInterfaces.ps1 -CaptionLike "%my-node%"

# Filter by Vendor + Model
.\modules\Interfaces\Discover-UpInterfaces.ps1 -Vendor "Cisco" -ModelLike "%ASR9000%"

# Live Commit (adds all matching interfaces with default pollers)
.\modules\Interfaces\Discover-UpInterfaces.ps1 -CaptionLike "%my-node%" -Commit
```

### Key Parameters

| Parameter | Purpose |
| :--- | :--- |
| `-CaptionLike`, `-Vendor`, `-ModelLike`, `-FirmwareLike` | Node targeting filters (`%` wildcard supported on `*Like` params). |
| `-NodeIds`, `-OnlyKeys` | Used by the Web Console for selective `"NodeID:ifIndex"` commits. |
| `-Commit` | Switch to execute live `AddInterfacesOnNode` calls (omitting = Dry-Run). |
| `-AsJson` / `-PassThru` | Structured output modes for automation or in-process Web UI calls. |