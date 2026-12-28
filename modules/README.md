# modules/ - Plug-and-Play SW-Hub Module Registry

> *"This is the way."* - Drop a `.ps1` file in, stamp `#HUB_META_*` headers at the top, and click Rescan.

Every PowerShell tool in **SW-Hub** lives under `modules/<Category>/`. Both the CLI launcher (`Start-SwHub.ps1`) and the Web Console (`web/Start-SwHubWeb.ps1`) scan the top 30 lines of every `.ps1` file here automatically.

---

## Required & Optional `#HUB_META_*` Headers

Include the 4 required tags (and any optional permission/attribution tags) within the **first 30 lines** of your script. Optional attribution tags automatically populate the Overview card author badge and the **Info / Credits** modal so shared community scripts never lose credit.

```powershell
# Required
#HUB_META_NAME: My Custom Module
#HUB_META_CATEGORY: Interfaces
#HUB_META_VERSION: 1.0.0
#HUB_META_DESC: Concise description of what this module does.

# Optional Permissions, Attribution & Tracking
#HUB_META_REQUIRES: AllowNodeManagement   # ReadOnly | AllowAdmin | AllowNodeManagement | AllowCustomize | AllowAlertManagement | AllowReportManagement | AllowUnmanage
#HUB_META_AUTHOR: your-handle
#HUB_META_THWACK: https://thwack.solarwinds.com/members/your-handle
#HUB_META_GITHUB: https://github.com/your-user/your-repo
#HUB_META_EMAIL: optional@example.com
#HUB_META_UPDATED: 2026-12-28
#HUB_META_CREDITS: Inspired by the THWACK community.
```

*(Tip: Setting `#HUB_META_VERSION: 0.1.0-preview` automatically tucks the module into the collapsed **Coming Soon** drawer with `COMING SOON` badges until it is ready for active use.)*

---

## Module Coding Standards

1. **Use the Shared Engine:** Import `core\SwHub.Core.psm1` for SWIS auth (`Connect-SwHub`), Boolean/range SWQL filters (`ConvertTo-SwqlFilterClause`), live CP discovery, and daily logging (`Write-SwHubLog`). Never hardcode hostnames or credentials.
2. **Dry-Run First:** Any script that creates, updates, or deletes Orion objects must preview safely by default and require `-Commit` to make live changes.
3. **Web + CLI Ready:** Accept an optional `$SwisConnection` parameter plus `-PassThru` / `-AsJson` switches so the exact same `.ps1` runs from both a terminal and `Start-SwHubWeb.ps1`.
4. **Approved PowerShell Verbs & Regions:** Stick to `Get-Verb` approved names for helper functions (keeps PSScriptAnalyzer happy) and partition scripts into numbered `#region` / `#endregion` blocks.

---

## Active & Preview Categories

| Folder | Active Modules | Preview / Roadmap |
|---|---|---|
| `Interfaces/` | `Discover-UpInterfaces.ps1` (v1.2.1), `Search-Interfaces.ps1` (v1.2.0) | `Remove-Interfaces.ps1` (v0.1.0-preview) |
| `Volumes/` | `Search-Volumes.ps1` (v1.0.0) | - |
| `Views/` | `Manage-OrionViews.ps1` (v1.1.0) | - |
| `Nodes/` | - | `Manage-Nodes.ps1` (v0.1.0-preview) |
| `Alerts/` | - | `Manage-Alerts.ps1` (v0.1.0-preview) |
| `Reports/` | - | `Export-HubReports.ps1` (v0.1.0-preview) |