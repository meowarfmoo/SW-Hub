#HUB_META_NAME: Discover & Add Up/Up Interfaces (With Description)
#HUB_META_CATEGORY: Interfaces
#HUB_META_VERSION: 1.2.1
#HUB_META_DESC: Discovers unmonitored interfaces on Up SNMP node(s) and adds ONLY those that are Up/Up AND have an actual interface description.
#HUB_META_AUTHOR: wluther
#HUB_META_THWACK: https://thwack.solarwinds.com/members/wluther
#HUB_META_GITHUB: https://github.com/meowarfmoo/SW-Hub
#HUB_META_UPDATED: 2026-12-25
#HUB_META_CREDITS: Conceived by wluther; co-piloted with G3-M1N1.

# ==============================================================================
# modules/Interfaces/Discover-UpInterfaces.ps1
# "I love it when a plan comes together." - Hannibal Smith, probably talking about SNMP.
# v1.2.1: Skips Down nodes automatically and null-guards RemoveChild on empty payloads.
# ==============================================================================

#region 01. PARAMETERS & INITIALIZATION
[CmdletBinding()]
param(
    [string]$CaptionLike,
    [string]$Vendor,
    [string]$ModelLike,
    [string]$FirmwareLike,
    [int[]]$NodeIds,
    [string[]]$OnlyKeys,
    [hashtable]$CustomProperties,
    [ValidateSet('Auto', 'Local', 'Remote')] [string]$Mode,
    $SwisConnection,
    [switch]$Commit,
    [switch]$AsJson,
    [switch]$PassThru
)

Import-Module "$PSScriptRoot\..\..\core\SwHub.Core.psm1" -Force
$modName   = "Discover-UpInterfaces"
$quietMode = [bool]($AsJson -or $PassThru)
$modeLabel = if ($Commit) { "COMMIT" } else { "DRY-RUN" }

if ($SwisConnection) {
    $swis = $SwisConnection
} else {
    $connectParams = @{ NonInteractive = $quietMode }
    if ($Mode) { $connectParams.Mode = $Mode }
    $swis = Connect-SwHub @connectParams
}
#endregion 01. PARAMETERS & INITIALIZATION

#region 02. HELPER FUNCTIONS
function Test-HasInterfaceDescription {
    param([string]$Caption)
    if ([string]::IsNullOrWhiteSpace($Caption)) { return $false }

    if ($Caption -match '(?i)(-mpls layer|-802\.1Q|unrouted VLAN)') {
        return $false
    }

    if ($Caption -match '(?:\s·\s|\s-\s)(.+)$') {
        $desc = $Matches[1].Trim()
        if ([string]::IsNullOrWhiteSpace($desc)) { return $false }

        if ($desc -match '^(?i)(Te|Ten|Gi|Gig|Fa|Hu|Fo|Tw|Twe|Et|Eth|Po|Lo|Vl|Se|Tu|Be|Mg|Ap)\d+([/\.:]\d+)*$') {
            return $false
        }
        return $true
    }
    return $false
}
#endregion 02. HELPER FUNCTIONS

#region 03. NODE TARGETING
if ($NodeIds -and $NodeIds.Count -gt 0) {
    $idList = ($NodeIds | ForEach-Object { [int]$_ } | Select-Object -Unique) -join ','
    $nodes  = @(Get-SwisData -SwisConnection $swis -Query @"
SELECT N.NodeID, N.Caption, N.IPAddress, N.Vendor, N.MachineType, N.IOSVersion, N.Status
FROM Orion.Nodes AS N
WHERE N.NodeID IN ($idList) AND N.Status = 1
ORDER BY N.Caption
"@)
} else {
    # Targets Up SNMP nodes only (Status = 1) and supports Boolean AND/OR/NOT + [0-9] ranges.
    $nodes = @(Get-SwHubTargetNodes -Swis $swis `
        -CaptionLike $CaptionLike `
        -Vendor $Vendor `
        -ModelLike $ModelLike `
        -FirmwareLike $FirmwareLike `
        -CustomProperties $CustomProperties)
}

if (-not $nodes -or $nodes.Count -eq 0) {
    Write-SwHubLog -ModuleName $modName -Level WARN -SuppressConsole:$quietMode -Message "No matching Up SNMP nodes found."
    $emptyPayload = [PSCustomObject]@{
        Mode      = $modeLabel
        NodeCount = 0
        Count     = 0
        Results   = @()
    }
    if ($PassThru) { return $emptyPayload }
    if ($AsJson)   { return ($emptyPayload | ConvertTo-Json -Depth 5) }
    return
}

Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "Targeted $($nodes.Count) Up node(s). Mode: $(if ($Commit) {'COMMIT (LIVE)'} else {'DRY-RUN (PREVIEW)'})"

$onlyKeySet = $null
if ($OnlyKeys -and $OnlyKeys.Count -gt 0) {
    $onlyKeySet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($k in $OnlyKeys) { [void]$onlyKeySet.Add([string]$k) }
}
#endregion 03. NODE TARGETING

#region 04. DISCOVERY, FILTERING & OPTIONAL COMMIT
$summary = [System.Collections.Generic.List[object]]::new()

foreach ($node in $nodes) {
    Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "Scanning $($node.Caption) (NodeID: $($node.NodeID)) with the tricorder..."

    try {
        $discovered = Invoke-SwisVerb $swis "Orion.NPM.Interfaces" "DiscoverInterfacesOnNode" @($node.NodeID)
    } catch {
        Write-SwHubLog -ModuleName $modName -Level ERROR -SuppressConsole:$quietMode -Message "Discovery failed on $($node.Caption) (He's dead, Jim): $_"
        continue
    }

    if (-not $discovered -or $discovered.Result -ne "Succeed" -or -not $discovered.DiscoveredInterfaces) {
        $resText = if ($discovered -and $discovered.Result) { $discovered.Result } else { "Empty/Timeout" }
        Write-SwHubLog -ModuleName $modName -Level WARN -SuppressConsole:$quietMode -Message "Discovery returned '$resText' on $($node.Caption). Moving on."
        continue
    }

    # Null-filter so an empty XML node never passes $null into RemoveChild().
    $allIfaces = @($discovered.DiscoveredInterfaces.DiscoveredLiteInterface | Where-Object { $null -ne $_ })
    if ($allIfaces.Count -eq 0) {
        Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "  -> 0 interfaces returned by SNMP on $($node.Caption)."
        continue
    }

    $toAdd = [System.Collections.Generic.List[object]]::new()

    foreach ($iface in $allIfaces) {
        $capText   = if ($iface.Caption -and $null -ne $iface.Caption.InnerText) { $iface.Caption.InnerText } else { [string]$iface.Caption }
        $key       = "$($node.NodeID):$($iface.ifIndex)"
        $isNew     = ([int]$iface.InterfaceID -eq 0)
        $isAdminUp = ([int]$iface.ifAdminStatus -eq 1)
        $isOperUp  = ([int]$iface.ifOperStatus -eq 1)
        $hasDesc   = Test-HasInterfaceDescription -Caption $capText
        $isAllowed = ($null -eq $onlyKeySet) -or $onlyKeySet.Contains($key)

        if ($isNew -and $isAdminUp -and $isOperUp -and $hasDesc -and $isAllowed) {
            $toAdd.Add([PSCustomObject]@{
                Key         = $key
                Node        = $node.Caption
                NodeID      = [int]$node.NodeID
                IPAddress   = $node.IPAddress
                Vendor      = $node.Vendor
                ifIndex     = [int]$iface.ifIndex
                Caption     = $capText
                AdminStatus = [int]$iface.ifAdminStatus
                OperStatus  = [int]$iface.ifOperStatus
                Status      = $modeLabel
                Message     = if ($Commit) { "" } else { "Ready for commit" }
            })
        } else {
            if ($iface.ParentNode) {
                $iface.ParentNode.RemoveChild($iface) | Out-Null
            }
        }
    }

    if ($toAdd.Count -eq 0) {
        Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "  -> 0 matching new Up/Up interfaces on $($node.Caption)."
        continue
    }

    if ($Commit) {
        try {
            $addRes = Invoke-SwisVerb $swis "Orion.NPM.Interfaces" "AddInterfacesOnNode" @($node.NodeID, $discovered.DiscoveredInterfaces, "AddDefaultPollers")
            if ($addRes.Result -eq "Succeed") {
                foreach ($row in $toAdd) {
                    $row.Status  = "ADDED"
                    $row.Message = "Added with default pollers"
                }
                Write-SwHubLog -ModuleName $modName -Level SUCCESS -SuppressConsole:$quietMode -Message "  -> Added $($toAdd.Count) interface(s) to $($node.Caption). (Result: $($addRes.Result))"
            } else {
                foreach ($row in $toAdd) {
                    $row.Status  = "FAILED"
                    $row.Message = "Orion returned: $($addRes.Result)"
                }
                Write-SwHubLog -ModuleName $modName -Level WARN -SuppressConsole:$quietMode -Message "  -> AddInterfacesOnNode returned '$($addRes.Result)' on $($node.Caption). Check Orion logs."
            }
        } catch {
            $errText = $_.Exception.Message
            foreach ($row in $toAdd) {
                $row.Status  = "FAILED"
                $row.Message = $errText
            }
            Write-SwHubLog -ModuleName $modName -Level ERROR -SuppressConsole:$quietMode -Message "  -> Failed adding interfaces to $($node.Caption) (Game over, man!): $errText"
        }
    } else {
        Write-SwHubLog -ModuleName $modName -Level WARN -SuppressConsole:$quietMode -Message "  -> [DRY-RUN] Would add $($toAdd.Count) interface(s) to $($node.Caption)."
    }

    foreach ($row in $toAdd) { $summary.Add($row) }
}
#endregion 04. DISCOVERY, FILTERING & OPTIONAL COMMIT

#region 05. OUTPUT DISPATCH
$resultPayload = [PSCustomObject]@{
    Mode      = $modeLabel
    NodeCount = $nodes.Count
    Count     = $summary.Count
    Results   = @($summary)
}

if ($PassThru) {
    return $resultPayload
} elseif ($AsJson) {
    return ($resultPayload | ConvertTo-Json -Depth 5)
} elseif ($summary.Count -gt 0) {
    $summary | Select-Object Node, NodeID, ifIndex, Caption, Status | Format-Table -AutoSize
}
#endregion 05. OUTPUT DISPATCH