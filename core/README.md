# core/ - Shared SW-Hub Engine

> *"One Ring to rule them all, one module to bind them."*

Houses **`SwHub.Core.psm1`**, the single shared PowerShell module imported by every CLI script, hub module, and the Web Console. No module should roll its own SWIS connection, SWQL filter parser, CP discovery, or log writer.

---

## Exported Functions

| Function | Purpose |
|---|---|
| `Get-SwHubConfig` | Reads `config\settings.json` and returns the parsed JSON settings object. |
| `Connect-SwHub` | Connects to Orion via `SwisPowerShell` with `Auto`, `Local`, and `Remote` modes + DPAPI credential vault support. |
| `ConvertTo-SwqlFilterClause` | Shared Boolean & range SWQL filter parser supporting `AND`, `OR`, `NOT`, `%` wildcards, `^` / `$` anchors, and `[0-9]` numeric ranges (parameterized to avoid SQL/SWQL injection). |
| `Get-SwHubTargetNodes` | Parameterized SWQL query builder targeting Up SNMP nodes (skips Down/Unmanaged) by Caption, Vendor, Model, Firmware, or Custom Properties. |
| `Get-SwHubNodeLookups` | Pulls distinct live `Vendor` and `MachineType` values directly from `Orion.Nodes` to populate UI dropdowns. |
| `Get-SwHubCustomProperties` | Reads live Custom Property definitions and configured dropdown values strictly scoped to a single entity (`Interfaces`, `Nodes`, `Volumes`, `Alerts`). |
| `Get-SwHubCustomPropertyValues` | Merges configured dropdown values with live distinct values currently populated in Orion for a specific Custom Property. |
| `Write-SwHubLog` | Writes timestamped `[INFO]`, `[WARN]`, `[ERROR]`, or `[SUCCESS]` entries to daily log files in `logs\` with optional `-SuppressConsole` for Web API calls. |

---

## Connection Mode Logic (`Connect-SwHub`)

1. **`Auto` (Default):** Checks whether the `SWInformationService` Windows service exists locally. If yes -> `Local`; if no -> `Remote`.
2. **`Local`:** Connects to `localhost` using `-Trusted` (no credential prompt needed on an Orion server).
3. **`Remote`:** Resolves credentials in order:
   * Explicit `-Credential` parameter (used by Web UI RAM-only session overrides)
   * Process environment variables (`$env:SWHUB_USER` / `$env:SWHUB_PASS`)
   * Saved DPAPI-encrypted XML file at `CredentialPath` (`C:\ProgramData\SwHub\orion_cred.xml`)
   * Interactive `Get-Credential` prompt (unless `-NonInteractive` is set), which saves the encrypted XML for future runs.