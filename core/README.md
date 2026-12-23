# /core - Shared SW-Hub Engine

Houses `SwHub.Core.psm1`, the single shared PowerShell module imported by every CLI script, hub module, and the Web Console. No module should implement its own SWIS connection or logging logic-everything goes through here.

## Exported Functions

| Function | Purpose |
| :--- | :--- |
| `Get-SwHubConfig` | Reads `config\settings.json` and returns the parsed JSON object. |
| `Connect-SwHub` | Connects to Orion via `SwisPowerShell`. Supports `Auto`, `Local`, and `Remote` modes. |
| `Get-SwHubTargetNodes` | Parameterized SWQL query builder to target SNMP nodes (skips Unmanaged / Status `9`) by `CaptionLike`, `Vendor`, `ModelLike`, `FirmwareLike`, or `CustomProperties`. |
| `Write-SwHubLog` | Writes timestamped `[INFO]`, `[WARN]`, `[ERROR]`, or `[SUCCESS]` entries to daily files in `logs\` and color-codes console output (suppressed when `-SuppressConsole` is passed). |

## Connection Mode Logic (`Connect-SwHub`)

1. **`Auto` (Default):** Checks if the `SWInformationService` Windows service exists on the local machine. If yes -> `Local`; if no -> `Remote`.
2. **`Local`:** Connects to `localhost` using `-Trusted` (no credential prompt needed on an Orion server).
3. **`Remote`:** Checks credentials in this order:
   * Explicit `-Credential` parameter (used by Web UI session overrides)
   * Process environment variables (`$env:SWHUB_USER` / `$env:SWHUB_PASS`)
   * Saved DPAPI-encrypted XML file at `CredentialPath` (`C:\ProgramData\SwHub\orion_cred.xml`)
   * Interactive `Get-Credential` prompt (unless `-NonInteractive` is set), which then saves the encrypted XML for future runs.