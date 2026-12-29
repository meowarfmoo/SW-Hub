# core/ - Shared SW-Hub Engine

> *"One Ring to rule them all, one module to bind them."*

Houses **`SwHub.Core.psm1`**, the single shared PowerShell module imported by every CLI script, hub module, and the Web Console. No module should roll its own SWIS connection, SWQL filter parser, CP discovery, or log writer.

---

## Exported Functions

| Function | Purpose |
|---|---|
| `Get-SwHubConfig` | Reads `config\settings.json` and returns the parsed JSON settings object. |
| `Get-SwHubServerVaultPath` | Resolves the per-server DPAPI credential file (`cred_<host>.xml` in `C:\ProgramData\SwHub\`), with automatic fallback to `orion_cred.xml` for the default server. |
| `Get-SwHubServerAuthMap` | Reads non-secret per-server authentication preferences (`Auto`, `Credential`, `Trusted`, `Certificate`) from `server_auth.json`. |
| `Save-SwHubServerAuthType` | Persists a server's preferred authentication method (`Credential`, `Trusted`, `Certificate`, or `Auto`) in `server_auth.json`. |
| `Save-SwHubServerCredential` | Encrypts and saves a `PSCredential` via Windows DPAPI to the per-server vault file. |
| `Connect-SwHub` | Connects to Orion via `SwisPowerShell` with per-server `-Server` targeting, `-Mode` (`Auto`, `Local`, `Remote`), `-AuthType` (`Auto`, `Credential`, `Trusted`, `Certificate`), and `-SaveCredential` support. |
| `ConvertTo-SwqlFilterClause` | Shared Boolean & range SWQL filter parser supporting `AND`, `OR`, `NOT`, `%` wildcards, `^` / `$` anchors, and `[0-9]` numeric ranges (parameterized to avoid SQL/SWQL injection). |
| `Get-SwHubTargetNodes` | Parameterized SWQL query builder targeting Up SNMP nodes (skips Down/Unmanaged) by Caption, Vendor, Model, Firmware, or Custom Properties. |
| `Get-SwHubNodeLookups` | Pulls distinct live `Vendor` and `MachineType` values directly from `Orion.Nodes` to populate UI dropdowns. |
| `Get-SwHubCustomProperties` | Reads live Custom Property definitions and configured dropdown values strictly scoped to a single entity (`Interfaces`, `Nodes`, `Volumes`, `Alerts`). |
| `Get-SwHubCustomPropertyValues` | Merges configured dropdown values with live distinct values currently populated in Orion for a specific Custom Property. |
| `Write-SwHubLog` | Writes timestamped `[INFO]`, `[WARN]`, `[ERROR]`, or `[SUCCESS]` entries to daily log files in `logs\` with optional `-SuppressConsole` for Web API calls. |

---

## Connection & Per-Server Auth Logic (`Connect-SwHub`)

1. **`Auto` Mode (Default):** Checks whether `SWInformationService` exists locally and whether the target is the local Orion server (`Local` vs. `Remote`), and checks `server_auth.json` for a saved per-server `-AuthType`.
2. **`Trusted` Auth:** Connects using Windows `Trusted` authentication (`-Trusted`).
3. **`Certificate` Auth:** Connects using the SWIS client certificate (`Connect-Swis -Certificate`).
4. **`Credential` Auth:** Resolves credentials strictly per target server in order:
   * Explicit `-Credential` parameter (used by Web UI per-server RAM session overrides)
   * Process environment variables (`$env:SWHUB_USER` / `$env:SWHUB_PASS`)
   * Per-server DPAPI-encrypted XML (`C:\ProgramData\SwHub\cred_<host>.xml`, falling back to `orion_cred.xml` for the default `OrionServer`)
   * Interactive `Get-Credential` prompt (unless `-NonInteractive` is set), which saves the encrypted per-server XML for future runs.