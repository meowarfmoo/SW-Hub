# modules/Views - Orion Classic Views Import / Export Manager

> *"Ludicrous speed, GO!"* - Bulk classic view backups and Dry-Run restores without clicking through 900 Orion pages.

This folder houses **`Manage-OrionViews.ps1` (v1.1.0)**, a full Web UI and CLI port of **Marc Netterfield's (`mesverrum`)** classic SolarWinds ViewExporter / ViewImporter scripts (used with his kind permission).

* **Original Author:** Marc Netterfield (`mesverrum`) - [GitHub: MyPublicWork](https://github.com/Mesverrum/MyPublicWork) | [THWACK Profile](https://thwack.solarwinds.com/members/mesverrum)
* **SW-Hub Port:** Adapted for SW-Hub's zero-IIS Web Console, Dry-Run preview workflow, and wireframe blueprint renderer by `wluther` & `G3-M1N1`.

---

## Visual Walkthrough

<details open>
  <summary><strong>1. Live Views Browser, Bulk Export &amp; Wireframe Layout Preview</strong></summary>
  <br />
  <p>Browse live classic Orion views, filter by title/group/type, inspect an estimated proportional column and widget wireframe before exporting, and package selected (or all) views into a single <code>.zip</code> archive.</p>
  <img src="../../docs/images/views-export-preview.png" alt="Orion Views Live Browser and Wireframe Layout Blueprint Preview" width="100%" />
</details>

<details open>
  <summary><strong>2. Local Archives &amp; Dry-Run Import Comparison</strong></summary>
  <br />
  <p>Inspect local backups or upload existing <code>.zip</code> archives from standalone runs. SW-Hub compares every backed-up view against live <code>Orion.Views</code> (<code>NEW</code> vs. <code>EXISTS</code>), lets you inspect backed-up layouts offline, and applies your chosen conflict policy selectively.</p>
  <img src="../../docs/images/views-import-dryrun.png" alt="Orion Views Local Archives and Dry-Run Import Preview" width="100%" />
</details>

---

## What It Does

* **Bulk Metadata Export (Zero Server DDoS):** Pulls views, resources, and resource properties in 3 bulk queries instead of hammering SWIS one widget at a time, then stages XML files in `$env:TEMP` and zips them into `exports\views\`.
* **100% Standalone Archive Compatible:** Uses the exact same `ViewData.xml` + per-resource CliXML `.zip` format as the standalone `Export-OrionViews.ps1` / `Import-OrionViews.ps1` scripts. Upload old `.zip` backups straight into the Web UI, or download fresh ones to carry anywhere.
* **Wireframe Layout Blueprint (`Layout` Button):** Builds an estimated page preview straight from `Columns`, `Column1Width..6Width`, `ViewColumn`, `Position`, and widget metadata (with clickable ViewGroup sibling tabs and widget-type skeletons for charts, tables, gauges, maps, trees, and Custom HTML) without querying live Orion widget data. Works on both live views and offline `.zip` archives.
* **Dry-Run First Import & Conflict Policies:** Always previews archive contents against the active Orion server before writing. Choose `Skip Existing (Safest)`, `Create Restored Copy`, `Append Resources`, or `Replace Existing Resources` per batch.
* **Git-Safe Storage:** All exported and uploaded `.zip` archives live under `exports\views\`, which is excluded in `.gitignore` so your dashboards never leak to GitHub.

---

## Quick CLI Examples

```powershell
# List all classic views on your configured Orion server
.\modules\Views\Manage-OrionViews.ps1 -Action ListViews

# Export specific ViewIDs to exports\views\
.\modules\Views\Manage-OrionViews.ps1 -Action ExportViews -ViewIds 12, 45, 108

# Export ALL classic views into one timestamped .zip
.\modules\Views\Manage-OrionViews.ps1 -Action ExportViews -ExportAll

# Dry-Run preview an archive against live Orion (zero writes)
.\modules\Views\Manage-OrionViews.ps1 -Action PreviewArchive -ArchiveName "OrionViewsArchive_20261228_ALL.zip"
```