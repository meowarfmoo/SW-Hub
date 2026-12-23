# /modules — Drop-In Plugin Modules

Every operational SolarWinds script lives here, organized by entity folder (`Interfaces\`, `Nodes\`, `Volumes\`, `Alerts\`, `Reports\`, and future `Views\`).

## How Auto-Registration Works

Both the CLI launcher (`Start-SwHub.ps1`) and the Web Console (`web\Start-SwHubWeb.ps1`) scan this directory recursively for `.ps1` files containing these metadata lines within the **first 12 lines**:

```powershell
#HUB_META_NAME: Human-Readable Module Name
#HUB_META_CATEGORY: Interfaces
#HUB_META_VERSION: 1.0.0
#HUB_META_DESC: One-line summary shown in the CLI menu and Web UI cards.
```

Drop a `.ps1` file with those headers into any subfolder and click **Rescan** in the Web Console—it registers automatically.

## Module Standards

1. **Always import `core\SwHub.Core.psm1`** for SWIS connections, node targeting, and logging.
2. **Dry-Run by default:** Any script that modifies Orion must default to preview mode and require `-Commit` to write changes.
3. **Support `-SwisConnection` and `-PassThru`:** Allows the Web Console to pass its active RAM session and receive structured objects directly without spawning extra processes.
4. **One `README.md` per module folder:** Document filtering rules, parameters, and CLI/Web usage alongside the scripts.