#HUB_META_NAME: Volume Explorer & Audit
#HUB_META_CATEGORY: Volumes
#HUB_META_VERSION: 1.0.0
#HUB_META_DESC: Monitored volume explorer with capacity telemetry, audit presets for stale/orphaned mounts, Volume Custom Property filters, polling-aware history graphs, and Dry-Run cleanup.
#HUB_META_REQUIRES: AllowNodeManagement
#HUB_META_AUTHOR: wluther
#HUB_META_THWACK: https://thwack.solarwinds.com/members/wluther
#HUB_META_GITHUB: https://github.com/meowarfmoo/SW-Hub
#HUB_META_UPDATED: 2026-12-28
#HUB_META_CREDITS: Conceived by wluther; co-piloted with G3-M1N1.

# ==============================================================================
# modules/Volumes/Search-Volumes.ps1
# "We're gonna need a bigger disk... or at least stop monitoring ghost LUNs."
# Queries Orion.Volumes + capacity telemetry + VolumesCustomProperties,
# flags stale/orphaned mounts, and handles Dry-Run-first volume cleanup.
# ==============================================================================

#region 01. PARAMETERS & INITIALIZATION
[CmdletBinding()]
param(
    [ValidateSet('Search', 'PreviewDelete')]
    [string]$Action = 'Search',

    # Search & Audit Filters
    [string]$NodeCaptionLike,
    [string]$VolumeCaptionLike,
    [string]$Vendor,
    [ValidateSet('', 'StorageOnly', 'Fixed Disk', 'Mount Point', 'Network Disk', 'NonDisk')]
    [string]$VolumeTypeFilter = '',
    [ValidateSet('', 'Up', 'Down', 'Warning', 'Critical', 'Unknown', 'Unmanaged', 'Other')]
    [string]$StatusFilter = '',
    [ValidateSet('', 'AnyIssue', 'Orphaned', 'Unresponsive', 'StaleSync', 'WarningCap', 'CriticalCap', 'ZeroSize')]
    [string]$AuditPreset = '',
    [double]$MinPercentUsed = -1,
    [int]$StaleMinutes = 1440,
    [object[]]$CpFilters,         # Array of @{ Field = '...'; Operator = 'LIKE|EQ|BLANK|NOT_BLANK'; Value = '...' }
    [string[]]$IncludeCpFields,   # Which Volume CP columns to return in results
    [int]$MaxRows = 250,

    # Cleanup / Removal Action Parameters (Dry-Run unless -Commit is explicitly passed)
    [int[]]$VolumeIds,
    [switch]$Commit,

    # Standard SW-Hub Connection & Output Switches
    [ValidateSet('Auto', 'Local', 'Remote')] [string]$Mode,
    $SwisConnection,
    [switch]$AsJson,
    [switch]$PassThru
)

Import-Module "$PSScriptRoot\..\..\core\SwHub.Core.psm1" -Force
$modName       = "Search-Volumes"
$quietMode     = [bool]($AsJson -or $PassThru)
$safeMax       = [Math]::Max(1, [Math]::Min($MaxRows, 2000))
$safeStaleMins = [Math]::Max(15, [Math]::Min($StaleMinutes, 525600))

if ($SwisConnection) {
    $swis = $SwisConnection
} else {
    $connectParams = @{ NonInteractive = $quietMode }
    if ($Mode) { $connectParams.Mode = $Mode }
    $swis = Connect-SwHub @connectParams
}

$toNum = {
    param($v)
    if ($null -eq $v -or $v -is [System.DBNull]) { return $null }
    return [double]$v
}

$getAuditInfo = {
    param($row, [int]$staleCutoffMins)

    $flags      = [System.Collections.Generic.List[string]]::new()
    $volType    = if ($row.VolumeType) { [string]$row.VolumeType } else { "" }
    $resp       = if ($row.VolumeResponding) { ([string]$row.VolumeResponding).Trim().ToUpperInvariant() } else { "" }
    $statusCode = if ($null -ne $row.StatusCode -and $row.StatusCode -isnot [System.DBNull]) { [int]$row.StatusCode } else { 0 }
    $nodeStatus = if ($null -ne $row.NodeStatus -and $row.NodeStatus -isnot [System.DBNull]) { [int]$row.NodeStatus } else { 0 }
    $vSize      = & $toNum $row.VolumeSize
    $vPct       = & $toNum $row.VolumePercentUsed

    $syncAgeMin = $null
    $lastSyncIso = ""
    if ($null -ne $row.LastSync -and $row.LastSync -isnot [System.DBNull]) {
        $dtUtc = [datetime]::SpecifyKind([datetime]$row.LastSync, [DateTimeKind]::Utc)
        $syncAgeMin = [math]::Round(([datetime]::UtcNow - $dtUtc).TotalMinutes, 1)
        $lastSyncIso = $dtUtc.ToString("yyyy-MM-ddTHH:mm:ssZ")
    }

    $isNonDisk = ($volType -in @('Compact Disc', 'RAM', 'Virtual Memory'))
    $hasSize   = ($null -ne $vSize -and $vSize -gt 0)

    if ($hasSize -and $null -ne $vPct) {
        if ($vPct -ge 90) { $flags.Add("CRITICAL_CAP") }
        elseif ($vPct -ge 80) { $flags.Add("WARN_CAP") }
    }

    if ($resp -eq 'N') {
        $flags.Add("NOT_RESPONDING")
    }

    if ($statusCode -ne 9 -and ($null -eq $syncAgeMin -or $syncAgeMin -ge $staleCutoffMins)) {
        $flags.Add("STALE_SYNC")
    }

    if (-not $isNonDisk -and (-not $hasSize)) {
        $flags.Add("ZERO_SIZE")
    }

    if ($nodeStatus -eq 1 -and ($resp -eq 'N' -or $statusCode -in @(0, 2) -or ($null -ne $syncAgeMin -and $syncAgeMin -ge $staleCutoffMins))) {
        $flags.Add("ORPHANED")
    }

    return [PSCustomObject]@{
        Flags          = @($flags)
        SyncAgeMinutes = $syncAgeMin
        LastSyncUtc    = $lastSyncIso
    }
}
#endregion 01. PARAMETERS & INITIALIZATION

#region 02. ACTION: DRY-RUN PREVIEW / COMMIT VOLUME REMOVAL
if ($Action -eq 'PreviewDelete') {
    $cleanIds = @($VolumeIds | ForEach-Object { [int]$_ } | Where-Object { $_ -gt 0 } | Select-Object -Unique | Select-Object -First 200)
    if ($cleanIds.Count -eq 0) {
        throw "No valid VolumeID values supplied for $Action."
    }

    $idCsv = ($cleanIds -join ",")
    $targetSwql = @"
SELECT
    V.VolumeID,
    V.NodeID,
    N.Caption AS [Node],
    N.IPAddress AS [IPAddress],
    N.Status AS [NodeStatus],
    V.Caption AS [Caption],
    V.VolumeType,
    V.Status AS [StatusCode],
    V.StatusDescription AS [StatusText],
    V.VolumeSize,
    V.VolumePercentUsed,
    V.VolumeResponding,
    V.LastSync,
    V.Uri
FROM Orion.Volumes AS V
INNER JOIN Orion.Nodes AS N ON V.NodeID = N.NodeID
WHERE V.VolumeID IN ($idCsv)
ORDER BY N.Caption, V.Caption
"@

    $targets = @(Get-SwisData -SwisConnection $swis -Query $targetSwql)
    $opMode  = if ($Commit) { "COMMIT" } else { "DRY-RUN" }
    $outRows = [System.Collections.Generic.List[object]]::new()

    $removedCount = 0
    $failedCount  = 0

    foreach ($t in $targets) {
        $audit = & $getAuditInfo $t $safeStaleMins
        $rowStatus = "DRY-RUN"
        $detailMsg = "Ready for removal (Dry-Run preview; no Orion objects modified)."

        if ($Commit) {
            try {
                if ([string]::IsNullOrWhiteSpace([string]$t.Uri)) {
                    throw "Missing SWIS Uri for VolumeID $($t.VolumeID)."
                }
                Remove-SwisObject -SwisConnection $swis -Uri ([string]$t.Uri)
                $rowStatus = "REMOVED"
                $detailMsg = "Removed from Orion.Volumes."
                $removedCount++
                Write-SwHubLog -ModuleName $modName -Level SUCCESS -SuppressConsole:$quietMode -Message "Removed VolumeID=$($t.VolumeID) [$($t.Node) :: $($t.Caption)] ($($t.Uri))."
            } catch {
                $rowStatus = "FAILED"
                $detailMsg = $_.Exception.Message
                $failedCount++
                Write-SwHubLog -ModuleName $modName -Level ERROR -SuppressConsole:$quietMode -Message "Failed removing VolumeID=$($t.VolumeID) [$($t.Node) :: $($t.Caption)]: $detailMsg"
            }
        }

        $vSize = & $toNum $t.VolumeSize
        $vPct  = & $toNum $t.VolumePercentUsed

        $outRows.Add([PSCustomObject]@{
            VolumeID         = [int]$t.VolumeID
            NodeID           = [int]$t.NodeID
            Node             = [string]$t.Node
            IPAddress        = [string]$t.IPAddress
            Caption          = [string]$t.Caption
            VolumeType       = if ($t.VolumeType) { [string]$t.VolumeType } else { "" }
            OrionStatus      = if ($t.StatusText) { [string]$t.StatusText } else { [string]$t.StatusCode }
            VolumeResponding = if ($t.VolumeResponding) { [string]$t.VolumeResponding } else { "" }
            VolumeSize       = if ($null -ne $vSize) { $vSize } else { 0 }
            VolumePercentUsed= if ($null -ne $vPct) { [math]::Round($vPct, 1) } else { $null }
            LastSyncUtc      = $audit.LastSyncUtc
            SyncAgeMinutes   = $audit.SyncAgeMinutes
            AuditFlags       = @($audit.Flags)
            Uri              = [string]$t.Uri
            ActionStatus     = $rowStatus
            Message          = $detailMsg
        })
    }

    if (-not $Commit) {
        Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "Dry-Run removal preview prepared for $($outRows.Count) volume(s)."
    }

    $delPayload = [PSCustomObject]@{
        Action       = $Action
        Mode         = $opMode
        Requested    = $cleanIds.Count
        Matched      = $outRows.Count
        RemovedCount = $removedCount
        FailedCount  = $failedCount
        Results      = @($outRows)
    }

    if ($PassThru) {
        return $delPayload
    } elseif ($AsJson) {
        return ($delPayload | ConvertTo-Json -Depth 6)
    } else {
        $outRows | Select-Object ActionStatus, Node, Caption, VolumeType, VolumeResponding, SyncAgeMinutes | Format-Table -AutoSize
        return
    }
}
#endregion 02. ACTION: DRY-RUN PREVIEW / COMMIT VOLUME REMOVAL

#region 03. LIVE VOLUME CP SCHEMA VALIDATION
$schemaList   = @(Get-SwHubCustomProperties -Swis $swis -Entity 'Volumes')
$schemaByName = @{}
foreach ($cp in $schemaList) {
    $schemaByName[$cp.Field.ToLowerInvariant()] = $cp
}

$selectedCpFields = [System.Collections.Generic.List[string]]::new()
$selectedSet      = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)

foreach ($reqField in @($IncludeCpFields)) {
    if ([string]::IsNullOrWhiteSpace($reqField)) { continue }
    $key = $reqField.Trim().ToLowerInvariant()
    if ($schemaByName.ContainsKey($key)) {
        $canonical = $schemaByName[$key].Field
        if ($selectedSet.Add($canonical)) { $selectedCpFields.Add($canonical) }
    }
}

foreach ($f in @($CpFilters)) {
    if ($null -eq $f -or [string]::IsNullOrWhiteSpace($f.Field)) { continue }
    $key = ([string]$f.Field).Trim().ToLowerInvariant()
    if ($schemaByName.ContainsKey($key)) {
        $canonical = $schemaByName[$key].Field
        if ($selectedSet.Add($canonical)) { $selectedCpFields.Add($canonical) }
    }
}
#endregion 03. LIVE VOLUME CP SCHEMA VALIDATION

#region 04. DYNAMIC SWQL BUILDER
$selectCols = [System.Collections.Generic.List[string]]::new()
$selectCols.Add("V.VolumeID")
$selectCols.Add("V.NodeID")
$selectCols.Add("V.VolumeIndex")
$selectCols.Add("N.Caption AS [Node]")
$selectCols.Add("N.IPAddress AS [IPAddress]")
$selectCols.Add("N.Vendor AS [Vendor]")
$selectCols.Add("N.Status AS [NodeStatus]")
$selectCols.Add("N.StatusDescription AS [NodeStatusText]")
$selectCols.Add("V.Caption AS [Caption]")
$selectCols.Add("V.VolumeDescription AS [VolumeDescription]")
$selectCols.Add("V.VolumeType AS [VolumeType]")
$selectCols.Add("V.Status AS [StatusCode]")
$selectCols.Add("V.StatusDescription AS [StatusText]")
$selectCols.Add("V.VolumeSize AS [VolumeSize]")
$selectCols.Add("V.VolumeSpaceUsed AS [VolumeSpaceUsed]")
$selectCols.Add("V.VolumeSpaceAvailable AS [VolumeSpaceAvailable]")
$selectCols.Add("V.VolumePercentUsed AS [VolumePercentUsed]")
$selectCols.Add("V.VolumeResponding AS [VolumeResponding]")
$selectCols.Add("V.LastSync AS [LastSync]")
$selectCols.Add("V.PollInterval AS [PollInterval]")
$selectCols.Add("V.StatCollection AS [StatCollection]")
$selectCols.Add("V.Uri AS [Uri]")

foreach ($cpField in $selectedCpFields) {
    $selectCols.Add("V.CustomProperties.[$cpField] AS [CP_$cpField]")
}

$where  = [System.Collections.Generic.List[string]]::new()
$params = @{}

if (-not [string]::IsNullOrWhiteSpace($NodeCaptionLike)) {
    $c = ConvertTo-SwqlFilterClause -Columns @("N.Caption") -Expression $NodeCaptionLike -Parameters $params -ParamPrefix "ncap"
    if ($c) { $where.Add($c) }
}

if (-not [string]::IsNullOrWhiteSpace($VolumeCaptionLike)) {
    $c = ConvertTo-SwqlFilterClause -Columns @("V.Caption", "V.VolumeDescription") -Expression $VolumeCaptionLike -Parameters $params -ParamPrefix "vcap"
    if ($c) { $where.Add($c) }
}

if (-not [string]::IsNullOrWhiteSpace($Vendor)) {
    $c = ConvertTo-SwqlFilterClause -Columns @("N.Vendor") -Expression $Vendor -Parameters $params -ParamPrefix "vnd"
    if ($c) { $where.Add($c) }
}

switch ($VolumeTypeFilter) {
    'StorageOnly'  { $where.Add("V.VolumeType IN ('Fixed Disk', 'Mount Point', 'Network Disk', 'Flash')") }
    'Fixed Disk'   { $where.Add("V.VolumeType = 'Fixed Disk'") }
    'Mount Point'  { $where.Add("V.VolumeType = 'Mount Point'") }
    'Network Disk' { $where.Add("V.VolumeType = 'Network Disk'") }
    'NonDisk'      { $where.Add("V.VolumeType IN ('RAM', 'Virtual Memory', 'Compact Disc', 'Other')") }
}

switch ($StatusFilter) {
    'Up'        { $where.Add("V.Status = 1") }
    'Down'      { $where.Add("V.Status = 2") }
    'Warning'   { $where.Add("V.Status = 3") }
    'Critical'  { $where.Add("V.Status = 14") }
    'Unknown'   { $where.Add("V.Status = 0") }
    'Unmanaged' { $where.Add("V.Status = 9") }
    'Other'     { $where.Add("V.Status NOT IN (0, 1, 2, 3, 9, 14)") }
}

if ($MinPercentUsed -ge 0) {
    $where.Add("(V.VolumeSize > 0 AND V.VolumePercentUsed >= @minpct)")
    $params["minpct"] = [double]$MinPercentUsed
}

switch ($AuditPreset) {
    'Orphaned' {
        $where.Add("(N.Status = 1 AND (V.VolumeResponding = 'N' OR V.Status IN (0, 2) OR V.LastSync IS NULL OR V.LastSync < ADDMINUTE(-$safeStaleMins, GETUTCDATE())))")
    }
    'Unresponsive' {
        $where.Add("(V.VolumeResponding = 'N' OR V.Status IN (0, 2))")
    }
    'StaleSync' {
        $where.Add("(V.Status <> 9 AND (V.LastSync IS NULL OR V.LastSync < ADDMINUTE(-$safeStaleMins, GETUTCDATE())))")
    }
    'WarningCap' {
        $where.Add("(V.VolumeSize > 0 AND V.VolumePercentUsed >= 80 AND V.VolumePercentUsed < 90)")
    }
    'CriticalCap' {
        $where.Add("(V.VolumeSize > 0 AND V.VolumePercentUsed >= 90)")
    }
    'ZeroSize' {
        $where.Add("((V.VolumeSize IS NULL OR V.VolumeSize <= 0) AND (V.VolumeType IS NULL OR V.VolumeType NOT IN ('Compact Disc', 'RAM', 'Virtual Memory')))")
    }
    'AnyIssue' {
        $where.Add("((V.VolumeSize > 0 AND V.VolumePercentUsed >= 80) OR V.VolumeResponding = 'N' OR V.Status IN (0, 2, 3, 14) OR (V.Status <> 9 AND (V.LastSync IS NULL OR V.LastSync < ADDMINUTE(-$safeStaleMins, GETUTCDATE()))) OR ((V.VolumeSize IS NULL OR V.VolumeSize <= 0) AND (V.VolumeType IS NULL OR V.VolumeType NOT IN ('Compact Disc', 'RAM', 'Virtual Memory'))))")
    }
}

$cpIdx = 0
foreach ($f in @($CpFilters)) {
    if ($null -eq $f -or [string]::IsNullOrWhiteSpace($f.Field)) { continue }
    $lookupKey = ([string]$f.Field).Trim().ToLowerInvariant()
    if (-not $schemaByName.ContainsKey($lookupKey)) {
        throw "Unknown Volume Custom Property: '$($f.Field)'. Click Refresh CP Schema and try again."
    }

    $cpDef    = $schemaByName[$lookupKey]
    $col      = $cpDef.Field
    $dataType = $cpDef.DataType.ToLowerInvariant()
    $isString = ($dataType -match 'char|text|string')
    $op       = if ($f.Operator) { ([string]$f.Operator).Trim().ToUpperInvariant() } else { "LIKE" }
    $rawVal   = if ($null -ne $f.Value) { [string]$f.Value } else { "" }

    switch ($op) {
        'BLANK' {
            if ($isString) {
                $where.Add("(V.CustomProperties.[$col] IS NULL OR V.CustomProperties.[$col] = '')")
            } else {
                $where.Add("V.CustomProperties.[$col] IS NULL")
            }
        }
        'NOT_BLANK' {
            if ($isString) {
                $where.Add("(V.CustomProperties.[$col] IS NOT NULL AND V.CustomProperties.[$col] <> '')")
            } else {
                $where.Add("V.CustomProperties.[$col] IS NOT NULL")
            }
        }
        'EQ' {
            $pName = "cpf_$cpIdx"
            if ($isString) {
                $where.Add("V.CustomProperties.[$col] = @$pName")
                $params[$pName] = $rawVal.Trim()
            } else {
                $where.Add("TOSTRING(V.CustomProperties.[$col]) = @$pName")
                $params[$pName] = $rawVal.Trim()
            }
            $cpIdx++
        }
        default {
            $pName = "cpf_$cpIdx"
            $likeVal = $rawVal.Trim()
            if ($likeVal -notmatch '[%_]') { $likeVal = "%$likeVal%" }
            if ($isString) {
                $where.Add("V.CustomProperties.[$col] LIKE @$pName")
            } else {
                $where.Add("TOSTRING(V.CustomProperties.[$col]) LIKE @$pName")
            }
            $params[$pName] = $likeVal
            $cpIdx++
        }
    }
}

$whereSql = if ($where.Count -gt 0) { "WHERE " + ($where -join " AND ") } else { "" }

$swql = @"
SELECT TOP $safeMax
    $($selectCols -join ",`n    ")
FROM Orion.Volumes AS V
INNER JOIN Orion.Nodes AS N ON V.NodeID = N.NodeID
$whereSql
ORDER BY N.Caption, V.Caption
"@
#endregion 04. DYNAMIC SWQL BUILDER

#region 05. EXECUTE & FORMAT OUTPUT
$rawRows = @(Get-SwisData -SwisConnection $swis -Query $swql -Parameters $params)

$formatted = [System.Collections.Generic.List[object]]::new()
$issueSummary = [ordered]@{
    CriticalCap   = 0
    WarningCap    = 0
    Unresponsive  = 0
    StaleSync     = 0
    Orphaned      = 0
    ZeroSize      = 0
}

foreach ($r in $rawRows) {
    $cpBag = [ordered]@{}
    foreach ($cpField in $selectedCpFields) {
        $propName = "CP_$cpField"
        $val = $r.$propName
        $cpBag[$cpField] = if ($null -eq $val) { "" } else { [string]$val }
    }

    $vSize = & $toNum $r.VolumeSize
    $vUsed = & $toNum $r.VolumeSpaceUsed
    $vFree = & $toNum $r.VolumeSpaceAvailable
    $vPct  = & $toNum $r.VolumePercentUsed
    $audit = & $getAuditInfo $r $safeStaleMins

    if ($audit.Flags -contains "CRITICAL_CAP")   { $issueSummary.CriticalCap++ }
    if ($audit.Flags -contains "WARN_CAP")       { $issueSummary.WarningCap++ }
    if ($audit.Flags -contains "NOT_RESPONDING") { $issueSummary.Unresponsive++ }
    if ($audit.Flags -contains "STALE_SYNC")     { $issueSummary.StaleSync++ }
    if ($audit.Flags -contains "ORPHANED")       { $issueSummary.Orphaned++ }
    if ($audit.Flags -contains "ZERO_SIZE")      { $issueSummary.ZeroSize++ }

    $formatted.Add([PSCustomObject]@{
        VolumeID             = [int]$r.VolumeID
        NodeID               = [int]$r.NodeID
        VolumeIndex          = if ($null -ne $r.VolumeIndex -and $r.VolumeIndex -isnot [System.DBNull]) { [int]$r.VolumeIndex } else { 0 }
        Node                 = [string]$r.Node
        IPAddress            = [string]$r.IPAddress
        Vendor               = if ($r.Vendor) { [string]$r.Vendor } else { "" }
        NodeStatus           = if ($null -ne $r.NodeStatus -and $r.NodeStatus -isnot [System.DBNull]) { [int]$r.NodeStatus } else { 0 }
        NodeStatusText       = if ($r.NodeStatusText) { [string]$r.NodeStatusText } else { "" }
        Caption              = [string]$r.Caption
        VolumeDescription    = if ($r.VolumeDescription) { [string]$r.VolumeDescription } else { "" }
        VolumeType           = if ($r.VolumeType) { [string]$r.VolumeType } else { "" }
        StatusCode           = if ($null -ne $r.StatusCode -and $r.StatusCode -isnot [System.DBNull]) { [int]$r.StatusCode } else { 0 }
        StatusText           = if ($r.StatusText) { [string]$r.StatusText } else { "" }
        VolumeSize           = if ($null -ne $vSize) { $vSize } else { 0 }
        VolumeSpaceUsed      = if ($null -ne $vUsed) { $vUsed } else { 0 }
        VolumeSpaceAvailable = if ($null -ne $vFree) { $vFree } else { 0 }
        VolumePercentUsed    = if ($null -ne $vPct) { [math]::Round($vPct, 1) } else { $null }
        VolumeResponding     = if ($r.VolumeResponding) { [string]$r.VolumeResponding } else { "" }
        LastSyncUtc          = $audit.LastSyncUtc
        SyncAgeMinutes       = $audit.SyncAgeMinutes
        PollInterval         = if ($null -ne $r.PollInterval -and [int]$r.PollInterval -gt 0) { [int]$r.PollInterval } else { 120 }
        StatCollection       = if ($null -ne $r.StatCollection -and [int]$r.StatCollection -gt 0) { [int]$r.StatCollection } else { 15 }
        AuditFlags           = @($audit.Flags)
        Uri                  = if ($r.Uri) { [string]$r.Uri } else { "" }
        CustomProps          = $cpBag
    })
}

Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "Returned $($formatted.Count) monitored volume(s) (limit $safeMax, preset='$AuditPreset') with $($selectedCpFields.Count) CP column(s)."

$payload = [PSCustomObject]@{
    Count            = $formatted.Count
    MaxRows          = $safeMax
    StaleMinutes     = $safeStaleMins
    IncludedCpFields = @($selectedCpFields)
    IssueSummary     = $issueSummary
    Results          = @($formatted)
}

if ($PassThru) {
    return $payload
} elseif ($AsJson) {
    return ($payload | ConvertTo-Json -Depth 6)
} elseif ($formatted.Count -gt 0) {
    $formatted | Select-Object Node, Caption, VolumeType, StatusText, VolumePercentUsed, VolumeResponding, SyncAgeMinutes | Format-Table -AutoSize
}
#endregion 05. EXECUTE & FORMAT OUTPUT