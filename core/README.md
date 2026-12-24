# /core - Shared SW-Hub Engine

Houses `SwHub.Core.psm1`, the single shared PowerShell module imported by every CLI script, hub module, and the Web Console. No module should implement its own SWIS connection, filter parser, CP reader, or logging logic.

## Exported Functions

| Function | Purpose |
| :--- | :--- |
| `Get-SwHubConfig` | Reads `config\settings.json` and returns the parsed JSON object. |
| `Connect-SwHub` | Connects to Orion via `SwisPowerShell`. Supports `Auto`, `Local`, and `Remote` modes. |
| `ConvertTo-SwqlFilterClause` | Converts human-friendly search expressions into parameterized SWQL clauses (supports `AND`, `OR`, `NOT`, `^starts-with`, `ends-with$`, `*` or `%` wildcards, and ranges like `node-11[0-9]`). |
| `Get-SwHubTargetNodes` | Parameterized SWQL node selector. Targets **Up SNMP nodes only (`Status = 1`)** by default (pass `-IncludeNonUp` to include Down/Warning nodes) and uses `ConvertTo-SwqlFilterClause` on Caption, Vendor, Model, and Firmware. |
| `Get-SwHubNodeLookups` | Pulls live distinct `Vendor` and `MachineType` values from `Orion.Nodes` for searchable UI dropdowns. |
| `Get-SwHubCustomProperties` | Reads live Custom Property definitions and configured dropdown values from `Orion.CustomProperty` / `Orion.CustomPropertyValues`, strictly scoped by entity (`Interfaces`, `Nodes`, `Volumes`, `Alerts`) so duplicate CP names never collide. |
| `Get-SwHubCustomPropertyValues` | Returns a deduplicated list combining configured dropdown values and live distinct values currently populated in Orion for a specific entity CP field. |
| `Write-SwHubLog` | Writes timestamped `[INFO]`, `[WARN]`, `[ERROR]`, or `[SUCCESS]` entries to daily files in `logs\` and color-codes console output (suppressed when `-SuppressConsole` is passed). |

## Connection Mode Logic (`Connect-SwHub`)

1. **`Auto` (Default):** Checks if the `SWInformationService` Windows service exists on the local machine. If yes -> `Local`; if no -> `Remote`.
2. **`Local`:** Connects to `localhost` using `-Trusted` (no credential prompt needed on an Orion server).
3. **`Remote`:** Checks credentials in this order:
   * Explicit `-Credential` parameter (used by Web UI session overrides)
   * Process environment variables (`$env:SWHUB_USER` / `$env:SWHUB_PASS`)
   * Saved DPAPI-encrypted XML file at `CredentialPath` (`C:\ProgramData\SwHub\orion_cred.xml`)
   * Interactive `Get-Credential` prompt (unless `-NonInteractive` is set), which then saves the encrypted XML for future runs.