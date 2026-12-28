# modules/Volumes - Volume Explorer & Audit

> *"We're gonna need a bigger disk... or fewer orphaned mount points."*

This folder houses **`Search-Volumes.ps1` (v1.0.0)**, filling the classic Orion Manage Nodes blind spot for `Orion.Volumes` with live capacity bars, stale/orphaned mount audit presets, dynamic Volume Custom Property filters, polling-aware history charts, and Dry-Run-first volume cleanup.

---

## Key Capabilities

* **Audit Health Presets:** One-click pills for `Any Issue`, `Orphaned Mounts` (parent Node Up while volume is broken/unresponsive/stale), `Unresponsive / Down`, `Stale Sync` (configurable cutoff from 6h to 30d), `Critical (>= 90%)`, `Warning (80-89%)`, and `Zero-Size / Unpolled`.
* **Live Capacity Bars & Telemetry:** Inline progress bars (`Used / Total` in `GB`/`TB` + `% Used`), `Free` space, `VolumeResponding` (`Y`/`N`), UTC-normalized `LastSync` age, and per-row `AuditFlags` badges.
* **Dynamic Volume Custom Properties:** Reads live `VolumesCustomProperties` schema and configured/live distinct values via `SwHub.Core.psm1`, with collapsible CP filter builder and dynamic table columns.
* **Polling-Aware History Charts:** Queries `Orion.VolumeUsageHistory` alongside each volume's `StatCollection` polling interval (`15m` default) for inline row charts and multi-volume Graph Grid (`Disk Used %` and `Used vs Total Size`).
* **Dry-Run First Cleanup:** Select flagged/stale volumes (`Shift+Click` supported) and run **Preview Removal (Dry-Run)** before committing `Remove-SwisObject`. Commit actions require `AllowNodeManagement` and are locked while **Cloak Mode (`Alt+Shift+C`)** is active.

---

## Quick CLI Examples

```powershell
# Search storage disks over 80% used
.\modules\Volumes\Search-Volumes.ps1 -VolumeTypeFilter StorageOnly -MinPercentUsed 80

# Audit orphaned mounts (parent Node Up, volume unresponsive or stale > 24h)
.\modules\Volumes\Search-Volumes.ps1 -AuditPreset Orphaned -StaleMinutes 1440

# Dry-Run removal preview for specific VolumeIDs (zero changes made to Orion)
.\modules\Volumes\Search-Volumes.ps1 -Action PreviewDelete -VolumeIds 101, 102

# Commit removal of verified stale VolumeIDs
.\modules\Volumes\Search-Volumes.ps1 -Action PreviewDelete -VolumeIds 101, 102 -Commit
```