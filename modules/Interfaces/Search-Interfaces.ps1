#HUB_META_NAME: Interface Explorer & Graphs
#HUB_META_CATEGORY: Interfaces
#HUB_META_VERSION: 1.3.0
#HUB_META_DESC: Monitored interface explorer with live telemetry columns, collapsible Interface Custom Property filters, polling-aware graphing, inline/bulk StatCollection tuning, and Discovery handoff.
#HUB_META_REQUIRES: AllowNodeManagement
#HUB_META_AUTHOR: wluther
#HUB_META_THWACK: https://thwack.solarwinds.com/members/wluther
#HUB_META_GITHUB: https://github.com/meowarfmoo/SW-Hub
#HUB_META_UPDATED: 2026-12-28
#HUB_META_CREDITS: Conceived by wluther; co-piloted with G3-M1N1.

# ==============================================================================
# modules/Interfaces/Search-Interfaces.ps1
# "These ARE the interfaces you're looking for."
# Dynamically queries Orion.NPM.Interfaces + live telemetry + InterfacesCustomProperties,
# and supports Dry-Run-first StatCollection polling interval updates.
# ==============================================================================

#region 01. PARAMETERS & INITIALIZATION
[CmdletBinding()]
param(
    [ValidateSet('Search', 'SetStatCollection')]
    [string]$Action = 'Search',

    # Search Filters
    [string]$NodeCaptionLike,
    [string]$InterfaceCaptionLike,
    [string]$Vendor,
    [ValidateSet('', 'Up', 'Down', 'Unmanaged', 'Other')]
    [string]$StatusFilter = '',
    [double]$MinLiveBps = 0,      # Optional: hide idle interfaces where live Inbps & Outbps are below threshold
    [object[]]$CpFilters,         # Array of @{ Field = 'Area'; Operator = 'LIKE|EQ|BLANK|NOT_BLANK'; Value = '...' }
    [string[]]$IncludeCpFields,   # Which Interface CP columns to return in results
    [int]$MaxRows = 250,

    # StatCollection Update Action (Dry-Run unless -Commit is explicitly passed)
    [int[]]$InterfaceIds,
    [int]$StatCollectionMinutes = 9,
    [switch]$Commit,

    # Standard SW-Hub Connection & Output Switches
    [ValidateSet('Auto', 'Local', 'Remote')] [string]$Mode,
    $SwisConnection,
    [switch]$AsJson,
    [switch]$PassThru
)

Import-Module "$PSScriptRoot\..\..\core\SwHub.Core.psm1" -Force
$modName   = "Search-Interfaces"
$quietMode = [bool]($AsJson -or $PassThru)
$safeMax   = [Math]::Max(1, [Math]::Min($MaxRows, 2000))

if ($SwisConnection) {
    $swis = $SwisConnection
} else {
    $connectParams = @{ NonInteractive = $quietMode }
    if ($Mode) { $connectParams.Mode = $Mode }
    $swis = Connect-SwHub @connectParams
}
#endregion 01. PARAMETERS & INITIALIZATION

#region 02. ACTION: DRY-RUN PREVIEW / COMMIT STATCOLLECTION UPDATE
if ($Action -eq 'SetStatCollection') {
    $cleanIds = @($InterfaceIds | ForEach-Object { [int]$_ } | Where-Object { $_ -gt 0 } | Select-Object -Unique | Select-Object -First 500)
    if ($cleanIds.Count -eq 0) {
        throw "No valid InterfaceID values supplied for SetStatCollection."
    }
    if ($StatCollectionMinutes -lt 1 -or $StatCollectionMinutes -gt 1440) {
        throw "StatCollectionMinutes must be between 1 and 1440 minutes."
    }

    $safeMins = [int]$StatCollectionMinutes
    $idCsv    = ($cleanIds -join ",")
    $targetSwql = @"
SELECT
    I.InterfaceID,
    I.NodeID,
    N.Caption AS [Node],
    N.IPAddress AS [IPAddress],
    I.Caption AS [Caption],
    I.Alias AS [Alias],
    I.StatCollection AS [StatCollection],
    I.Uri AS [Uri]
FROM Orion.NPM.Interfaces AS I
INNER JOIN Orion.Nodes AS N ON I.NodeID = N.NodeID
WHERE I.InterfaceID IN ($idCsv)
ORDER BY N.Caption, I.Caption
"@

    $targets      = @(Get-SwisData -SwisConnection $swis -Query $targetSwql)
    $opMode       = if ($Commit) { "COMMIT" } else { "DRY-RUN" }
    $outRows      = [System.Collections.Generic.List[object]]::new()
    $updatedCount = 0
    $failedCount  = 0

    foreach ($t in $targets) {
        $curMins   = if ($null -ne $t.StatCollection -and $t.StatCollection -isnot [System.DBNull]) { [int]$t.StatCollection } else { 9 }
        $rowStatus = "DRY-RUN"
        $detailMsg = "Would update StatCollection from ${curMins}m to ${safeMins}m (Dry-Run preview)."

        if ($Commit) {
            try {
                if ([string]::IsNullOrWhiteSpace([string]$t.Uri)) {
                    throw "Missing SWIS Uri for InterfaceID $($t.InterfaceID)."
                }
                Set-SwisObject -SwisConnection $swis -Uri ([string]$t.Uri) -Properties @{ StatCollection = $safeMins }
                $rowStatus = "UPDATED"
                $detailMsg = "Updated StatCollection from ${curMins}m to ${safeMins}m."
                $updatedCount++
                Write-SwHubLog -ModuleName $modName -Level SUCCESS -SuppressConsole:$quietMode -Message "Updated StatCollection=${safeMins}m on InterfaceID=$($t.InterfaceID) [$($t.Node) :: $($t.Caption)] (was ${curMins}m)."
            } catch {
                $rowStatus = "FAILED"
                $detailMsg = $_.Exception.Message
                $failedCount++
                Write-SwHubLog -ModuleName $modName -Level ERROR -SuppressConsole:$quietMode -Message "Failed updating StatCollection on InterfaceID=$($t.InterfaceID) [$($t.Node) :: $($t.Caption)]: $detailMsg"
            }
        }

        $outRows.Add([PSCustomObject]@{
            InterfaceID           = [int]$t.InterfaceID
            NodeID                = [int]$t.NodeID
            Node                  = [string]$t.Node
            IPAddress             = [string]$t.IPAddress
            Caption               = [string]$t.Caption
            CurrentStatCollection = $curMins
            NewStatCollection     = $safeMins
            Uri                   = [string]$t.Uri
            ActionStatus          = $rowStatus
            Message               = $detailMsg
        })
    }

    if (-not $Commit) {
        Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "Dry-Run StatCollection=${safeMins}m preview prepared for $($outRows.Count) interface(s)."
    }

    $statPayload = [PSCustomObject]@{
        Action                = $Action
        Mode                  = $opMode
        StatCollectionMinutes = $safeMins
        Requested             = $cleanIds.Count
        Matched               = $outRows.Count
        UpdatedCount          = $updatedCount
        FailedCount           = $failedCount
        Results               = @($outRows)
    }

    if ($PassThru) {
        return $statPayload
    } elseif ($AsJson) {
        return ($statPayload | ConvertTo-Json -Depth 6)
    } else {
        $outRows | Select-Object ActionStatus, Node, Caption, CurrentStatCollection, NewStatCollection, Message | Format-Table -AutoSize
        return
    }
}
#endregion 02. ACTION: DRY-RUN PREVIEW / COMMIT STATCOLLECTION UPDATE

#region 03. LIVE INTERFACE CP SCHEMA VALIDATION
$schemaList = @(Get-SwHubCustomProperties -Swis $swis -Entity 'Interfaces')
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
#endregion 03. LIVE INTERFACE CP SCHEMA VALIDATION

#region 04. DYNAMIC SWQL BUILDER
$selectCols = [System.Collections.Generic.List[string]]::new()
$selectCols.Add("I.InterfaceID")
$selectCols.Add("I.NodeID")
$selectCols.Add("N.Caption AS [Node]")
$selectCols.Add("N.IPAddress AS [IPAddress]")
$selectCols.Add("N.Vendor AS [Vendor]")
$selectCols.Add("I.InterfaceIndex AS [ifIndex]")
$selectCols.Add("I.Caption AS [Caption]")
$selectCols.Add("I.Alias AS [Alias]")
$selectCols.Add("I.TypeDescription AS [TypeDescription]")
$selectCols.Add("I.Status AS [StatusCode]")
$selectCols.Add("I.StatusDescription AS [StatusText]")
$selectCols.Add("I.InBandwidth AS [InBandwidth]")
$selectCols.Add("I.OutBandwidth AS [OutBandwidth]")
$selectCols.Add("I.StatCollection AS [StatCollection]")
$selectCols.Add("I.Inbps AS [Inbps]")
$selectCols.Add("I.Outbps AS [Outbps]")
$selectCols.Add("I.InPercentUtil AS [InPercentUtil]")
$selectCols.Add("I.OutPercentUtil AS [OutPercentUtil]")
$selectCols.Add("I.InErrorsThisHour AS [InErrorsThisHour]")
$selectCols.Add("I.OutErrorsThisHour AS [OutErrorsThisHour]")
$selectCols.Add("I.InErrorsToday AS [InErrorsToday]")
$selectCols.Add("I.OutErrorsToday AS [OutErrorsToday]")
$selectCols.Add("I.InDiscardsToday AS [InDiscardsToday]")
$selectCols.Add("I.OutDiscardsToday AS [OutDiscardsToday]")
$selectCols.Add("I.Uri AS [Uri]")

foreach ($cpField in $selectedCpFields) {
    $selectCols.Add("I.CustomProperties.[$cpField] AS [CP_$cpField]")
}

$where  = [System.Collections.Generic.List[string]]::new()
$params = @{}

if (-not [string]::IsNullOrWhiteSpace($NodeCaptionLike)) {
    $c = ConvertTo-SwqlFilterClause -Columns @("N.Caption") -Expression $NodeCaptionLike -Parameters $params -ParamPrefix "ncap"
    if ($c) { $where.Add($c) }
}

if (-not [string]::IsNullOrWhiteSpace($InterfaceCaptionLike)) {
    $c = ConvertTo-SwqlFilterClause -Columns @("I.Caption", "I.Alias") -Expression $InterfaceCaptionLike -Parameters $params -ParamPrefix "icap"
    if ($c) { $where.Add($c) }
}

if (-not [string]::IsNullOrWhiteSpace($Vendor)) {
    $c = ConvertTo-SwqlFilterClause -Columns @("N.Vendor") -Expression $Vendor -Parameters $params -ParamPrefix "vnd"
    if ($c) { $where.Add($c) }
}

switch ($StatusFilter) {
    'Up'        { $where.Add("I.Status = 1") }
    'Down'      { $where.Add("I.Status = 2") }
    'Unmanaged' { $where.Add("I.Status = 9") }
    'Other'     { $where.Add("I.Status NOT IN (1, 2, 9)") }
}

if ($MinLiveBps -gt 0) {
    $where.Add("(I.Inbps >= @minbps OR I.Outbps >= @minbps)")
    $params["minbps"] = [double]$MinLiveBps
}

$cpIdx = 0
foreach ($f in @($CpFilters)) {
    if ($null -eq $f -or [string]::IsNullOrWhiteSpace($f.Field)) { continue }
    $lookupKey = ([string]$f.Field).Trim().ToLowerInvariant()
    if (-not $schemaByName.ContainsKey($lookupKey)) {
        throw "Unknown Interface Custom Property: '$($f.Field)'. Click Refresh CP Schema and try again."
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
                $where.Add("(I.CustomProperties.[$col] IS NULL OR I.CustomProperties.[$col] = '')")
            } else {
                $where.Add("I.CustomProperties.[$col] IS NULL")
            }
        }
        'NOT_BLANK' {
            if ($isString) {
                $where.Add("(I.CustomProperties.[$col] IS NOT NULL AND I.CustomProperties.[$col] <> '')")
            } else {
                $where.Add("I.CustomProperties.[$col] IS NOT NULL")
            }
        }
        'EQ' {
            $pName = "cpf_$cpIdx"
            if ($isString) {
                $where.Add("I.CustomProperties.[$col] = @$pName")
                $params[$pName] = $rawVal.Trim()
            } else {
                $where.Add("TOSTRING(I.CustomProperties.[$col]) = @$pName")
                $params[$pName] = $rawVal.Trim()
            }
            $cpIdx++
        }
        default {
            $pName = "cpf_$cpIdx"
            $likeVal = $rawVal.Trim()
            if ($likeVal -notmatch '[%_]') { $likeVal = "%$likeVal%" }
            if ($isString) {
                $where.Add("I.CustomProperties.[$col] LIKE @$pName")
            } else {
                $where.Add("TOSTRING(I.CustomProperties.[$col]) LIKE @$pName")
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
FROM Orion.NPM.Interfaces AS I
INNER JOIN Orion.Nodes AS N ON I.NodeID = N.NodeID
$whereSql
ORDER BY N.Caption, I.Caption
"@
#endregion 04. DYNAMIC SWQL BUILDER

#region 05. EXECUTE & FORMAT OUTPUT
$rawRows = @(Get-SwisData -SwisConnection $swis -Query $swql -Parameters $params)

$toNum = {
    param($v)
    if ($null -eq $v -or $v -is [System.DBNull]) { return 0 }
    return [double]$v
}

$formatted = [System.Collections.Generic.List[object]]::new()
foreach ($r in $rawRows) {
    $cpBag = [ordered]@{}
    foreach ($cpField in $selectedCpFields) {
        $propName = "CP_$cpField"
        $val = $r.$propName
        $cpBag[$cpField] = if ($null -eq $val) { "" } else { [string]$val }
    }

    $errHr   = (& $toNum $r.InErrorsThisHour) + (& $toNum $r.OutErrorsThisHour)
    $errDay  = (& $toNum $r.InErrorsToday)    + (& $toNum $r.OutErrorsToday)
    $discDay = (& $toNum $r.InDiscardsToday)  + (& $toNum $r.OutDiscardsToday)

    $formatted.Add([PSCustomObject]@{
        InterfaceID     = [int]$r.InterfaceID
        NodeID          = [int]$r.NodeID
        Node            = [string]$r.Node
        IPAddress       = [string]$r.IPAddress
        Vendor          = [string]$r.Vendor
        ifIndex         = [int]$r.ifIndex
        Caption         = [string]$r.Caption
        Alias           = if ($r.Alias) { [string]$r.Alias } else { "" }
        TypeDescription = if ($r.TypeDescription) { [string]$r.TypeDescription } else { "" }
        StatusCode      = [int]$r.StatusCode
        StatusText      = if ($r.StatusText) { [string]$r.StatusText } else { "" }
        InBandwidth     = (& $toNum $r.InBandwidth)
        OutBandwidth    = (& $toNum $r.OutBandwidth)
        StatCollection  = if ($null -ne $r.StatCollection -and [int]$r.StatCollection -gt 0) { [int]$r.StatCollection } else { 9 }
        Inbps           = (& $toNum $r.Inbps)
        Outbps          = (& $toNum $r.Outbps)
        InPercentUtil   = (& $toNum $r.InPercentUtil)
        OutPercentUtil  = (& $toNum $r.OutPercentUtil)
        ErrorsThisHour  = [int]$errHr
        ErrorsToday     = [int]$errDay
        DiscardsToday   = [int]$discDay
        Uri             = if ($r.Uri) { [string]$r.Uri } else { "" }
        CustomProps     = $cpBag
    })
}

Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "Returned $($formatted.Count) monitored interface(s) (limit $safeMax, minLiveBps=$MinLiveBps) with $($selectedCpFields.Count) CP column(s)."

$payload = [PSCustomObject]@{
    Count            = $formatted.Count
    MaxRows          = $safeMax
    IncludedCpFields = @($selectedCpFields)
    Results          = @($formatted)
}

if ($PassThru) {
    return $payload
} elseif ($AsJson) {
    return ($payload | ConvertTo-Json -Depth 6)
} elseif ($formatted.Count -gt 0) {
    $formatted | Select-Object Node, Caption, StatusText, StatCollection, Inbps, Outbps, ErrorsToday | Format-Table -AutoSize
}
#endregion 05. EXECUTE & FORMAT OUTPUT