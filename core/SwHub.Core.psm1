# ==============================================================================
# core/SwHub.Core.psm1
# "With great power comes great responsibility... and a ton of SNMP timeouts."
# Shared SWIS engine, DPAPI vault, and node-targeting matrix for SW-Hub.
# ==============================================================================

function Get-SwHubConfig {
    # Reading the sacred texts (settings.json) - don't cross the streams.
    param([string]$ConfigPath = "$PSScriptRoot\..\config\settings.json")
    if (-not (Test-Path $ConfigPath)) {
        throw "Config file not found at $ConfigPath. It's a trap!"
    }
    return Get-Content $ConfigPath -Raw | ConvertFrom-Json
}

function Connect-SwHub {
    # Engaging warp drive to the Orion server. Supports Local (On-Server), Remote (Laptop), or Auto-detect.
    param(
        [string]$ConfigPath = "$PSScriptRoot\..\config\settings.json",
        [ValidateSet('Auto', 'Local', 'Remote')] [string]$Mode,
        [pscredential]$Credential,
        [switch]$NonInteractive # Set by future Web UI so we never hang waiting on a popup
    )

    Import-Module SwisPowerShell -ErrorAction Stop
    $cfg = Get-SwHubConfig -ConfigPath $ConfigPath

    # Determine mode: parameter > settings.json > Auto
    $activeMode = if ($Mode) { $Mode } elseif ($cfg.ConnectionMode) { $cfg.ConnectionMode } else { "Auto" }

    if ($activeMode -eq "Auto") {
        # Are we standing inside the Death Star (Orion server) or phoning in from Dagobah (laptop)?
        $isOrionBox = [bool](Get-Service -Name "SWInformationService" -ErrorAction SilentlyContinue)
        $activeMode = if ($isOrionBox) { "Local" } else { "Remote" }
    }

    if ($activeMode -eq "Local") {
        # Home turf advantage: localhost + Trusted auth. No password prompts required.
        return Connect-Swis -Hostname "localhost" -Trusted
    }

    # --- REMOTE MODE ---
    if (-not $Credential) {
        if ($env:SWHUB_USER -and $env:SWHUB_PASS) {
            # Future Web UI can inject per-session Orion web creds via process env vars.
            $secPass    = ConvertTo-SecureString $env:SWHUB_PASS -AsPlainText -Force
            $Credential = New-Object System.Management.Automation.PSCredential ($env:SWHUB_USER, $secPass)
        } elseif (Test-Path $cfg.CredentialPath) {
            # Retrieving the encrypted holocron from local ProgramData.
            $Credential = Import-Clixml -Path $cfg.CredentialPath
        } elseif ($NonInteractive) {
            throw "Remote mode requires credentials, and NonInteractive is set. No soup for you!"
        } else {
            # No saved creds yet. Time to feed the DPAPI Gremlin (just not after midnight).
            Write-Host "No saved credential found. Prompting once to encrypt via DPAPI..." -ForegroundColor Yellow
            $Credential = Get-Credential
            $Credential | Export-Clixml -Path $cfg.CredentialPath
        }
    }

    return Connect-Swis -Hostname $cfg.OrionServer -Credential $Credential
}

function Get-SwHubTargetNodes {
    <#
    .SYNOPSIS
        Flexible SWQL node selector supporting single node or grouped subsets.
        Basically Cerebro, but for routers and switches instead of mutants.
    #>
    param(
        [Parameter(Mandatory)] $Swis,
        [string]$CaptionLike,
        [string]$Vendor,
        [string]$ModelLike,          # Maps to Orion.Nodes.MachineType (e.g. %ASR9000%)
        [string]$FirmwareLike,       # Maps to Orion.Nodes.IOSVersion / SysDescr
        [hashtable]$CustomProperties # e.g. @{ Area = 'Core'; City = 'New Braunfels' }
    )

    # SNMP nodes only, and skip Unmanaged (Status 9) - we don't wake the sleeping Borg.
    $where  = @("N.ObjectSubType = 'SNMP'", "N.Status <> 9")
    $params = @{}

    if ($CaptionLike)  { $where += "N.Caption LIKE @caption";       $params.caption  = $CaptionLike }
    if ($Vendor)       { $where += "N.Vendor = @vendor";            $params.vendor   = $Vendor }
    if ($ModelLike)    { $where += "N.MachineType LIKE @model";     $params.model    = $ModelLike }
    if ($FirmwareLike) { $where += "(N.IOSVersion LIKE @fw OR N.SysDescr LIKE @fw)"; $params.fw = $FirmwareLike }

    if ($CustomProperties) {
        $i = 0
        foreach ($key in $CustomProperties.Keys) {
            # Strict allowlist on CP names. "Ah ah ah, you didn't say the magic word!" (No SWQL injection here.)
            if ($key -notmatch '^[A-Za-z0-9_]+$') { throw "Invalid Custom Property name: $key" }
            $pName = "cp_$i"
            $where += "N.CustomProperties.$key LIKE @$pName"
            $params[$pName] = $CustomProperties[$key]
            $i++
        }
    }

    # Assemble the SWQL Voltron.
    $swql = @"
SELECT N.NodeID, N.Caption, N.IPAddress, N.Vendor, N.MachineType, N.IOSVersion
FROM Orion.Nodes AS N
WHERE $($where -join ' AND ')
ORDER BY N.Caption
"@

    return Get-SwisData -SwisConnection $Swis -Query $swql -Parameters $params
}

function Write-SwHubLog {
    # Captain's Log, Stardate... whatever today is. Writes to disk and color-codes the console.
    param(
        [string]$ModuleName,
        [string]$Message,
        [ValidateSet('INFO','WARN','ERROR','SUCCESS')] [string]$Level = 'INFO',
        [switch]$SuppressConsole # Keeps stdout pure when -AsJson is active for the Web UI
    )
    $logDir = Join-Path $PSScriptRoot "..\logs"
    if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
    $logFile = Join-Path $logDir ("{0}_{1:yyyy-MM-dd}.log" -f $ModuleName, (Get-Date))
    $line = "[{0:yyyy-MM-dd HH:mm:ss}] [{1}] {2}" -f (Get-Date), $Level, $Message
    Add-Content -Path $logFile -Value $line

    if (-not $SuppressConsole) {
        # Lightsaber color coding: Green = Luke, Yellow = Sentinel, Red = Vader, Gray = Redshirt.
        $color = switch ($Level) { 'SUCCESS' {'Green'} 'WARN' {'Yellow'} 'ERROR' {'Red'} default {'Gray'} }
        Write-Host $line -ForegroundColor $color
    }
}

Export-ModuleMember -Function Get-SwHubConfig, Connect-SwHub, Get-SwHubTargetNodes, Write-SwHubLog