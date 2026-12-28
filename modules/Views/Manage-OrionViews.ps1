#HUB_META_NAME: Orion Views Import / Export
#HUB_META_CATEGORY: Views
#HUB_META_VERSION: 1.0.0
#HUB_META_DESC: Browse, bulk-export (.zip), Dry-Run preview, and selectively import classic SolarWinds Orion views and resources.
#HUB_META_AUTHOR: Marc Netterfield (mesverrum) / wluther
#HUB_META_THWACK: https://thwack.solarwinds.com/members/mesverrum
#HUB_META_GITHUB: https://github.com/Mesverrum/MyPublicWork
#HUB_META_UPDATED: 2026-12-28
#HUB_META_CREDITS: Original ViewExporter/ViewImporter scripts by Marc Netterfield (mesverrum), used with permission; adapted for SW-Hub by wluther & G3-M1N1.

# ==============================================================================
# modules/Views/Manage-OrionViews.ps1
# "Ludicrous Speed, GO!" - Bulk Orion Classic Views Exporter & Dry-Run Importer.
# Compatible with standalone Export-OrionViews.ps1 / Import-OrionViews.ps1 ZIPs.
# ==============================================================================

#region 01. PARAMETERS & INITIALIZATION
[CmdletBinding()]
param(
    [ValidateSet('ListViews', 'ExportViews', 'ListArchives', 'PreviewArchive', 'ImportViews')]
    [string]$Action = 'ListViews',

    # Export / Filter options
    [string]$SearchText,
    [int[]]$ViewIds,
    [switch]$ExportAll,

    # Archive / Import options
    [string]$ArchiveName,
    [string[]]$SelectedKeys,
    [ValidateSet('Skip', 'CreateCopy', 'Add', 'Replace')]
    [string]$ConflictPolicy = 'Skip',
    [switch]$Commit,

    # Shared Hub plumbing
    [ValidateSet('Auto', 'Local', 'Remote')] [string]$Mode,
    $SwisConnection,
    [switch]$AsJson,
    [switch]$PassThru
)

Add-Type -AssemblyName System.IO.Compression.FileSystem
Import-Module "$PSScriptRoot\..\..\core\SwHub.Core.psm1" -Force

$modName     = "Manage-OrionViews"
$quietMode   = [bool]($AsJson -or $PassThru)
$HubRoot     = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$ArchivesDir = Join-Path $HubRoot "exports\views"

if (-not (Test-Path $ArchivesDir)) {
    New-Item -ItemType Directory -Path $ArchivesDir -Force | Out-Null
}

function Get-SafeFileName {
    param([string]$Name)
    if ([string]::IsNullOrWhiteSpace($Name)) { return "Unnamed_Thing_From_The_Upside_Down" }
    $invalid = [System.IO.Path]::GetInvalidFileNameChars() -join ''
    $regex   = "[{0}]" -f [RegEx]::Escape($invalid)
    return ($Name -replace $regex, '_').Trim()
}

function Get-NodeText {
    param($Obj, [string]$PropName)
    if ($null -eq $Obj) { return "" }
    $v = $Obj.$PropName
    if ($null -eq $v -or $v -is [System.DBNull]) { return "" }
    if ($v -is [System.Xml.XmlElement]) { return $v.InnerText }
    return [string]$v
}

function Ensure-SwisConn {
    if ($SwisConnection) { return $SwisConnection }
    $connectParams = @{ NonInteractive = $quietMode }
    if ($Mode) { $connectParams.Mode = $Mode }
    return Connect-SwHub @connectParams
}

function Get-ArchiveSafePath {
    param([string]$Name)
    if ([string]::IsNullOrWhiteSpace($Name)) {
        throw "ArchiveName is required."
    }
    $safe = [System.IO.Path]::GetFileName($Name.Trim())
    $full = Join-Path $ArchivesDir $safe
    if (-not (Test-Path $full -PathType Leaf)) {
        throw "Archive '$safe' was not found in exports\views\."
    }
    return $full
}

function Read-ArchiveViews {
    param([string]$ZipPath)

    $stamp       = Get-Date -Format "yyyyMMdd_HHmmss_fff"
    $tempExtract = Join-Path $env:TEMP "swhub-views\Extract_$stamp"
    if (Test-Path $tempExtract) { Remove-Item $tempExtract -Recurse -Force }
    New-Item -ItemType Directory -Path $tempExtract -Force | Out-Null

    try {
        [System.IO.Compression.ZipFile]::ExtractToDirectory($ZipPath, $tempExtract)
        $viewXmlFiles = @(Get-ChildItem -Path $tempExtract -Filter "ViewData.xml" -Recurse -File)
        $parsed = [System.Collections.Generic.List[object]]::new()

        foreach ($vFile in $viewXmlFiles) {
            $vFolder  = $vFile.DirectoryName
            $relKey   = $vFolder.Substring($tempExtract.Length).TrimStart('\', '/').Replace('\', '/')
            if ([string]::IsNullOrWhiteSpace($relKey)) { $relKey = $vFile.Name }

            $viewdata = Import-Clixml -Path $vFile.FullName
            $resFiles = @(Get-ChildItem -Path $vFolder -Filter "*.xml" -File | Where-Object { $_.Name -ne "ViewData.xml" })

            $importedResources = [System.Collections.Generic.List[object]]::new()
            foreach ($rFile in $resFiles) {
                $resProps = Import-Clixml -Path $rFile.FullName
                $importedResources.Add([PSCustomObject]@{
                    Name               = $rFile.Name
                    ResourceProperties = [string]$resProps
                })
            }

            $rawGroup  = Get-NodeText $viewdata "viewgroupname"
            $groupName = if ([string]::IsNullOrWhiteSpace($rawGroup) -or $rawGroup -eq "NoViewGroup") { "" } else { $rawGroup }

            $parsed.Add([PSCustomObject]@{
                Key                     = $relKey
                ViewID                  = Get-NodeText $viewdata "viewid"
                ViewGroupName           = $groupName
                ViewKey                 = Get-NodeText $viewdata "ViewKey"
                ViewTitle               = Get-NodeText $viewdata "ViewTitle"
                ViewType                = Get-NodeText $viewdata "ViewType"
                ViewGroupPosition       = Get-NodeText $viewdata "ViewGroupPosition"
                ViewIcon                = Get-NodeText $viewdata "ViewIcon"
                Columns                 = Get-NodeText $viewdata "Columns"
                Column1Width            = Get-NodeText $viewdata "Column1Width"
                Column2Width            = Get-NodeText $viewdata "Column2Width"
                Column3Width            = Get-NodeText $viewdata "Column3Width"
                Column4Width            = Get-NodeText $viewdata "Column4Width"
                Column5Width            = Get-NodeText $viewdata "Column5Width"
                Column6Width            = Get-NodeText $viewdata "Column6Width"
                System                  = Get-NodeText $viewdata "System"
                Customizable            = Get-NodeText $viewdata "Customizable"
                NOCView                 = Get-NodeText $viewdata "NOCView"
                NOCViewRotationInterval = Get-NodeText $viewdata "NOCViewRotationInterval"
                Condition               = Get-NodeText $viewdata "condition"
                ResourceCount           = $importedResources.Count
                Resources               = @($importedResources)
            })
        }

        return @($parsed | Sort-Object ViewGroupName, ViewTitle)
    } finally {
        if (Test-Path $tempExtract) {
            Remove-Item -Path $tempExtract -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}
#endregion 01. PARAMETERS & INITIALIZATION

#region 02. ACTION DISPATCHER
$payload = $null

switch ($Action) {
    # ------------------------------------------------------------------
    # ACTION 1: LIST LIVE ORION VIEWS
    # ------------------------------------------------------------------
    'ListViews' {
        $swis = Ensure-SwisConn

        $views = @(Get-SwisData -SwisConnection $swis -Query @"
SELECT ViewID, ViewTitle, ViewGroupName, ViewGroup, ViewType, ViewGroupPosition, Columns, NOCView
FROM Orion.Views
WHERE ViewID IS NOT NULL
ORDER BY ViewGroupName, ViewGroupPosition, ViewTitle
"@)

        $resCounts = @{}
        $rawCounts = @(Get-SwisData -SwisConnection $swis -Query "SELECT ViewID, COUNT(ResourceID) AS Cnt FROM Orion.Resources GROUP BY ViewID")
        foreach ($rc in $rawCounts) {
            $resCounts[[string]$rc.ViewID] = [int]$rc.Cnt
        }

        $list = [System.Collections.Generic.List[object]]::new()
        foreach ($v in $views) {
            $title = if ($v.ViewTitle) { ([string]$v.ViewTitle).Trim() } else { "" }
            $group = if ($v.ViewGroupName) { ([string]$v.ViewGroupName).Trim() } else { "" }
            $type  = if ($v.ViewType) { ([string]$v.ViewType).Trim() } else { "" }

            if (-not [string]::IsNullOrWhiteSpace($SearchText)) {
                $q = $SearchText.Trim()
                if ($title -notlike "*$q*" -and $group -notlike "*$q*" -and $type -notlike "*$q*" -and ([string]$v.ViewID) -ne $q) {
                    continue
                }
            }

            $vidKey = [string]$v.ViewID
            $list.Add([PSCustomObject]@{
                ViewID        = [int]$v.ViewID
                ViewTitle     = $title
                ViewGroupName = if ($group) { $group } else { "NoViewGroup" }
                ViewGroup     = if ($null -ne $v.ViewGroup) { [string]$v.ViewGroup } else { "" }
                ViewType      = $type
                Columns       = if ($null -ne $v.Columns) { [int]$v.Columns } else { 0 }
                NOCView       = [bool]$v.NOCView
                ResourceCount = if ($resCounts.ContainsKey($vidKey)) { $resCounts[$vidKey] } else { 0 }
            })
        }

        Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "Listed $($list.Count) classic Orion view(s)."
        $payload = [PSCustomObject]@{
            Action = 'ListViews'
            Count  = $list.Count
            Views  = @($list)
        }
    }

    # ------------------------------------------------------------------
    # ACTION 2: EXPORT SELECTED (OR ALL) VIEWS TO ZIP ARCHIVE
    # ------------------------------------------------------------------
    'ExportViews' {
        $swis = Ensure-SwisConn

        $targetIds = @($ViewIds | Where-Object { $_ -gt 0 } | Select-Object -Unique)
        if ($ExportAll -or $targetIds.Count -eq 0) {
            if (-not $ExportAll) {
                throw "Specify -ViewIds or pass -ExportAll to export Orion views."
            }
            $targetIds = @(Get-SwisData -SwisConnection $swis -Query "SELECT ViewID FROM Orion.Views WHERE ViewID IS NOT NULL")
        }

        # Bulk-fetch metadata in 3 queries ("Ludicrous Speed" pattern from Marc's updated script)
        $allViewsRes = Invoke-SwisVerb -SwisConnection $swis -EntityName 'Orion.Reporting' -Verb 'ExecuteSQL' -Arguments @(
@"
SELECT viewgroup, v.viewid, RTRIM(ViewKey) AS ViewKey, RTRIM(ViewTitle) AS ViewTitle,
       CASE WHEN viewgroup IS NULL THEN 'NoViewGroup'
            ELSE ISNULL(RTRIM(viewgroupname), CAST(viewgroup AS NVARCHAR)) END AS viewgroupname,
       ViewType, ViewGroupPosition, ViewIcon, Columns,
       Column1Width, Column2Width, Column3Width, Column4Width, Column5Width, Column6Width,
       'N' AS System, Customizable, NOCView, NOCViewRotationInterval, vc.condition
FROM Views v
LEFT JOIN [ViewConditions] vc ON vc.viewid = v.viewid
"@
        )
        $allViews = @($allViewsRes.ChildNodes.DocumentElement.ExecuteSQLResults)

        $allResources = @(Get-SwisData -SwisConnection $swis -Query @"
SELECT DISTINCT r.ViewID, r.ResourceID, r.ViewColumn, r.Position,
       r.ResourceName, r.ResourceFile, r.ResourceTitle, r.ResourceSubTitle, v.ViewGroup
FROM Orion.Views v
INNER JOIN Orion.Resources r ON r.ViewID = v.ViewID
"@)

        $allPropsRes = Invoke-SwisVerb -SwisConnection $swis -EntityName 'Orion.Reporting' -Verb 'ExecuteSQL' -Arguments @(
            "SELECT ResourceID, PropertyName, PropertyValue FROM ResourceProperties"
        )
        $allProperties = @($allPropsRes.ChildNodes.DocumentElement.ExecuteSQLResults)

        $resourcesByView = @{}
        foreach ($r in $allResources) {
            $vid = [string]$r.ViewID
            if (-not $resourcesByView.ContainsKey($vid)) { $resourcesByView[$vid] = [System.Collections.Generic.List[object]]::new() }
            $resourcesByView[$vid].Add($r)
        }

        $propsByResource = @{}
        foreach ($p in $allProperties) {
            $rid = [string]$p.ResourceID
            if (-not $propsByResource.ContainsKey($rid)) { $propsByResource[$rid] = [System.Collections.Generic.List[object]]::new() }
            $propsByResource[$rid].Add($p)
        }

        $targetSet     = [System.Collections.Generic.HashSet[string]]::new([string[]]$targetIds)
        $viewsToExport = @($allViews | Where-Object { $targetSet.Contains((Get-NodeText $_ "viewid")) })

        if ($viewsToExport.Count -eq 0) {
            throw "None of the requested ViewIDs matched views in Orion."
        }

        $now       = Get-Date -Format "yyyyMMdd_HHmmss"
        $scopeTag  = if ($ExportAll) { "ALL" } else { "$($viewsToExport.Count)views" }
        $zipName   = "OrionViewsArchive_${now}_${scopeTag}.zip"
        $zipPath   = Join-Path $ArchivesDir $zipName
        $tempStage = Join-Path $env:TEMP "swhub-views\Stage_$now"

        if (Test-Path $tempStage) { Remove-Item $tempStage -Recurse -Force }
        New-Item -ItemType Directory -Path $tempStage -Force | Out-Null

        $exportedResources = 0
        try {
            foreach ($viewdata in $viewsToExport) {
                $vidKey    = Get-NodeText $viewdata "viewid"
                $safeGroup = Get-SafeFileName (Get-NodeText $viewdata "viewgroupname")
                $safeTitle = Get-SafeFileName (Get-NodeText $viewdata "ViewTitle")
                $viewDir   = Join-Path $tempStage "$safeGroup\${safeTitle}_${vidKey}"

                if (-not (Test-Path $viewDir)) {
                    New-Item -ItemType Directory -Path $viewDir -Force | Out-Null
                }

                $viewdata | Export-Clixml -Path (Join-Path $viewDir "ViewData.xml")

                if ($resourcesByView.ContainsKey($vidKey)) {
                    foreach ($res in $resourcesByView[$vidKey]) {
                        $sb     = [System.Text.StringBuilder]::new()
                        $eName  = [System.Security.SecurityElement]::Escape([string]$res.ResourceName)
                        $eFile  = [System.Security.SecurityElement]::Escape([string]$res.ResourceFile)
                        $eTitle = [System.Security.SecurityElement]::Escape([string]$res.ResourceTitle)
                        $eSub   = [System.Security.SecurityElement]::Escape([string]$res.ResourceSubTitle)

                        [void]$sb.AppendLine("<resource name=`"$eName`" file=`"$eFile`" column=`"$($res.ViewColumn)`" position=`"$($res.Position)`" title=`"$eTitle`" subtitle=`"$eSub`">")
                        [void]$sb.AppendLine("<properties>")

                        $ridKey = [string]$res.ResourceID
                        if ($propsByResource.ContainsKey($ridKey)) {
                            foreach ($prop in $propsByResource[$ridKey]) {
                                $pName = Get-NodeText $prop "PropertyName"
                                $pVal  = Get-NodeText $prop "PropertyValue"
                                $encodedVal = [System.Security.SecurityElement]::Escape($pVal) -replace "`r?`n", "&#xA;"
                                [void]$sb.AppendLine("<property name=`"$pName`" value=`"$encodedVal`" />")
                            }
                        }

                        [void]$sb.Append("</properties></resource>")

                        $safeResTitle = Get-SafeFileName ([string]$res.ResourceTitle)
                        $resFile      = Join-Path $viewDir "${safeResTitle}_$($res.ResourceID).xml"
                        $sb.ToString() | Export-Clixml -Path $resFile
                        $exportedResources++
                    }
                }
            }

            if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
            [System.IO.Compression.ZipFile]::CreateFromDirectory($tempStage, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)
        } finally {
            if (Test-Path $tempStage) {
                Remove-Item -Path $tempStage -Recurse -Force -ErrorAction SilentlyContinue
            }
        }

        $zipInfo = Get-Item $zipPath
        Write-SwHubLog -ModuleName $modName -Level SUCCESS -SuppressConsole:$quietMode -Message "Exported $($viewsToExport.Count) view(s) ($exportedResources resources) to $zipName ($([math]::Round($zipInfo.Length / 1KB, 1)) KB)."

        $payload = [PSCustomObject]@{
            Action        = 'ExportViews'
            ArchiveName   = $zipName
            ArchivePath   = $zipPath
            SizeKB        = [math]::Round($zipInfo.Length / 1KB, 2)
            ViewCount     = $viewsToExport.Count
            ResourceCount = $exportedResources
        }
    }

    # ------------------------------------------------------------------
    # ACTION 3: LIST LOCAL ZIP ARCHIVES IN exports\views\
    # ------------------------------------------------------------------
    'ListArchives' {
        $zips = @(Get-ChildItem -Path $ArchivesDir -Filter "*.zip" -File |
            Sort-Object LastWriteTime -Descending |
            ForEach-Object {
                [PSCustomObject]@{
                    name     = $_.Name
                    sizeKB   = [math]::Round($_.Length / 1KB, 2)
                    modified = $_.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss")
                }
            })

        $payload = [PSCustomObject]@{
            Action      = 'ListArchives'
            ArchivesDir = $ArchivesDir
            Count       = $zips.Count
            Archives    = $zips
        }
    }

    # ------------------------------------------------------------------
    # ACTION 4: DRY-RUN PREVIEW OF A ZIP ARCHIVE AGAINST LIVE ORION
    # ------------------------------------------------------------------
    'PreviewArchive' {
        $zipPath = Get-ArchiveSafePath -Name $ArchiveName
        $swis    = Ensure-SwisConn

        $archiveViews = @(Read-ArchiveViews -ZipPath $zipPath)
        $liveViews    = @(Get-SwisData -SwisConnection $swis -Query "SELECT ViewID, ViewTitle, ViewGroupName FROM Orion.Views")

        # Build fast lookup key: "Group|Title" (case-insensitive)
        $liveMap = @{}
        foreach ($lv in $liveViews) {
            $lg = if ($lv.ViewGroupName) { ([string]$lv.ViewGroupName).Trim() } else { "" }
            $lt = if ($lv.ViewTitle) { ([string]$lv.ViewTitle).Trim() } else { "" }
            $k  = "$($lg.ToLowerInvariant())|$($lt.ToLowerInvariant())"
            if (-not $liveMap.ContainsKey($k)) { $liveMap[$k] = [int]$lv.ViewID }
        }

        $previewRows = [System.Collections.Generic.List[object]]::new()
        foreach ($av in $archiveViews) {
            $k = "$($av.ViewGroupName.Trim().ToLowerInvariant())|$($av.ViewTitle.Trim().ToLowerInvariant())"
            $exists   = $liveMap.ContainsKey($k)
            $liveId   = if ($exists) { $liveMap[$k] } else { $null }

            $previewRows.Add([PSCustomObject]@{
                Key            = $av.Key
                ArchiveViewID  = $av.ViewID
                ViewGroupName  = if ($av.ViewGroupName) { $av.ViewGroupName } else { "NoViewGroup" }
                ViewTitle      = $av.ViewTitle
                ViewType       = $av.ViewType
                ResourceCount  = $av.ResourceCount
                HasCondition   = (-not [string]::IsNullOrWhiteSpace($av.Condition))
                ExistsInOrion  = $exists
                ExistingViewID = $liveId
                Status         = if ($exists) { "EXISTS" } else { "NEW" }
                Message        = if ($exists) { "Matches live ViewID $liveId" } else { "Will be created as a new view" }
            })
        }

        Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "Dry-Run previewed '$ArchiveName': $($previewRows.Count) view(s) inspected."
        $payload = [PSCustomObject]@{
            Action      = 'PreviewArchive'
            ArchiveName = [System.IO.Path]::GetFileName($zipPath)
            Count       = $previewRows.Count
            Views       = @($previewRows)
        }
    }

    # ------------------------------------------------------------------
    # ACTION 5: SELECTIVE COMMIT IMPORT FROM ZIP ARCHIVE
    # ------------------------------------------------------------------
    'ImportViews' {
        if (-not $Commit) {
            throw "ImportViews requires -Commit to modify Orion. Use -Action PreviewArchive for Dry-Run inspection."
        }

        $zipPath = Get-ArchiveSafePath -Name $ArchiveName
        $keys    = @($SelectedKeys | Where-Object { -not [string]::IsNullOrWhiteSpace($_) } | Select-Object -Unique)
        if ($keys.Count -eq 0) {
            throw "No views selected for import."
        }

        $swis         = Ensure-SwisConn
        $archiveViews = @(Read-ArchiveViews -ZipPath $zipPath)
        $keySet       = [System.Collections.Generic.HashSet[string]]::new([string[]]$keys, [System.StringComparer]::OrdinalIgnoreCase)
        $selected     = @($archiveViews | Where-Object { $keySet.Contains($_.Key) })

        if ($selected.Count -eq 0) {
            throw "None of the selected view keys were found inside '$ArchiveName'."
        }

        $now     = Get-Date -Format "yyyyMMdd_HHmm"
        $results = [System.Collections.Generic.List[object]]::new()

        foreach ($view in $selected) {
            try {
                $safeSqlTitle = ($view.ViewTitle -replace "'", "''")
                $safeSqlGroup = ($view.ViewGroupName -replace "'", "''")

                if ([string]::IsNullOrWhiteSpace($safeSqlGroup)) {
                    $existingView = Get-SwisData -SwisConnection $swis -Query "SELECT TOP 1 ViewID, Uri FROM Orion.Views v WHERE v.ViewTitle = '$safeSqlTitle' AND v.ViewGroupName IS NULL"
                    $viewGroupId  = $null
                } else {
                    $existingView = Get-SwisData -SwisConnection $swis -Query "SELECT TOP 1 ViewID, Uri FROM Orion.Views v WHERE v.ViewTitle = '$safeSqlTitle' AND v.ViewGroupName = '$safeSqlGroup'"
                    $viewGroupId  = Get-SwisData -SwisConnection $swis -Query "SELECT DISTINCT TOP 1 ViewGroup FROM Orion.Views v WHERE v.ViewGroupName = '$safeSqlGroup'"
                    if (-not $viewGroupId) {
                        $viewGroupId = Get-SwisData -SwisConnection $swis -Query "SELECT MIN(ViewGroup+1) AS Nextgroup FROM Orion.Views WHERE ViewGroup IS NOT NULL AND ViewGroup+1 NOT IN (SELECT DISTINCT ViewGroup FROM Orion.Views WHERE ViewGroup IS NOT NULL)"
                    }
                }

                $modeToRun   = "CreateNew"
                $targetTitle = $view.ViewTitle
                $viewId      = $null

                if ($existingView) {
                    $viewId = [int]$existingView.ViewID
                    switch ($ConflictPolicy) {
                        'Skip' {
                            $results.Add([PSCustomObject]@{
                                Key        = $view.Key
                                ViewTitle  = $view.ViewTitle
                                Status     = 'SKIPPED'
                                NewViewID  = $viewId
                                Message    = "Already exists (ViewID $viewId) - skipped per policy."
                            })
                            continue
                        }
                        'CreateCopy' {
                            $targetTitle = "$($view.ViewTitle)_Restored_$now"
                            $modeToRun   = "CreateNew"
                        }
                        'Add' {
                            $modeToRun = "Add"
                        }
                        'Replace' {
                            $oldResources = @(Get-SwisData -SwisConnection $swis -Query "SELECT Uri FROM Orion.Resources WHERE ViewID = $viewId")
                            foreach ($oldUri in $oldResources) {
                                Remove-SwisObject -SwisConnection $swis -Uri $oldUri | Out-Null
                            }
                            $modeToRun = "Replace"
                        }
                    }
                }

                if ($modeToRun -eq "CreateNew") {
                    $viewProps = @{
                        "ViewGroup"               = "$viewGroupId"
                        "ViewGroupName"           = "$($view.ViewGroupName)"
                        "ViewKey"                 = "$($view.ViewKey)"
                        "ViewTitle"               = "$targetTitle"
                        "ViewType"                = "$($view.ViewType)"
                        "ViewGroupPosition"       = "$($view.ViewGroupPosition)"
                        "ViewIcon"                = "$($view.ViewIcon)"
                        "Columns"                 = "$($view.Columns)"
                        "Column1Width"            = "$($view.Column1Width)"
                        "Column2Width"            = "$($view.Column2Width)"
                        "Column3Width"            = "$($view.Column3Width)"
                        "Column4Width"            = "$($view.Column4Width)"
                        "Column5Width"            = "$($view.Column5Width)"
                        "Column6Width"            = "$($view.Column6Width)"
                        "System"                  = if ($view.System) { "$($view.System)" } else { "N" }
                        "Customizable"            = "$($view.Customizable)"
                        "NOCView"                 = "$($view.NOCView)"
                        "NOCViewRotationInterval" = "$($view.NOCViewRotationInterval)"
                    }
                    $newUri = New-SwisObject -SwisConnection $swis -EntityType "Orion.Views" -Properties $viewProps
                    $viewId = [int](Get-SwisData -SwisConnection $swis -Query "SELECT ViewID FROM Orion.Views WHERE Uri = '$newUri'")
                }

                $addedRes = 0
                foreach ($r in @($view.Resources)) {
                    $cleanXml = [string]$r.ResourceProperties
                    if ($cleanXml -match 'ampersand|doublequotes|linebreak') {
                        $cleanXml = $cleanXml -replace 'ampersand', '&amp;'
                        $cleanXml = $cleanXml -replace 'doublequotes', '&quot;'
                        $cleanXml = $cleanXml -replace 'linebreak', '&#xA;'
                    }
                    Invoke-SwisVerb -SwisConnection $swis -EntityName 'Orion.Views' -Verb 'AddResourceToView' -Arguments @($viewId, $cleanXml) | Out-Null
                    $addedRes++
                }

                $condNote = ""
                if (-not [string]::IsNullOrWhiteSpace($view.Condition)) {
                    try {
                        $safeCond = ($view.Condition -replace "'", "''")
                        $sqlCond  = Invoke-SwisVerb -SwisConnection $swis -EntityName 'Orion.Reporting' -Verb 'ExecuteSQL' -Arguments @("SELECT condition FROM [dbo].[ViewConditions] WHERE viewid = $viewId")
                        if (-not $sqlCond.ChildNodes.DocumentElement.ExecuteSQLResults) {
                            Invoke-SwisVerb -SwisConnection $swis -EntityName 'Orion.Reporting' -Verb 'ExecuteSQL' -Arguments @("INSERT INTO [dbo].[ViewConditions] VALUES ($viewId, '$safeCond')") | Out-Null
                        } else {
                            Invoke-SwisVerb -SwisConnection $swis -EntityName 'Orion.Reporting' -Verb 'ExecuteSQL' -Arguments @("UPDATE [ViewConditions] SET condition = '$safeCond' WHERE viewid = $viewId") | Out-Null
                        }
                    } catch {
                        $condNote = " (Note: ViewCondition skipped - read-only SQL role)"
                    }
                }

                $results.Add([PSCustomObject]@{
                    Key       = $view.Key
                    ViewTitle = $targetTitle
                    Status    = 'IMPORTED'
                    NewViewID = $viewId
                    Message   = "Mode: $modeToRun -> ViewID $viewId ($addedRes resources)$condNote"
                })
                Write-SwHubLog -ModuleName $modName -Level SUCCESS -SuppressConsole:$quietMode -Message "Imported view '$targetTitle' (ViewID $viewId, $addedRes resources, mode=$modeToRun)."
            } catch {
                $err = $_.Exception.Message
                $results.Add([PSCustomObject]@{
                    Key       = $view.Key
                    ViewTitle = $view.ViewTitle
                    Status    = 'FAILED'
                    NewViewID = $null
                    Message   = $err
                })
                Write-SwHubLog -ModuleName $modName -Level ERROR -SuppressConsole:$quietMode -Message "Failed importing view '$($view.ViewTitle)': $err"
            }
        }

        $importedCount = @($results | Where-Object { $_.Status -eq 'IMPORTED' }).Count
        $skippedCount  = @($results | Where-Object { $_.Status -eq 'SKIPPED' }).Count
        $failedCount   = @($results | Where-Object { $_.Status -eq 'FAILED' }).Count

        $payload = [PSCustomObject]@{
            Action        = 'ImportViews'
            ArchiveName   = [System.IO.Path]::GetFileName($zipPath)
            Policy        = $ConflictPolicy
            ImportedCount = $importedCount
            SkippedCount  = $skippedCount
            FailedCount   = $failedCount
            Results       = @($results)
        }
    }
}
#endregion 02. ACTION DISPATCHER

#region 03. OUTPUT
if ($PassThru) {
    return $payload
} elseif ($AsJson) {
    return ($payload | ConvertTo-Json -Depth 6)
} else {
    $payload | Format-List
}
#endregion 03. OUTPUT