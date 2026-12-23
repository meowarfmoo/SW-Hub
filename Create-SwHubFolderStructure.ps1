$root = Join-Path $env:USERPROFILE "Dropbox\SolarWinds\!exports\SW-Hub"

# 1. Folder structure
$folders = @(
    "config"
    "core"
    "logs"
    "modules\Nodes"
    "modules\Interfaces"
    "modules\Volumes"
    "modules\Alerts"
    "modules\Reports"
    "web"
    "legacy_inbox"
)

foreach ($f in $folders) {
    $fullPath = Join-Path $root $f
    if (-not (Test-Path $fullPath)) {
        New-Item -ItemType Directory -Path $fullPath -Force | Out-Null
        Write-Host "[CREATED DIR]  $f" -ForegroundColor Cyan
    }
}

# 2. Starter files (created only if missing)
$files = @{
    "config\settings.json" = @'
{
  "OrionServer": "YOUR_ORION_SERVER_FQDN",
  "CredentialPath": "C:\\ProgramData\\SwHub\\orion_cred.xml",
  "LogRetentionDays": 30
}
'@
    "core\SwHub.Core.psm1" = "# Paste SwHub.Core.psm1 content here`n"
    "modules\Interfaces\Discover-UpInterfaces.ps1" = "# Paste Discover-UpInterfaces.ps1 content here`n"
    "Start-SwHub.ps1" = "# Paste Start-SwHub.ps1 content here`n"
    "web\README.md" = "# Web / Orion Internal JS Layer`n`nReserved for future browser UI & SolarWinds internal API/JS integration.`n"
    "README.md" = "# SW-Hub`n`nModular SolarWinds Management Hub (PowerShell + SWQL + future Web/Orion JS UI).`n"
}

foreach ($relPath in $files.Keys) {
    $target = Join-Path $root $relPath
    if (-not (Test-Path $target)) {
        $files[$relPath] | Set-Content -Path $target -Encoding UTF8
        Write-Host "[CREATED FILE] $relPath" -ForegroundColor Green
    } else {
        Write-Host "[EXISTS]       $relPath (skipped)" -ForegroundColor DarkGray
    }
}

# 3. Ensure local (non-Dropbox) credential folder exists on this machine
$credDir = "C:\ProgramData\SwHub"
if (-not (Test-Path $credDir)) {
    New-Item -ItemType Directory -Path $credDir -Force | Out-Null
    Write-Host "[CREATED DIR]  $credDir (local DPAPI credential store)" -ForegroundColor Yellow
}

Write-Host "`nSW-Hub scaffold ready at: $root" -ForegroundColor Green
Write-Host "Open in VS Code with: code `"$root`"" -ForegroundColor White