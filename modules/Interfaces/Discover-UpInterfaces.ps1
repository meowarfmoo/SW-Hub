#HUB_META_NAME: Discover & Add Up/Up Interfaces (With Description)
#HUB_META_CATEGORY: Interfaces
#HUB_META_VERSION: 1.2.0
#HUB_META_DESC: Discovers unmonitored interfaces on selected node(s) and adds ONLY those that are Up/Up AND have an actual interface description.

# ==============================================================================
# modules/Interfaces/Discover-UpInterfaces.ps1
# "I love it when a plan comes together." - Hannibal Smith, probably talking about SNMP.
# Now with #regions, selective Web UI commits, and 100% less accidental prod carnage.
# ==============================================================================

#region 01. PARAMETERS & INITIALIZATION
[CmdletBinding()]
param(
    [string]$CaptionLike,
    [string]$Vendor,
    [string]$ModelLike,
    [string]$FirmwareLike,
    [int[]]$NodeIds,             # Optional direct NodeID list (used by Web UI selective commits)
    [string[]]$OnlyKeys,         # Optional "NodeID:ifIndex" allowlist so only checked rows commit
    [hashtable]$CustomProperties,
    [ValidateSet('Auto', 'Local', 'Remote')] [string]$Mode,
    $SwisConnection,             # Optional active SWIS session passed in from Start-SwHubWeb.ps1
    [switch]$Commit,             # Omit -Commit to stay in Holodeck safety-protocols-ON mode (Dry-Run)
    [switch]$AsJson,             # Outputs clean JSON for external/CLI integrations
    [switch]$PassThru            # Returns raw PSCustomObject directly to in-process Web UI callers
)

Import-Module "$PSScriptRoot\..\..\core\SwHub.Core.psm1" -Force
$modName   = "Discover-UpInterfaces"
$quietMode = [bool]($AsJson -or $PassThru)
$modeLabel = if ($Commit) { "COMMIT" } else { "DRY-RUN" }

# Reuse the Web Hub's active SWIS session if supplied; otherwise dial Orion via SwHub.Core.psm1.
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
    # SolarWinds doesn't hand us a clean ifAlias field during discovery,
    # because why make life easy when we can parse a middle-dot or hyphen like it's 1994?
    param([string]$Caption)
    if ([string]::IsNullOrWhiteSpace($Caption)) { return $false }

    # Skip Cisco virtual sub-layers (e.g. "-mpls layer", "-802.1Q"). These are not the droids you're looking for.
    if ($Caption -match '(?i)(-mpls layer|-802\.1Q|unrouted VLAN)') {
        return $false
    }

    # SolarWinds typically formats Caption as "<ifName> · <ifAlias>" or "<ifName> - <ifAlias>"
    if ($Caption -match '(?:\s·\s|\s-\s)(.+)$') {
        $desc = $Matches[1].Trim()
        if ([string]::IsNullOrWhiteSpace($desc)) { return $false }

        # Cisco fallback trap: when ifAlias is blank, SolarWinds stitches "<ifDescr> - <ifName>"
        # (e.g. "TenGigabitEthernet1/1/1 - Te1/1/1"). Reject if the right side is just a bare Cisco abbreviation.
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
    # Direct NodeID targeting (strictly cast to ints—zero SWQL injection risk).
    $idList = ($NodeIds | ForEach-Object { [int]$_ } | Select-Object -Unique) -join ','
    $nodes  = @(Get-SwisData -SwisConnection $swis -Query @"
SELECT N.NodeID, N.Caption, N.IPAddress, N.Vendor, N.MachineType, N.IOSVersion
FROM Orion.Nodes AS N
WHERE N.NodeID IN ($idList)
ORDER BY N.Caption
"@)
} else {
    # Lock phasers on target nodes via the shared SwHub.Core targeting matrix.
    $nodes = @(Get-SwHubTargetNodes -Swis $swis `
        -CaptionLike $CaptionLike `
        -Vendor $Vendor `
        -ModelLike $ModelLike `
        -FirmwareLike $FirmwareLike `
        -CustomProperties $CustomProperties)
}

if (-not $nodes -or $nodes.Count -eq 0) {
    # "We ain't found sh*t!" - Spaceballs desert-combing energy
    Write-SwHubLog -ModuleName $modName -Level WARN -SuppressConsole:$quietMode -Message "No matching SNMP nodes found."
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

Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "Targeted $($nodes.Count) node(s). Mode: $(if ($Commit) {'COMMIT (LIVE)'} else {'DRY-RUN (PREVIEW)'})"

# Build optional selective-commit allowlist ("NodeID:ifIndex")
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
        # Ask Orion to poke the device via SNMP and see what's hiding in the shadows.
        $discovered = Invoke-SwisVerb $swis "Orion.NPM.Interfaces" "DiscoverInterfacesOnNode" @($node.NodeID)
    } catch {
        Write-SwHubLog -ModuleName $modName -Level ERROR -SuppressConsole:$quietMode -Message "Discovery failed on $($node.Caption) (He's dead, Jim): $_"
        continue
    }

    if ($discovered.Result -ne "Succeed") {
        Write-SwHubLog -ModuleName $modName -Level WARN -SuppressConsole:$quietMode -Message "Discovery returned '$($discovered.Result)' on $($node.Caption). Moving on."
        continue
    }

    # Iterate through the XML payload and Thanos-snap anything that doesn't meet our rules.
    $allIfaces = @($discovered.DiscoveredInterfaces.DiscoveredLiteInterface)
    $toAdd     = [System.Collections.Generic.List[object]]::new()

    foreach ($iface in $allIfaces) {
        $key        = "$($node.NodeID):$($iface.ifIndex)"
        $isNew      = ([int]$iface.InterfaceID -eq 0)   # Not already monitored
        $isAdminUp  = ([int]$iface.ifAdminStatus -eq 1) # Admin Up
        $isOperUp   = ([int]$iface.ifOperStatus -eq 1)  # Oper Up
        $hasDesc    = Test-HasInterfaceDescription -Caption $iface.Caption.InnerText
        $isAllowed  = ($null -eq $onlyKeySet) -or $onlyKeySet.Contains($key)

        if ($isNew -and $isAdminUp -and $isOperUp -and $hasDesc -and $isAllowed) {
            # "You shall pass!" - Up/Up, has a real description, and survived any UI checkbox filter.
            $toAdd.Add([PSCustomObject]@{
                Key         = $key
                Node        = $node.Caption
                NodeID      = [int]$node.NodeID
                IPAddress   = $node.IPAddress
                Vendor      = $node.Vendor
                ifIndex     = [int]$iface.ifIndex
                Caption     = $iface.Caption.InnerText
                AdminStatus = [int]$iface.ifAdminStatus
                OperStatus  = [int]$iface.ifOperStatus
                Status      = $modeLabel
                Message     = if ($Commit) { "" } else { "Ready for commit" }
            })
        } else {
            # No description, virtual noise, unchecked in UI, or not Up/Up? Straight to the Phantom Zone.
            $discovered.DiscoveredInterfaces.RemoveChild($iface) | Out-Null
        }
    }

    if ($toAdd.Count -eq 0) {
        Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$quietMode -Message "  -> 0 matching new Up/Up interfaces on $($node.Caption)."
        continue
    }

    if ($Commit) {
        try {
            # Punch it, Chewie! Committing ONLY the surviving interfaces to Orion.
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
    # Handing clean JSON back to external callers. "Resistance is futile."
    return ($resultPayload | ConvertTo-Json -Depth 5)
} elseif ($summary.Count -gt 0) {
    # Behold the loot table.
    $summary | Select-Object Node, NodeID, ifIndex, Caption, Status | Format-Table -AutoSize
}
#endregion 05. OUTPUT DISPATCH