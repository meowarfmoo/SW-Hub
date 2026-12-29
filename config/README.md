# /config - Machine-Specific Settings & Rules

Stores configuration templates (tracked in Git) and local machine overrides (git-ignored so dev/prod/laptop configs never collide).

## Files

* **`settings.example.json` (Tracked in Git):** Clean template showing all supported keys. Update this whenever a new config key is added.
* **`settings.json` (Git-Ignored - Local Only):** Active configuration read by `SwHub.Core.psm1`. Copy from `settings.example.json` once per machine.
* **`cp-rules.example.json` / `cp-rules.json` *(Coming in M3)*:** Regex/nomenclature rules for automatic Custom Property assignment.

## `settings.json` Keys

| Key | Example | Notes |
| :--- | :--- | :--- |
| `ConnectionMode` | `"Auto"` | `"Auto"`, `"Local"`, or `"Remote"`. |
| `OrionServer` | `"ORION-DEV-01"` | Default target Orion hostname or FQDN. |
| `SavedServers` | `["ORION-DEV-01", "ORION-PROD-01"]` | Optional list of Orion servers shown in the Web Console top-bar quick-switch dropdown. |
| `CredentialPath` | `"C:\\ProgramData\\SwHub\\orion_cred.xml"` | Windows DPAPI-encrypted credential file (tied to the Windows user + machine that created it). |
| `LogRetentionDays` | `30` | Target retention window for daily logs in `logs\`. |

## First-Time Setup on a New Machine

```powershell
Copy-Item .\config\settings.example.json .\config\settings.json
```

Then edit `config\settings.json` with that machine's target server and mode.