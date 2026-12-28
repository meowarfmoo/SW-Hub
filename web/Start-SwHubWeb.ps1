# ==============================================================================
# web/Start-SwHubWeb.ps1
# "I'm sorry, Dave. I'm afraid I can't let you use IIS for this."
# Zero-dependency PowerShell HTTP server for SW-Hub (M3A+ Graphing & Views).
# ==============================================================================

#region 01. PARAMETERS & BOOTSTRAP
[CmdletBinding()]
param(
    [int]$Port = 8085,
    [string]$BindHost = "localhost",
    [switch]$OpenBrowser
)

$ErrorActionPreference = "Stop"

$WebRoot          = $PSScriptRoot
$HubRoot          = (Resolve-Path (Join-Path $WebRoot "..")).Path
$AssetsRoot       = Join-Path $WebRoot "assets"
$ModulesRoot      = Join-Path $HubRoot "modules"
$LogsRoot         = Join-Path $HubRoot "logs"
$ViewArchivesRoot = Join-Path $HubRoot "exports\views"
$ConfigPath       = Join-Path $HubRoot "config\settings.json"
$CoreModule       = Join-Path $HubRoot "core\SwHub.Core.psm1"

Import-Module $CoreModule -Force
$script:HubConfig = Get-SwHubConfig -ConfigPath $ConfigPath

$script:Session = [ordered]@{
    OrionServer    = $script:HubConfig.OrionServer
    ConnectionMode = if ($script:HubConfig.ConnectionMode) { $script:HubConfig.ConnectionMode } else { "Auto" }
    Credential     = $null
    LastStatus     = "Untested"
    LastChecked    = $null
    ShutdownFlag   = $false
}

$script:MimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".svg"  = "image/svg+xml"
    ".png"  = "image/png"
    ".ico"  = "image/x-icon"
    ".txt"  = "text/plain; charset=utf-8"
    ".log"  = "text/plain; charset=utf-8"
    ".zip"  = "application/zip"
}
#endregion 01. PARAMETERS & BOOTSTRAP

#region 02. HTTP & SWIS CONNECTION HELPERS
function Send-JsonResponse {
    param(
        [Parameter(Mandatory)] $Response,
        [Parameter(Mandatory)] $Payload,
        [int]$StatusCode = 200
    )
    $json  = $Payload | ConvertTo-Json -Depth 6 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $Response.StatusCode      = $StatusCode
    $Response.ContentType     = "application/json; charset=utf-8"
    $Response.ContentLength64 = $bytes.Length
    $Response.Headers.Add("Cache-Control", "no-store")
    $Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $Response.OutputStream.Close()
}

function Send-StaticFile {
    param(
        [Parameter(Mandatory)] $Response,
        [Parameter(Mandatory)] [string]$FilePath,
        [string]$DownloadFileName
    )
    if (-not (Test-Path $FilePath -PathType Leaf)) {
        Send-JsonResponse -Response $Response -StatusCode 404 -Payload @{ ok = $false; error = "404 Not Found. These are not the files you are looking for." }
        return
    }
    $ext   = [System.IO.Path]::GetExtension($FilePath).ToLowerInvariant()
    $mime  = if ($script:MimeTypes.ContainsKey($ext)) { $script:MimeTypes[$ext] } else { "application/octet-stream" }
    $bytes = [System.IO.File]::ReadAllBytes($FilePath)

    $Response.StatusCode      = 200
    $Response.ContentType     = $mime
    $Response.ContentLength64 = $bytes.Length
    $Response.Headers.Add("Cache-Control", "no-cache")
    if ($DownloadFileName) {
        $Response.Headers.Add("Content-Disposition", "attachment; filename=`"$DownloadFileName`"")
    }
    $Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $Response.OutputStream.Close()
}

function Read-JsonBody {
    param([Parameter(Mandatory)] $Request)
    if (-not $Request.HasEntityBody) { return $null }
    $reader = New-Object System.IO.StreamReader($Request.InputStream, $Request.ContentEncoding)
    try {
        $raw = $reader.ReadToEnd()
        if ([string]::IsNullOrWhiteSpace($raw)) { return $null }
        return ($raw | ConvertFrom-Json)
    } finally {
        $reader.Dispose()
    }
}

function Get-SwHubActiveSwis {
    $targetServer = $script:Session.OrionServer
    $targetMode   = $script:Session.ConnectionMode
    $isOrionBox   = [bool](Get-Service -Name "SWInformationService" -ErrorAction SilentlyContinue)
    $effective    = if ($targetMode -eq "Auto") { if ($isOrionBox) { "Local" } else { "Remote" } } else { $targetMode }

    if ($targetServer -eq $script:HubConfig.OrionServer -or $effective -eq "Local") {
        $connArgs = @{
            ConfigPath     = $ConfigPath
            Mode           = $targetMode
            NonInteractive = $true
        }
        if ($script:Session.Credential) { $connArgs.Credential = $script:Session.Credential }
        $swis = Connect-SwHub @connArgs
    } else {
        Import-Module SwisPowerShell -ErrorAction Stop
        $cred = $script:Session.Credential
        if (-not $cred -and (Test-Path $script:HubConfig.CredentialPath)) {
            $cred = Import-Clixml -Path $script:HubConfig.CredentialPath
        }
        if (-not $cred) {
            throw "No vaulted or session credentials available for '$targetServer'. Enter credentials in the Connection modal."
        }
        $swis = Connect-Swis -Hostname $targetServer -Credential $cred
    }

    return [PSCustomObject]@{
        Swis          = $swis
        TargetServer  = $targetServer
        TargetMode    = $targetMode
        EffectiveMode = $effective
    }
}

function Get-SwHubModules {
    $found = [System.Collections.Generic.List[object]]::new()
    if (-not (Test-Path $ModulesRoot)) { return @() }

    Get-ChildItem -Path $ModulesRoot -Filter "*.ps1" -Recurse -File | ForEach-Object {
        $head      = Get-Content $_.FullName -TotalCount 30
        $nameMatch = $head | Select-String '^#HUB_META_NAME:\s*(.+)$'
        if ($nameMatch) {
            $catMatch     = $head | Select-String '^#HUB_META_CATEGORY:\s*(.+)$'
            $verMatch     = $head | Select-String '^#HUB_META_VERSION:\s*(.+)$'
            $descMatch    = $head | Select-String '^#HUB_META_DESC:\s*(.+)$'
            $authorMatch  = $head | Select-String '^#HUB_META_AUTHOR:\s*(.+)$'
            $thwackMatch  = $head | Select-String '^#HUB_META_THWACK:\s*(.+)$'
            $githubMatch  = $head | Select-String '^#HUB_META_GITHUB:\s*(.+)$'
            $emailMatch   = $head | Select-String '^#HUB_META_EMAIL:\s*(.+)$'
            $updatedMatch = $head | Select-String '^#HUB_META_UPDATED:\s*(.+)$'
            $creditsMatch = $head | Select-String '^#HUB_META_CREDITS:\s*(.+)$'

            $relPath   = $_.FullName.Substring($HubRoot.Length + 1).Replace('\', '/')
            $found.Add([PSCustomObject]@{
                id           = ($_.BaseName -replace '[^A-Za-z0-9_-]', '-').ToLowerInvariant()
                name         = $nameMatch.Matches.Groups[1].Value.Trim()
                category     = if ($catMatch)     { $catMatch.Matches.Groups[1].Value.Trim() }     else { $_.Directory.Name }
                version      = if ($verMatch)     { $verMatch.Matches.Groups[1].Value.Trim() }     else { "1.0" }
                description  = if ($descMatch)    { $descMatch.Matches.Groups[1].Value.Trim() }    else { "" }
                author       = if ($authorMatch)  { $authorMatch.Matches.Groups[1].Value.Trim() }  else { "" }
                thwack       = if ($thwackMatch)  { $thwackMatch.Matches.Groups[1].Value.Trim() }  else { "" }
                github       = if ($githubMatch)  { $githubMatch.Matches.Groups[1].Value.Trim() }  else { "" }
                email        = if ($emailMatch)   { $emailMatch.Matches.Groups[1].Value.Trim() }   else { "" }
                updated      = if ($updatedMatch) { $updatedMatch.Matches.Groups[1].Value.Trim() } else { "" }
                credits      = if ($creditsMatch) { $creditsMatch.Matches.Groups[1].Value.Trim() } else { "" }
                fileName     = $_.Name
                relativePath = $relPath
                lastWrite    = $_.LastWriteTime.ToString("yyyy-MM-dd HH:mm")
            })
        }
    }
    return @($found | Sort-Object category, name)
}

function Get-SwHubLogList {
    if (-not (Test-Path $LogsRoot)) { return @() }
    $items = Get-ChildItem -Path $LogsRoot -Filter "*.log" -File |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 40 |
        ForEach-Object {
            [PSCustomObject]@{
                name     = $_.Name
                sizeKB   = [math]::Round($_.Length / 1KB, 2)
                modified = $_.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss")
            }
        }
    return @($items)
}

function Invoke-SwHubConnectionTest {
    param($Body)

    if ($Body) {
        if ($Body.server -and -not [string]::IsNullOrWhiteSpace($Body.server)) {
            $script:Session.OrionServer = $Body.server.Trim()
        }
        if ($Body.mode -and ($Body.mode -in @("Auto", "Local", "Remote"))) {
            $script:Session.ConnectionMode = $Body.mode
        }
        if ($Body.username -and $Body.password) {
            $secPass = ConvertTo-SecureString $Body.password -AsPlainText -Force
            $script:Session.Credential = New-Object System.Management.Automation.PSCredential ($Body.username.Trim(), $secPass)
        }
    }

    try {
        $conn      = Get-SwHubActiveSwis
        $webSrv    = Get-SwisData $conn.Swis "SELECT TOP 1 ServerName FROM Orion.Websites"
        $nodeCount = Get-SwisData $conn.Swis "SELECT COUNT(NodeID) AS Cnt FROM Orion.Nodes"
        $ifCount   = Get-SwisData $conn.Swis "SELECT COUNT(InterfaceID) AS Cnt FROM Orion.NPM.Interfaces"

        $script:Session.LastStatus  = "Connected"
        $script:Session.LastChecked = (Get-Date).ToString("HH:mm:ss")

        Write-SwHubLog -ModuleName "SW-Hub-Web" -Level SUCCESS -Message "Connected to $($conn.TargetServer) ($($conn.EffectiveMode)) -> Orion Web: $webSrv | Nodes: $nodeCount | Interfaces: $ifCount"

        return @{
            ok             = $true
            server         = if ($conn.EffectiveMode -eq "Local") { "localhost ($($conn.TargetServer))" } else { $conn.TargetServer }
            rawServer      = $conn.TargetServer
            configuredMode = $conn.TargetMode
            effectiveMode  = $conn.EffectiveMode
            orionWebServer = [string]$webSrv
            nodeCount      = [int]$nodeCount
            interfaceCount = [int]$ifCount
            testedAt       = $script:Session.LastChecked
            message        = "Connected to $($conn.TargetServer) via $($conn.EffectiveMode) mode."
        }
    } catch {
        $script:Session.LastStatus  = "Disconnected"
        $script:Session.LastChecked = (Get-Date).ToString("HH:mm:ss")
        $errMsg = $_.Exception.Message
        Write-SwHubLog -ModuleName "SW-Hub-Web" -Level ERROR -Message "Connection test failed for $($script:Session.OrionServer): $errMsg"

        return @{
            ok             = $false
            server         = $script:Session.OrionServer
            rawServer      = $script:Session.OrionServer
            configuredMode = $script:Session.ConnectionMode
            effectiveMode  = $script:Session.ConnectionMode
            testedAt       = $script:Session.LastChecked
            error          = $errMsg
        }
    }
}
#endregion 02. HTTP & SWIS CONNECTION HELPERS

#region 03. MODULE RUNNERS (MILESTONE 2: INTERFACE DISCOVERY)
function Invoke-DiscoverInterfacesScan {
    param($Body)

    $scriptPath = Join-Path $ModulesRoot "Interfaces\Discover-UpInterfaces.ps1"
    if (-not (Test-Path $scriptPath)) {
        return @{ ok = $false; error = "Module script not found at $scriptPath" }
    }

    $captionLike  = if ($Body -and $Body.captionLike)  { $Body.captionLike.Trim() }  else { "" }
    $vendor       = if ($Body -and $Body.vendor)       { $Body.vendor.Trim() }       else { "" }
    $modelLike    = if ($Body -and $Body.modelLike)    { $Body.modelLike.Trim() }    else { "" }
    $firmwareLike = if ($Body -and $Body.firmwareLike) { $Body.firmwareLike.Trim() } else { "" }

    if (-not ($captionLike -or $vendor -or $modelLike -or $firmwareLike)) {
        return @{ ok = $false; error = "Provide at least one filter (Node Caption, Vendor, Model, or Firmware) before scanning so we don't SNMP-flood the whole network." }
    }

    $conn = Get-SwHubActiveSwis
    $invokeArgs = @{
        SwisConnection = $conn.Swis
        PassThru       = $true
    }
    if ($captionLike)  { $invokeArgs.CaptionLike  = $captionLike }
    if ($vendor)       { $invokeArgs.Vendor       = $vendor }
    if ($modelLike)    { $invokeArgs.ModelLike    = $modelLike }
    if ($firmwareLike) { $invokeArgs.FirmwareLike = $firmwareLike }

    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $res = & $scriptPath @invokeArgs
    $sw.Stop()

    return @{
        ok        = $true
        server    = $conn.TargetServer
        mode      = $res.Mode
        nodeCount = [int]$res.NodeCount
        count     = [int]$res.Count
        elapsedMs = [int]$sw.ElapsedMilliseconds
        results   = @($res.Results)
    }
}

function Invoke-DiscoverInterfacesCommit {
    param($Body)

    $scriptPath = Join-Path $ModulesRoot "Interfaces\Discover-UpInterfaces.ps1"
    if (-not (Test-Path $scriptPath)) {
        return @{ ok = $false; error = "Module script not found at $scriptPath" }
    }

    $selected = if ($Body -and $Body.selected) { @($Body.selected) } else { @() }
    if ($selected.Count -eq 0) {
        return @{ ok = $false; error = "No interfaces selected for commit." }
    }

    $nodeIds  = @($selected | ForEach-Object { [int]$_.nodeId } | Select-Object -Unique)
    $onlyKeys = @($selected | ForEach-Object { "$($_.nodeId):$($_.ifIndex)" } | Select-Object -Unique)

    $conn = Get-SwHubActiveSwis
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $res = & $scriptPath `
        -SwisConnection $conn.Swis `
        -NodeIds $nodeIds `
        -OnlyKeys $onlyKeys `
        -Commit `
        -PassThru
    $sw.Stop()

    $rows        = @($res.Results)
    $addedCount  = @($rows | Where-Object { $_.Status -eq "ADDED" }).Count
    $failedCount = @($rows | Where-Object { $_.Status -eq "FAILED" }).Count

    return @{
        ok          = $true
        server      = $conn.TargetServer
        mode        = "COMMIT"
        requested   = $onlyKeys.Count
        addedCount  = $addedCount
        failedCount = $failedCount
        elapsedMs   = [int]$sw.ElapsedMilliseconds
        results     = $rows
    }
}
#endregion 03. MODULE RUNNERS (MILESTONE 2: INTERFACE DISCOVERY)

#region 03B. CUSTOM PROPERTIES (READ LAYER) & INTERFACE SEARCH (M3A)
function Invoke-GetCpSchema {
    param([string]$Entity = "Interfaces")

    if ($Entity -notin @("Interfaces", "Nodes", "Volumes", "Alerts")) {
        return @{ ok = $false; error = "Unsupported entity '$Entity'." }
    }

    $conn   = Get-SwHubActiveSwis
    $fields = @(Get-SwHubCustomProperties -Swis $conn.Swis -Entity $Entity)

    return @{
        ok     = $true
        server = $conn.TargetServer
        entity = $Entity
        count  = $fields.Count
        fields = $fields
    }
}

function Invoke-GetCpValues {
    param(
        [string]$Entity = "Interfaces",
        [string]$Field
    )

    if ([string]::IsNullOrWhiteSpace($Field)) {
        return @{ ok = $false; error = "Missing required query parameter: field" }
    }

    $conn = Get-SwHubActiveSwis
    $res  = Get-SwHubCustomPropertyValues -Swis $conn.Swis -Entity $Entity -Field $Field.Trim()

    return @{
        ok                = $true
        server            = $conn.TargetServer
        entity            = $res.Entity
        field             = $res.Field
        configuredCount   = $res.ConfiguredCount
        liveDistinctCount = $res.LiveDistinctCount
        values            = @($res.Values)
    }
}

function Invoke-SearchInterfacesQuery {
    param($Body)

    $scriptPath = Join-Path $ModulesRoot "Interfaces\Search-Interfaces.ps1"
    if (-not (Test-Path $scriptPath)) {
        return @{ ok = $false; error = "Module script not found at $scriptPath" }
    }

    $conn = Get-SwHubActiveSwis
    $invokeArgs = @{
        SwisConnection = $conn.Swis
        PassThru       = $true
        MaxRows        = if ($Body -and $Body.maxRows) { [int]$Body.maxRows } else { 250 }
    }

    if ($Body) {
        if ($Body.nodeCaptionLike)      { $invokeArgs.NodeCaptionLike      = [string]$Body.nodeCaptionLike }
        if ($Body.interfaceCaptionLike) { $invokeArgs.InterfaceCaptionLike = [string]$Body.interfaceCaptionLike }
        if ($Body.vendor)               { $invokeArgs.Vendor               = [string]$Body.vendor }
        if ($Body.statusFilter)         { $invokeArgs.StatusFilter         = [string]$Body.statusFilter }
        if ($Body.minLiveBps -and [double]$Body.minLiveBps -gt 0) { $invokeArgs.MinLiveBps = [double]$Body.minLiveBps }
        if ($Body.cpFilters)            { $invokeArgs.CpFilters            = @($Body.cpFilters) }
        if ($Body.includeCpFields)      { $invokeArgs.IncludeCpFields      = @($Body.includeCpFields) }
    }

    $sw  = [System.Diagnostics.Stopwatch]::StartNew()
    $res = & $scriptPath @invokeArgs
    $sw.Stop()

    return @{
        ok               = $true
        server           = $conn.TargetServer
        count            = [int]$res.Count
        maxRows          = [int]$res.MaxRows
        includedCpFields = @($res.IncludedCpFields)
        elapsedMs        = [int]$sw.ElapsedMilliseconds
        results          = @($res.Results)
    }
}
#endregion 03B. CUSTOM PROPERTIES (READ LAYER) & INTERFACE SEARCH (M3A)

#region 03C. INTERFACE METRICS & GRAPHING (POLLING-AWARE)
function Invoke-GetInterfaceMetrics {
    param($Body)

    $rawIds = if ($Body -and $Body.interfaceIds) { @($Body.interfaceIds) } else { @() }
    $ids    = @($rawIds | ForEach-Object { [int]$_ } | Where-Object { $_ -gt 0 } | Select-Object -Unique | Select-Object -First 25)
    if ($ids.Count -eq 0) {
        return @{ ok = $false; error = "Provide at least one valid InterfaceID to graph." }
    }

    $minutes = if ($Body -and $Body.minutes) { [int]$Body.minutes } else { 4320 }
    $minutes = [Math]::Max(15, [Math]::Min($minutes, 525600))

    $metric = if ($Body -and $Body.metric) { ([string]$Body.metric).Trim().ToLowerInvariant() } else { "bandwidth" }
    if ($metric -notin @("bandwidth", "utilization", "errors", "discards", "packets")) {
        $metric = "bandwidth"
    }

    $idCsv = ($ids -join ",")
    $conn  = Get-SwHubActiveSwis
    $sw    = [System.Diagnostics.Stopwatch]::StartNew()

    $metaSwql = @"
SELECT
    I.InterfaceID,
    I.NodeID,
    N.Caption AS [Node],
    I.Caption,
    I.Alias,
    I.InBandwidth,
    I.OutBandwidth,
    I.StatCollection
FROM Orion.NPM.Interfaces AS I
INNER JOIN Orion.Nodes AS N ON I.NodeID = N.NodeID
WHERE I.InterfaceID IN ($idCsv)
"@
    $metaRows = @(Get-SwisData -SwisConnection $conn.Swis -Query $metaSwql)
    $metaMap  = @{}
    foreach ($m in $metaRows) {
        $idKey = [string]([int]$m.InterfaceID)
        $pollMin = if ($null -ne $m.StatCollection -and [int]$m.StatCollection -gt 0) { [int]$m.StatCollection } else { 9 }
        $metaMap[$idKey] = [ordered]@{
            interfaceId    = [int]$m.InterfaceID
            nodeId         = [int]$m.NodeID
            node           = [string]$m.Node
            caption        = [string]$m.Caption
            alias          = if ($m.Alias) { [string]$m.Alias } else { "" }
            inBandwidth    = if ($null -ne $m.InBandwidth) { [double]$m.InBandwidth } else { 0 }
            outBandwidth   = if ($null -ne $m.OutBandwidth) { [double]$m.OutBandwidth } else { 0 }
            statCollection = $pollMin
            points         = [System.Collections.Generic.List[object]]::new()
        }
    }

    $dataSwql = switch ($metric) {
        "bandwidth" {
            @"
SELECT T.InterfaceID, T.DateTime, T.InAveragebps, T.OutAveragebps, T.InMaxbps, T.OutMaxbps
FROM Orion.NPM.InterfaceTraffic AS T
WHERE T.InterfaceID IN ($idCsv)
  AND T.DateTime >= ADDMINUTE(-$minutes, GETUTCDATE())
ORDER BY T.DateTime ASC
"@
        }
        "utilization" {
            @"
SELECT T.InterfaceID, T.DateTime, T.InPercentUtil, T.OutPercentUtil
FROM Orion.NPM.InterfaceTraffic AS T
WHERE T.InterfaceID IN ($idCsv)
  AND T.DateTime >= ADDMINUTE(-$minutes, GETUTCDATE())
ORDER BY T.DateTime ASC
"@
        }
        "packets" {
            @"
SELECT T.InterfaceID, T.DateTime, T.InTotalPkts, T.OutTotalPkts, T.InUcastPkts, T.OutUcastPkts
FROM Orion.NPM.InterfaceTraffic AS T
WHERE T.InterfaceID IN ($idCsv)
  AND T.DateTime >= ADDMINUTE(-$minutes, GETUTCDATE())
ORDER BY T.DateTime ASC
"@
        }
        "errors" {
            @"
SELECT E.InterfaceID, E.DateTime, E.InErrors, E.OutErrors, E.CRCAlignErrors, E.LateCollisions
FROM Orion.NPM.InterfaceErrors AS E
WHERE E.InterfaceID IN ($idCsv)
  AND E.DateTime >= ADDMINUTE(-$minutes, GETUTCDATE())
ORDER BY E.DateTime ASC
"@
        }
        "discards" {
            @"
SELECT E.InterfaceID, E.DateTime, E.InDiscards, E.OutDiscards
FROM Orion.NPM.InterfaceErrors AS E
WHERE E.InterfaceID IN ($idCsv)
  AND E.DateTime >= ADDMINUTE(-$minutes, GETUTCDATE())
ORDER BY E.DateTime ASC
"@
        }
    }

    $dataRows = @(Get-SwisData -SwisConnection $conn.Swis -Query $dataSwql)
    $utcEpoch = [datetime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)

    $numOrNull = {
        param($v)
        if ($null -eq $v -or $v -is [System.DBNull]) { return $null }
        return [double]$v
    }

    foreach ($r in $dataRows) {
        $idKey = [string]([int]$r.InterfaceID)
        if (-not $metaMap.ContainsKey($idKey) -or $null -eq $r.DateTime) { continue }

        $dtUtc = [datetime]::SpecifyKind([datetime]$r.DateTime, [DateTimeKind]::Utc)
        $tsMs  = [long][Math]::Floor(($dtUtc - $utcEpoch).TotalMilliseconds)

        $tuple = switch ($metric) {
            "bandwidth"   { @($tsMs, (& $numOrNull $r.InAveragebps), (& $numOrNull $r.OutAveragebps), (& $numOrNull $r.InMaxbps), (& $numOrNull $r.OutMaxbps)) }
            "utilization" { @($tsMs, (& $numOrNull $r.InPercentUtil), (& $numOrNull $r.OutPercentUtil)) }
            "packets"     { @($tsMs, (& $numOrNull $r.InTotalPkts), (& $numOrNull $r.OutTotalPkts), (& $numOrNull $r.InUcastPkts), (& $numOrNull $r.OutUcastPkts)) }
            "errors"      { @($tsMs, (& $numOrNull $r.InErrors), (& $numOrNull $r.OutErrors), (& $numOrNull $r.CRCAlignErrors), (& $numOrNull $r.LateCollisions)) }
            "discards"    { @($tsMs, (& $numOrNull $r.InDiscards), (& $numOrNull $r.OutDiscards)) }
        }
        $metaMap[$idKey].points.Add($tuple)
    }

    $seriesList = [System.Collections.Generic.List[object]]::new()
    foreach ($id in $ids) {
        $idKey = [string]$id
        if ($metaMap.ContainsKey($idKey)) {
            $entry = $metaMap[$idKey]
            $seriesList.Add([PSCustomObject]@{
                interfaceId    = $entry.interfaceId
                nodeId         = $entry.nodeId
                node           = $entry.node
                caption        = $entry.caption
                alias          = $entry.alias
                inBandwidth    = $entry.inBandwidth
                outBandwidth   = $entry.outBandwidth
                statCollection = $entry.statCollection
                pointCount     = $entry.points.Count
                points         = @($entry.points)
            })
        }
    }

    $sw.Stop()
    return @{
        ok         = $true
        server     = $conn.TargetServer
        metric     = $metric
        minutes    = $minutes
        elapsedMs  = [int]$sw.ElapsedMilliseconds
        interfaces = @($seriesList)
    }
}
#endregion 03C. INTERFACE METRICS & GRAPHING (POLLING-AWARE)

#region 03D. ORION VIEWS IMPORT / EXPORT MANAGER
function Invoke-ViewsAction {
    param(
        [Parameter(Mandatory)] [string]$Action,
        $Body
    )

    $scriptPath = Join-Path $ModulesRoot "Views\Manage-OrionViews.ps1"
    if (-not (Test-Path $scriptPath)) {
        return @{ ok = $false; error = "Module script not found at $scriptPath" }
    }

    $invokeArgs = @{
        Action   = $Action
        PassThru = $true
    }

$serverName = $script:Session.OrionServer
    $needsSwis  = ($Action -ne 'ListArchives') -and (-not ($Action -eq 'GetViewLayout' -and $Body -and $Body.archiveName))
    if ($needsSwis) {
        $conn = Get-SwHubActiveSwis
        $invokeArgs.SwisConnection = $conn.Swis
        $serverName = $conn.TargetServer
    }

    if ($Body) {
        if ($Body.searchText)     { $invokeArgs.SearchText     = [string]$Body.searchText }
        if ($Body.viewIds)        { $invokeArgs.ViewIds        = @($Body.viewIds | ForEach-Object { [int]$_ }) }
        if ($Body.viewId)         { $invokeArgs.ViewId         = [int]$Body.viewId }
        if ($Body.viewKey)        { $invokeArgs.ViewKey        = [string]$Body.viewKey }
        if ($Body.exportAll)      { $invokeArgs.ExportAll      = $true }
        if ($Body.archiveName)    { $invokeArgs.ArchiveName    = [string]$Body.archiveName }
        if ($Body.selectedKeys)   { $invokeArgs.SelectedKeys   = @($Body.selectedKeys | ForEach-Object { [string]$_ }) }
        if ($Body.conflictPolicy) { $invokeArgs.ConflictPolicy = [string]$Body.conflictPolicy }
        if ($Body.commit)         { $invokeArgs.Commit         = $true }
    }
    
    $sw  = [System.Diagnostics.Stopwatch]::StartNew()
    $res = & $scriptPath @invokeArgs
    $sw.Stop()

    return @{
        ok        = $true
        server    = $serverName
        elapsedMs = [int]$sw.ElapsedMilliseconds
        data      = $res
    }
}

function Invoke-ViewsUploadZip {
    param($Request)

    if (-not (Test-Path $ViewArchivesRoot)) {
        New-Item -ItemType Directory -Path $ViewArchivesRoot -Force | Out-Null
    }

    $rawName = $Request.QueryString["fileName"]
    if ([string]::IsNullOrWhiteSpace($rawName)) {
        $rawName = "UploadedViews_$(Get-Date -Format 'yyyyMMdd_HHmmss').zip"
    }
    $safeName = [System.IO.Path]::GetFileName($rawName.Trim())
    if (-not $safeName.ToLowerInvariant().EndsWith(".zip")) {
        return @{ ok = $false; error = "Only .zip view archives are supported." }
    }

    $destPath = Join-Path $ViewArchivesRoot $safeName
    $fs = [System.IO.File]::Create($destPath)
    try {
        $Request.InputStream.CopyTo($fs)
    } finally {
        $fs.Dispose()
    }

    $fi = Get-Item $destPath
    Write-SwHubLog -ModuleName "Manage-OrionViews" -Level INFO -Message "Uploaded view archive '$safeName' ($([math]::Round($fi.Length / 1KB, 1)) KB)."

    return @{
        ok       = $true
        fileName = $safeName
        sizeKB   = [math]::Round($fi.Length / 1KB, 2)
    }
}
#endregion 03D. ORION VIEWS IMPORT / EXPORT MANAGER

#region 04. API ROUTE DISPATCHER
function Invoke-RequestRouter {
    param([Parameter(Mandatory)] $Context)

    $req  = $Context.Request
    $res  = $Context.Response
    $path = $req.Url.AbsolutePath.TrimEnd('/')
    if ([string]::IsNullOrEmpty($path)) { $path = "/" }
    $method = $req.HttpMethod.ToUpperInvariant()

    try {
        # Static UI routes
        if ($method -eq "GET" -and $path -eq "/") {
            Send-StaticFile -Response $res -FilePath (Join-Path $WebRoot "index.html")
            return
        }

        if ($method -eq "GET" -and $path.StartsWith("/assets/")) {
            $safeName = [System.IO.Path]::GetFileName($path.Substring(8))
            Send-StaticFile -Response $res -FilePath (Join-Path $AssetsRoot $safeName)
            return
        }

        # API: Health & Config Snapshot
        if ($method -eq "GET" -and $path -eq "/api/health") {
            Send-JsonResponse -Response $res -Payload @{
                ok             = $true
                hubRoot        = $HubRoot
                orionServer    = $script:Session.OrionServer
                connectionMode = $script:Session.ConnectionMode
                hasVaultedCred = (Test-Path $script:HubConfig.CredentialPath)
                hasSessionCred = ($null -ne $script:Session.Credential)
                lastStatus     = $script:Session.LastStatus
                lastChecked    = $script:Session.LastChecked
                serverTime     = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
            }
            return
        }

        # API: Test / Switch Orion Connection
        if ($method -eq "POST" -and $path -eq "/api/connection/test") {
            $body = Read-JsonBody -Request $req
            Send-JsonResponse -Response $res -Payload (Invoke-SwHubConnectionTest -Body $body)
            return
        }

        # API: Dynamic Module Scanner
        if ($method -eq "GET" -and $path -eq "/api/modules") {
            $mods = @(Get-SwHubModules)
            Send-JsonResponse -Response $res -Payload @{ ok = $true; count = $mods.Count; modules = $mods }
            return
        }

        # API: Interface Discovery - Dry-Run Scan
        if ($method -eq "POST" -and $path -eq "/api/modules/discover-interfaces/scan") {
            $body = Read-JsonBody -Request $req
            Send-JsonResponse -Response $res -Payload (Invoke-DiscoverInterfacesScan -Body $body)
            return
        }

        # API: Interface Discovery - Selective Live Commit
        if ($method -eq "POST" -and $path -eq "/api/modules/discover-interfaces/commit") {
            $body = Read-JsonBody -Request $req
            Send-JsonResponse -Response $res -Payload (Invoke-DiscoverInterfacesCommit -Body $body)
            return
        }

        # API: Live Node Lookups (Distinct Vendors & MachineTypes for UI dropdowns)
        if ($method -eq "GET" -and $path -eq "/api/lookups/nodes") {
            $conn = Get-SwHubActiveSwis
            $lk   = Get-SwHubNodeLookups -Swis $conn.Swis
            Send-JsonResponse -Response $res -Payload @{
                ok           = $true
                server       = $conn.TargetServer
                vendors      = @($lk.Vendors)
                machineTypes = @($lk.MachineTypes)
            }
            return
        }

        # API: Dynamic Custom Property Schema (Read-Only)
        if ($method -eq "GET" -and $path -eq "/api/cp/schema") {
            $entity = if ($req.QueryString["entity"]) { $req.QueryString["entity"] } else { "Interfaces" }
            Send-JsonResponse -Response $res -Payload (Invoke-GetCpSchema -Entity $entity)
            return
        }

        # API: Live Custom Property Values (Configured + Distinct Live)
        if ($method -eq "GET" -and $path -eq "/api/cp/values") {
            $entity = if ($req.QueryString["entity"]) { $req.QueryString["entity"] } else { "Interfaces" }
            $field  = $req.QueryString["field"]
            Send-JsonResponse -Response $res -Payload (Invoke-GetCpValues -Entity $entity -Field $field)
            return
        }

        # API: Monitored Interface Search with Dynamic CP Filters
        if ($method -eq "POST" -and $path -eq "/api/modules/search-interfaces/query") {
            $body = Read-JsonBody -Request $req
            Send-JsonResponse -Response $res -Payload (Invoke-SearchInterfacesQuery -Body $body)
            return
        }

        # API: Polling-Aware Interface Time-Series Metrics for Graphing
        if ($method -eq "POST" -and $path -eq "/api/modules/search-interfaces/metrics") {
            $body = Read-JsonBody -Request $req
            Send-JsonResponse -Response $res -Payload (Invoke-GetInterfaceMetrics -Body $body)
            return
        }

        # API: Orion Views Import / Export Manager
        if ($method -eq "GET" -and $path -eq "/api/modules/views/list") {
            Send-JsonResponse -Response $res -Payload (Invoke-ViewsAction -Action "ListViews")
            return
        }

        if ($method -eq "POST" -and $path -eq "/api/modules/views/export") {
            $body = Read-JsonBody -Request $req
            Send-JsonResponse -Response $res -Payload (Invoke-ViewsAction -Action "ExportViews" -Body $body)
            return
        }

        if ($method -eq "GET" -and $path -eq "/api/modules/views/archives") {
            Send-JsonResponse -Response $res -Payload (Invoke-ViewsAction -Action "ListArchives")
            return
        }

        if ($method -eq "POST" -and $path -eq "/api/modules/views/preview") {
            $body = Read-JsonBody -Request $req
            Send-JsonResponse -Response $res -Payload (Invoke-ViewsAction -Action "PreviewArchive" -Body $body)
            return
        }

        if ($method -eq "POST" -and $path -eq "/api/modules/views/import") {
            $body = Read-JsonBody -Request $req
            Send-JsonResponse -Response $res -Payload (Invoke-ViewsAction -Action "ImportViews" -Body $body)
            return
        }

        if ($method -eq "POST" -and $path -eq "/api/modules/views/layout") {
            $body = Read-JsonBody -Request $req
            Send-JsonResponse -Response $res -Payload (Invoke-ViewsAction -Action "GetViewLayout" -Body $body)
            return
        }

        if ($method -eq "POST" -and $path -eq "/api/modules/views/upload") {
            Send-JsonResponse -Response $res -Payload (Invoke-ViewsUploadZip -Request $req)
            return
        }

        if ($method -eq "GET" -and $path -eq "/api/modules/views/download") {
            $reqFile  = $req.QueryString["file"]
            $safeName = if ($reqFile) { [System.IO.Path]::GetFileName($reqFile) } else { "" }
            if (-not $safeName) {
                Send-JsonResponse -Response $res -StatusCode 400 -Payload @{ ok = $false; error = "Missing file parameter." }
                return
            }
            Send-StaticFile -Response $res -FilePath (Join-Path $ViewArchivesRoot $safeName) -DownloadFileName $safeName
            return
        }

        # API: Log List & Single Log Reader
        if ($method -eq "GET" -and $path -eq "/api/logs") {
            $requestedFile = $req.QueryString["file"]
            if ($requestedFile) {
                $safeLog = [System.IO.Path]::GetFileName($requestedFile)
                $logPath = Join-Path $LogsRoot $safeLog
                if (-not (Test-Path $logPath -PathType Leaf)) {
                    Send-JsonResponse -Response $res -StatusCode 404 -Payload @{ ok = $false; error = "Log file not found." }
                    return
                }
                $lines = @(Get-Content -Path $logPath -Tail 400)
                Send-JsonResponse -Response $res -Payload @{ ok = $true; fileName = $safeLog; lines = $lines }
                return
            }

            $logs = @(Get-SwHubLogList)
            Send-JsonResponse -Response $res -Payload @{ ok = $true; count = $logs.Count; logs = $logs }
            return
        }

        # API: Graceful Local Shutdown
        if ($method -eq "POST" -and $path -eq "/api/shutdown") {
            $script:Session.ShutdownFlag = $true
            Send-JsonResponse -Response $res -Payload @{ ok = $true; message = "Shutting down SW-Hub Web Server. Hasta la vista, baby!" }
            return
        }

        Send-JsonResponse -Response $res -StatusCode 404 -Payload @{ ok = $false; error = "Unknown route: $method $path" }
    } catch {
        Write-SwHubLog -ModuleName "SW-Hub-Web" -Level ERROR -Message "Unhandled error on $method $path : $($_.Exception.Message)"
        Send-JsonResponse -Response $res -StatusCode 500 -Payload @{ ok = $false; error = $_.Exception.Message }
    }
}
#endregion 04. API ROUTE DISPATCHER

#region 05. HTTP LISTENER LOOP & GRACEFUL SHUTDOWN
$prefix   = "http://${BindHost}:${Port}/"
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($prefix)

try {
    $listener.Start()
    Write-Host ""
    Write-Host "=================================================================" -ForegroundColor DarkYellow
    Write-Host "  SW-HUB WEB CONSOLE // SOLARWINDS COMMAND CENTER (v0.4 - Views)" -ForegroundColor Yellow
    Write-Host "  Listening on : $prefix" -ForegroundColor Cyan
    Write-Host "  Target Orion : $($script:Session.OrionServer) (Mode: $($script:Session.ConnectionMode))" -ForegroundColor White
    Write-Host "  Press Ctrl+C in this terminal (or Stop in UI) to shut down." -ForegroundColor DarkGray
    Write-Host "=================================================================" -ForegroundColor DarkYellow
    Write-Host ""

    if ($OpenBrowser) { Start-Process $prefix }

    while ($listener.IsListening -and -not $script:Session.ShutdownFlag) {
        $asyncTask = $listener.GetContextAsync()
        while (-not $asyncTask.AsyncWaitHandle.WaitOne(250)) {
            if ($script:Session.ShutdownFlag) { break }
        }
        if ($script:Session.ShutdownFlag) { break }
        $ctx = $asyncTask.GetAwaiter().GetResult()
        Invoke-RequestRouter -Context $ctx
    }
} finally {
    if ($listener.IsListening) { $listener.Stop() }
    $listener.Close()
    Write-Host "`nSW-Hub Web Console stopped cleanly." -ForegroundColor Yellow
}
#endregion 05. HTTP LISTENER LOOP & GRACEFUL SHUTDOWN