# ==============================================================================
# core/SwHub.Core.psm1
# "With great power comes great responsibility... and a ton of SNMP timeouts."
# Shared SWIS engine, per-server DPAPI vault, Boolean/range SWQL builder,
# live CP reader, and logging.
# ==============================================================================

#region 01. CONFIGURATION, PER-SERVER VAULT & CONNECTION
function Get-SwHubConfig {
    # Reading the sacred texts (settings.json) - don't cross the streams.
    param([string]$ConfigPath = "$PSScriptRoot\..\config\settings.json")
    if (-not (Test-Path $ConfigPath)) {
        throw "Config file not found at $ConfigPath. It's a trap!"
    }
    return Get-Content $ConfigPath -Raw | ConvertFrom-Json
}

function Get-SwHubVaultDir {
    param([Parameter(Mandatory)] $Config)
    if ($Config.CredentialPath -and -not [string]::IsNullOrWhiteSpace([string]$Config.CredentialPath)) {
        $parent = Split-Path ([string]$Config.CredentialPath) -Parent
        if (-not [string]::IsNullOrWhiteSpace($parent)) { return $parent }
    }
    return "C:\ProgramData\SwHub"
}

function Get-SwHubServerVaultPath {
    param(
        [Parameter(Mandatory)] [string]$Server,
        [Parameter(Mandatory)] $Config,
        [switch]$NoLegacyFallback
    )

    $vaultDir = Get-SwHubVaultDir -Config $Config
    $safeHost = ($Server.Trim().ToLowerInvariant() -replace '[^a-z0-9._-]', '_')
    $perHostPath = Join-Path $vaultDir "cred_${safeHost}.xml"

    if ($NoLegacyFallback -or (Test-Path $perHostPath)) {
        return $perHostPath
    }

    # Preserve seamless compatibility with single-server orion_cred.xml for the default server
    if ($Config.OrionServer -and ($Server.Trim().ToLowerInvariant() -eq ([string]$Config.OrionServer).Trim().ToLowerInvariant())) {
        if ($Config.CredentialPath -and (Test-Path ([string]$Config.CredentialPath))) {
            return [string]$Config.CredentialPath
        }
    }

    return $perHostPath
}

function Get-SwHubServerAuthMap {
    param([Parameter(Mandatory)] $Config)

    $vaultDir = Get-SwHubVaultDir -Config $Config
    $authFile = Join-Path $vaultDir "server_auth.json"
    $map = @{}

    if (Test-Path $authFile) {
        try {
            $raw = Get-Content $authFile -Raw | ConvertFrom-Json
            if ($raw) {
                foreach ($prop in $raw.PSObject.Properties) {
                    $k = ([string]$prop.Name).Trim().ToLowerInvariant()
                    $v = ([string]$prop.Value).Trim()
                    if ($k -and ($v -in @('Auto', 'Credential', 'Trusted', 'Certificate'))) {
                        $map[$k] = $v
                    }
                }
            }
        } catch {
            # Non-fatal: ignore malformed auth map
        }
    }

    return $map
}

function Save-SwHubServerAuthType {
    param(
        [Parameter(Mandatory)] [string]$Server,
        [ValidateSet('Auto', 'Credential', 'Trusted', 'Certificate')]
        [Parameter(Mandatory)] [string]$AuthType,
        [Parameter(Mandatory)] $Config
    )

    $vaultDir = Get-SwHubVaultDir -Config $Config
    if (-not (Test-Path $vaultDir)) {
        New-Item -ItemType Directory -Path $vaultDir -Force | Out-Null
    }

    $authFile = Join-Path $vaultDir "server_auth.json"
    $map = Get-SwHubServerAuthMap -Config $Config
    $key = $Server.Trim().ToLowerInvariant()

    if ($AuthType -eq 'Auto') {
        $map.Remove($key) | Out-Null
    } else {
        $map[$key] = $AuthType
    }

    $ordered = [ordered]@{}
    foreach ($k in ($map.Keys | Sort-Object)) {
        $ordered[$k] = $map[$k]
    }
    ($ordered | ConvertTo-Json -Depth 3) | Set-Content -Path $authFile -Encoding UTF8
}

function Save-SwHubServerCredential {
    param(
        [Parameter(Mandatory)] [string]$Server,
        [Parameter(Mandatory)] [pscredential]$Credential,
        [Parameter(Mandatory)] $Config
    )

    $vaultPath = Get-SwHubServerVaultPath -Server $Server -Config $Config -NoLegacyFallback
    $vaultDir  = Split-Path $vaultPath -Parent
    if (-not (Test-Path $vaultDir)) {
        New-Item -ItemType Directory -Path $vaultDir -Force | Out-Null
    }
    $Credential | Export-Clixml -Path $vaultPath
    return $vaultPath
}

function Connect-SwHub {
    # Engaging warp drive to the Orion server. Supports per-server DPAPI, Trusted, and Certificate auth.
    param(
        [string]$ConfigPath = "$PSScriptRoot\..\config\settings.json",
        [string]$Server,
        [ValidateSet('Auto', 'Local', 'Remote')] [string]$Mode,
        [ValidateSet('', 'Auto', 'Credential', 'Trusted', 'Certificate')] [string]$AuthType = '',
        [pscredential]$Credential,
        [switch]$SaveCredential,
        [switch]$NonInteractive
    )

    Import-Module SwisPowerShell -ErrorAction Stop
    $cfg = Get-SwHubConfig -ConfigPath $ConfigPath

    $targetServer = if (-not [string]::IsNullOrWhiteSpace($Server)) { $Server.Trim() } else { [string]$cfg.OrionServer }
    $activeMode   = if ($Mode) { $Mode } elseif ($cfg.ConnectionMode) { [string]$cfg.ConnectionMode } else { "Auto" }

    if ($activeMode -eq "Auto") {
        $isOrionBox = [bool](Get-Service -Name "SWInformationService" -ErrorAction SilentlyContinue)
        $isLocalTarget = ($targetServer -in @("localhost", "127.0.0.1", $env:COMPUTERNAME))
        $activeMode = if ($isOrionBox -and $isLocalTarget) { "Local" } elseif ($isOrionBox -and [string]::IsNullOrWhiteSpace($Server)) { "Local" } else { "Remote" }
    }

    $resolvedAuth = $AuthType
    if ([string]::IsNullOrWhiteSpace($resolvedAuth) -or $resolvedAuth -eq 'Auto') {
        $authMap = Get-SwHubServerAuthMap -Config $cfg
        $srvKey  = $targetServer.ToLowerInvariant()
        if ($authMap.ContainsKey($srvKey)) {
            $resolvedAuth = $authMap[$srvKey]
        } elseif ($activeMode -eq "Local") {
            $resolvedAuth = "Trusted"
        } else {
            $resolvedAuth = "Credential"
        }
    }

    if ($resolvedAuth -eq "Trusted") {
        $connectHost = if ($activeMode -eq "Local" -and [string]::IsNullOrWhiteSpace($Server)) { "localhost" } else { $targetServer }
        return Connect-Swis -Hostname $connectHost -Trusted
    }

    if ($resolvedAuth -eq "Certificate") {
        $certParam = (Get-Command Connect-Swis).Parameters['Certificate']
        if ($certParam -and $certParam.ParameterType -eq [System.Management.Automation.SwitchParameter]) {
            return Connect-Swis -Hostname $targetServer -Certificate
        }
        return Connect-Swis -Hostname $targetServer -Certificate
    }

    # --- CREDENTIAL AUTH (PER-SERVER VAULT OR RAM SESSION) ---
    if (-not $Credential) {
        $vaultPath = Get-SwHubServerVaultPath -Server $targetServer -Config $cfg
        if ($env:SWHUB_USER -and $env:SWHUB_PASS) {
            $secPass    = ConvertTo-SecureString $env:SWHUB_PASS -AsPlainText -Force
            $Credential = New-Object System.Management.Automation.PSCredential ($env:SWHUB_USER, $secPass)
        } elseif (Test-Path $vaultPath) {
            $Credential = Import-Clixml -Path $vaultPath
        } elseif ($NonInteractive) {
            throw "No vaulted or session credentials found for '$targetServer'. Enter credentials in the Connection modal (or select Trusted / Certificate auth)."
        } else {
            Write-Host "No saved credential found for '$targetServer'. Prompting once to encrypt via DPAPI..." -ForegroundColor Yellow
            $Credential = Get-Credential
            $savedAt = Save-SwHubServerCredential -Server $targetServer -Credential $Credential -Config $cfg
            Write-Host "Saved DPAPI credential to $savedAt" -ForegroundColor Green
        }
    } elseif ($SaveCredential) {
        [void](Save-SwHubServerCredential -Server $targetServer -Credential $Credential -Config $cfg)
    }

    return Connect-Swis -Hostname $targetServer -Credential $Credential
}
#endregion 01. CONFIGURATION, PER-SERVER VAULT & CONNECTION

#region 02. SHARED ADVANCED SWQL FILTER PARSER
function ConvertTo-SwqlFilterClause {
    <#
    .SYNOPSIS
        Turns a human-friendly search expression into a safe, parameterized SWQL clause.
        Supports:
          - Boolean OR / AND / NOT: "%node-01% AND node-%03 OR %ode-123"
          - Starts-with / Ends-with: "^r1-" or "r1-%", "-agg$" or "%-agg"
          - SQL/SWQL character ranges: "node-11[0-9]" or "sw-[a-c][0-9]%"
          - Plain text (auto-wraps in %...% unless %, _, ^, or $ is supplied)
    #>
    param(
        [Parameter(Mandatory)] [string[]]$Columns,
        [Parameter(Mandatory)] [string]$Expression,
        [Parameter(Mandatory)] [hashtable]$Parameters,
        [string]$ParamPrefix = "f"
    )

    $expr = $Expression.Trim()
    if ([string]::IsNullOrWhiteSpace($expr)) { return $null }

    $orGroups = [regex]::Split($expr, '\s+OR\s+', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
    $orClauses = [System.Collections.Generic.List[string]]::new()
    $pIdx = 0

    foreach ($orGroup in $orGroups) {
        $grpText = $orGroup.Trim()
        if ([string]::IsNullOrWhiteSpace($grpText)) { continue }

        $andTerms = [regex]::Split($grpText, '\s+AND\s+', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
        $andClauses = [System.Collections.Generic.List[string]]::new()

        foreach ($rawTerm in $andTerms) {
            $term = $rawTerm.Trim()
            if ([string]::IsNullOrWhiteSpace($term)) { continue }

            $isNegated = $false
            if ($term -match '^(?i)NOT\s+(.+)$') {
                $isNegated = $true
                $term = $Matches[1].Trim()
            }
            if ([string]::IsNullOrWhiteSpace($term)) { continue }

            # Convert optional ^ (starts with) and $ (ends with) anchors into SWQL LIKE wildcards
            $startsAnchored = $term.StartsWith('^')
            $endsAnchored   = $term.EndsWith('$')
            if ($startsAnchored) { $term = $term.Substring(1) }
            if ($endsAnchored)   { $term = $term.Substring(0, $term.Length - 1) }

            # Convert * wildcards to % for people whose fingers still live in PowerShell/bash
            $term = $term.Replace('*', '%')

            if ($startsAnchored -and $endsAnchored) {
                $pattern = $term
            } elseif ($startsAnchored) {
                $pattern = "$term%"
            } elseif ($endsAnchored) {
                $pattern = "%$term"
            } elseif ($term -match '[%_]') {
                $pattern = $term
            } else {
                # Auto-contains (also makes "node-11[0-9]" match anywhere in the caption)
                $pattern = "%$term%"
            }

            $pName = "${ParamPrefix}_${pIdx}"
            $pIdx++
            $Parameters[$pName] = $pattern

            if ($Columns.Count -eq 1) {
                $op = if ($isNegated) { "NOT LIKE" } else { "LIKE" }
                $andClauses.Add("$($Columns[0]) $op @$pName")
            } else {
                $colChecks = $Columns | ForEach-Object { "$_ LIKE @$pName" }
                $joined = "(" + ($colChecks -join " OR ") + ")"
                if ($isNegated) { $andClauses.Add("(NOT $joined)") } else { $andClauses.Add($joined) }
            }
        }

        if ($andClauses.Count -gt 0) {
            $orClauses.Add("(" + ($andClauses -join " AND ") + ")")
        }
    }

    if ($orClauses.Count -eq 0) { return $null }
    return "(" + ($orClauses -join " OR ") + ")"
}
#endregion 02. SHARED ADVANCED SWQL FILTER PARSER

#region 03. NODE TARGETING & LIVE LOOKUPS
function Get-SwHubTargetNodes {
    <#
    .SYNOPSIS
        Flexible SWQL node selector supporting Boolean expressions, ranges, and Node CPs.
        Defaults to Up SNMP nodes only (Status = 1) so discovery never chokes on Down nodes.
    #>
    param(
        [Parameter(Mandatory)] $Swis,
        [string]$CaptionLike,
        [string]$Vendor,
        [string]$ModelLike,
        [string]$FirmwareLike,
        [hashtable]$CustomProperties,
        [switch]$IncludeNonUp
    )

    $where  = [System.Collections.Generic.List[string]]::new()
    $params = @{}

    $where.Add("N.ObjectSubType = 'SNMP'")
    if ($IncludeNonUp) {
        $where.Add("N.Status <> 9")
    } else {
        # Up nodes only (Status = 1) - no point SNMP-poking a router that is currently a brick.
        $where.Add("N.Status = 1")
    }

    if (-not [string]::IsNullOrWhiteSpace($CaptionLike)) {
        $c = ConvertTo-SwqlFilterClause -Columns @("N.Caption") -Expression $CaptionLike -Parameters $params -ParamPrefix "cap"
        if ($c) { $where.Add($c) }
    }
    if (-not [string]::IsNullOrWhiteSpace($Vendor)) {
        $c = ConvertTo-SwqlFilterClause -Columns @("N.Vendor") -Expression $Vendor -Parameters $params -ParamPrefix "vnd"
        if ($c) { $where.Add($c) }
    }
    if (-not [string]::IsNullOrWhiteSpace($ModelLike)) {
        $c = ConvertTo-SwqlFilterClause -Columns @("N.MachineType") -Expression $ModelLike -Parameters $params -ParamPrefix "mdl"
        if ($c) { $where.Add($c) }
    }
    if (-not [string]::IsNullOrWhiteSpace($FirmwareLike)) {
        $c = ConvertTo-SwqlFilterClause -Columns @("N.IOSVersion", "N.SysDescr") -Expression $FirmwareLike -Parameters $params -ParamPrefix "fw"
        if ($c) { $where.Add($c) }
    }

    if ($CustomProperties) {
        $i = 0
        foreach ($key in $CustomProperties.Keys) {
            if ($key -notmatch '^[A-Za-z0-9_]+$') { throw "Invalid Custom Property name: $key" }
            $pName = "cp_$i"
            $where.Add("N.CustomProperties.[$key] LIKE @$pName")
            $params[$pName] = $CustomProperties[$key]
            $i++
        }
    }

    $swql = @"
SELECT N.NodeID, N.Caption, N.IPAddress, N.Vendor, N.MachineType, N.IOSVersion, N.Status
FROM Orion.Nodes AS N
WHERE $($where -join ' AND ')
ORDER BY N.Caption
"@

    return @(Get-SwisData -SwisConnection $Swis -Query $swql -Parameters $params)
}

function Get-SwHubNodeLookups {
    <#
    .SYNOPSIS
        Returns live distinct Vendor and MachineType lists from Orion.Nodes for UI dropdowns.
    #>
    param([Parameter(Mandatory)] $Swis)

    $vendors = @(Get-SwisData -SwisConnection $Swis -Query @"
SELECT DISTINCT Vendor
FROM Orion.Nodes
WHERE Vendor IS NOT NULL AND Vendor <> ''
ORDER BY Vendor
"@)

    $machineTypes = @(Get-SwisData -SwisConnection $Swis -Query @"
SELECT DISTINCT MachineType
FROM Orion.Nodes
WHERE MachineType IS NOT NULL AND MachineType <> ''
ORDER BY MachineType
"@)

    return [PSCustomObject]@{
        Vendors      = @($vendors | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) })
        MachineTypes = @($machineTypes | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) })
    }
}
#endregion 03. NODE TARGETING & LIVE LOOKUPS

#region 04. DYNAMIC CUSTOM PROPERTY ENGINE (READ LAYER)
function Get-SwHubEntityCpMap {
    # Keeps entity-specific CP targets isolated so duplicate CP names across Nodes/Interfaces/Volumes never collide.
    return @{
        Interfaces = @{
            TargetEntity = "Orion.NPM.InterfacesCustomProperties"
            CpTable      = "InterfacesCustomProperties"
            OrionEntity  = "Orion.NPM.Interfaces"
        }
        Nodes = @{
            TargetEntity = "Orion.NodesCustomProperties"
            CpTable      = "NodesCustomProperties"
            OrionEntity  = "Orion.Nodes"
        }
        Volumes = @{
            TargetEntity = "Orion.VolumesCustomProperties"
            CpTable      = "VolumesCustomProperties"
            OrionEntity  = "Orion.Volumes"
        }
        Alerts = @{
            TargetEntity = "Orion.AlertConfigurationsCustomProperties"
            CpTable      = "AlertConfigurationsCustomProperties"
            OrionEntity  = "Orion.AlertConfigurations"
        }
    }
}

function Get-SwHubCustomProperties {
    <#
    .SYNOPSIS
        Dynamically reads live Custom Property definitions and configured dropdown values
        from Orion for a specific entity (Interfaces, Nodes, Volumes, Alerts).
    #>
    param(
        [Parameter(Mandatory)] $Swis,
        [ValidateSet('Interfaces', 'Nodes', 'Volumes', 'Alerts')]
        [string]$Entity = 'Interfaces'
    )

    $entityMap    = Get-SwHubEntityCpMap
    $targetEntity = $entityMap[$Entity].TargetEntity
    $cpTable      = $entityMap[$Entity].CpTable

    $defs = @()
    try {
        $defs = @(Get-SwisData -SwisConnection $Swis -Query @"
SELECT Field, DataType, Description, TargetEntity
FROM Orion.CustomProperty
WHERE TargetEntity = @target
ORDER BY Field
"@ -Parameters @{ target = $targetEntity })
    } catch {
        $defs = @(Get-SwisData -SwisConnection $Swis -Query @"
SELECT Field, DataType, Description
FROM Orion.CustomProperty
WHERE [Table] = @tbl
ORDER BY Field
"@ -Parameters @{ tbl = $cpTable })
    }

    $valsByField = @{}
    try {
        $vals = @(Get-SwisData -SwisConnection $Swis -Query @"
SELECT Field, Value
FROM Orion.CustomPropertyValues
WHERE [Table] = @tbl
ORDER BY Field, Value
"@ -Parameters @{ tbl = $cpTable })

        foreach ($v in $vals) {
            $f = [string]$v.Field
            if (-not $valsByField.ContainsKey($f)) {
                $valsByField[$f] = [System.Collections.Generic.List[string]]::new()
            }
            if ($null -ne $v.Value -and -not [string]::IsNullOrWhiteSpace([string]$v.Value)) {
                $valsByField[$f].Add([string]$v.Value)
            }
        }
    } catch {
        # Non-fatal
    }

    $results = [System.Collections.Generic.List[object]]::new()
    foreach ($d in $defs) {
        $fieldName     = [string]$d.Field
        $allowedValues = if ($valsByField.ContainsKey($fieldName)) { @($valsByField[$fieldName]) } else { @() }

        $results.Add([PSCustomObject]@{
            Entity        = $Entity
            TargetEntity  = $targetEntity
            Table         = $cpTable
            Field         = $fieldName
            DataType      = if ($d.DataType) { [string]$d.DataType } else { "nvarchar" }
            Description   = if ($d.Description) { [string]$d.Description } else { "" }
            IsRestricted  = ($allowedValues.Count -gt 0)
            AllowedValues = $allowedValues
        })
    }

    return @($results)
}

function Get-SwHubCustomPropertyValues {
    <#
    .SYNOPSIS
        Returns a deduplicated list of configured dropdown values AND live distinct values
        currently assigned in Orion for a specific entity CP field.
    #>
    param(
        [Parameter(Mandatory)] $Swis,
        [ValidateSet('Interfaces', 'Nodes', 'Volumes')]
        [string]$Entity = 'Interfaces',
        [Parameter(Mandatory)] [string]$Field,
        [int]$MaxLiveValues = 500
    )

    if ($Field -notmatch '^[A-Za-z0-9_]+$') {
        throw "Invalid Custom Property field name: $Field"
    }

    $entityMap   = Get-SwHubEntityCpMap
    $cpTable     = $entityMap[$Entity].CpTable
    $orionEntity = $entityMap[$Entity].OrionEntity
    $safeMax     = [Math]::Max(1, [Math]::Min($MaxLiveValues, 2000))

    $configured = @()
    try {
        $configured = @(Get-SwisData -SwisConnection $Swis -Query @"
SELECT Value
FROM Orion.CustomPropertyValues
WHERE [Table] = @tbl AND Field = @fld
ORDER BY Value
"@ -Parameters @{ tbl = $cpTable; fld = $Field })
    } catch { }

    $live = @(Get-SwisData -SwisConnection $Swis -Query @"
SELECT DISTINCT TOP $safeMax E.CustomProperties.[$Field] AS Val
FROM $orionEntity AS E
WHERE E.CustomProperties.[$Field] IS NOT NULL
ORDER BY E.CustomProperties.[$Field]
"@)

    $merged = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($c in $configured) {
        $s = [string]$c
        if (-not [string]::IsNullOrWhiteSpace($s)) { [void]$merged.Add($s.Trim()) }
    }
    foreach ($l in $live) {
        $s = [string]$l
        if (-not [string]::IsNullOrWhiteSpace($s)) { [void]$merged.Add($s.Trim()) }
    }

    $sorted = @($merged | Sort-Object)
    return [PSCustomObject]@{
        Entity            = $Entity
        Field             = $Field
        ConfiguredCount   = $configured.Count
        LiveDistinctCount = $live.Count
        Values            = $sorted
    }
}
#endregion 04. DYNAMIC CUSTOM PROPERTY ENGINE (READ LAYER)

#region 05. LOGGING
function Write-SwHubLog {
    # Captain's Log, Stardate... whatever today is. Writes to disk and color-codes the console.
    param(
        [string]$ModuleName,
        [string]$Message,
        [ValidateSet('INFO','WARN','ERROR','SUCCESS')] [string]$Level = 'INFO',
        [switch]$SuppressConsole
    )
    $logDir = Join-Path $PSScriptRoot "..\logs"
    if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
    $logFile = Join-Path $logDir ("{0}_{1:yyyy-MM-dd}.log" -f $ModuleName, (Get-Date))
    $line = "[{0:yyyy-MM-dd HH:mm:ss}] [{1}] {2}" -f (Get-Date), $Level, $Message
    Add-Content -Path $logFile -Value $line

    if (-not $SuppressConsole) {
        $color = switch ($Level) { 'SUCCESS' {'Green'} 'WARN' {'Yellow'} 'ERROR' {'Red'} default {'Gray'} }
        Write-Host $line -ForegroundColor $color
    }
}
#endregion 05. LOGGING

Export-ModuleMember -Function Get-SwHubConfig, Get-SwHubServerVaultPath, Get-SwHubServerAuthMap, Save-SwHubServerAuthType, Save-SwHubServerCredential, Connect-SwHub, ConvertTo-SwqlFilterClause, Get-SwHubTargetNodes, Get-SwHubNodeLookups, Get-SwHubCustomProperties, Get-SwHubCustomPropertyValues, Write-SwHubLog
