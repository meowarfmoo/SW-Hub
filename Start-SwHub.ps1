# ==============================================================================
# Start-SwHub.ps1
# "Greetings, Professor Falken. Shall we play a game?"
# Dynamic plugin launcher - drop new .ps1 modules in /modules and they auto-register.
# ==============================================================================

$modulesRoot = Join-Path $PSScriptRoot "modules"

function Get-HubModules {
    # Scanning /modules like a Terminator scanning a biker bar for clothes and boots.
    Get-ChildItem -Path $modulesRoot -Filter "*.ps1" -Recurse | ForEach-Object {
        $head = Get-Content $_.FullName -TotalCount 10
        $nameMatch = $head | Select-String '^#HUB_META_NAME:\s*(.+)$'
        if ($nameMatch) {
            $catMatch  = $head | Select-String '^#HUB_META_CATEGORY:\s*(.+)$'
            $verMatch  = $head | Select-String '^#HUB_META_VERSION:\s*(.+)$'
            $descMatch = $head | Select-String '^#HUB_META_DESC:\s*(.+)$'

            $category = if ($catMatch)  { $catMatch.Matches.Groups[1].Value.Trim() }  else { $_.Directory.Name }
            $version  = if ($verMatch)  { $verMatch.Matches.Groups[1].Value.Trim() }  else { "1.0" }
            $desc     = if ($descMatch) { $descMatch.Matches.Groups[1].Value.Trim() } else { "" }

            [PSCustomObject]@{
                Name        = $nameMatch.Matches.Groups[1].Value.Trim()
                Category    = $category
                Version     = $version
                Description = $desc
                Path        = $_.FullName
            }
        }
    } | Sort-Object Category, Name
}

$mods = @(Get-HubModules)

Write-Host "`n=========================================" -ForegroundColor Cyan
Write-Host "   SW-HUB // SOLARWINDS COMMAND CENTER"    -ForegroundColor Cyan
Write-Host "=========================================" -ForegroundColor Cyan

if ($mods.Count -eq 0) {
    Write-Host "No modules found in $modulesRoot. Ghost town." -ForegroundColor Yellow
    return
}

for ($i = 0; $i -lt $mods.Count; $i++) {
    Write-Host ("[{0}] [{1}] {2} (v{3})" -f ($i + 1), $mods[$i].Category, $mods[$i].Name, $mods[$i].Version) -ForegroundColor White
    if ($mods[$i].Description) {
        Write-Host "    $($mods[$i].Description)" -ForegroundColor DarkGray
    }
}