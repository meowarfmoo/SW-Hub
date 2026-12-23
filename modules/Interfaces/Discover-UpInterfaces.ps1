#HUB_META_NAME: Discover & Add Up/Up Interfaces (With Description)
#HUB_META_CATEGORY: Interfaces
#HUB_META_VERSION: 1.1.1
#HUB_META_DESC: Discovers unmonitored interfaces on selected node(s) and adds ONLY those that are Up/Up AND have an actual interface description.

# ==============================================================================
# "I love it when a plan comes together." - Hannibal Smith, probably talking about SNMP
# ==============================================================================

[CmdletBinding()]
param(
    [string]$CaptionLike,
    [string]$Vendor,
    [string]$ModelLike,
    [string]$FirmwareLike,
    [hashtable]$CustomProperties,
    [ValidateSet('Auto', 'Local', 'Remote')] [string]$Mode,
    [switch]$Commit, # Omit -Commit to stay in Holodeck safety-protocols-ON mode (Dry-Run)
    [switch]$AsJson  # Outputs clean JSON for the future Web UI instead of a console table
)

Import-Module "$PSScriptRoot\..\..\core\SwHub.Core.psm1" -Force
$modName = "Discover-UpInterfaces"

# Connect using Auto, Local, or Remote mode (NonInteractive automatically engages if -AsJson is used)
$connectParams = @{ NonInteractive = $AsJson }
if ($Mode) { $connectParams.Mode = $Mode }
$swis = Connect-SwHub @connectParams

# 1. Lock phasers on target nodes
$nodes = Get-SwHubTargetNodes -Swis $swis `
    -CaptionLike $CaptionLike `
    -Vendor $Vendor `
    -ModelLike $ModelLike `
    -FirmwareLike $FirmwareLike `
    -CustomProperties $CustomProperties

if (-not $nodes -or $nodes.Count -eq 0) {
    # "We ain't found sh*t!" - Spaceballs desert-combing energy
    Write-SwHubLog -ModuleName $modName -Level WARN -SuppressConsole:$AsJson -Message "No matching SNMP nodes found."
    if ($AsJson) {
        [PSCustomObject]@{ Mode = if ($Commit) { "COMMIT" } else { "DRY-RUN" }; Count = 0; Results = @() } | ConvertTo-Json -Depth 4
    }
    return
}

Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$AsJson -Message "Targeted $($nodes.Count) node(s). Mode: $(if ($Commit) {'COMMIT (LIVE)'} else {'DRY-RUN (PREVIEW)'})"

# Helper: SolarWinds doesn't give us a clean ifAlias field during discovery,
# because why make life easy when we can parse a middle-dot or hyphen like it's 1994?
function Test-HasInterfaceDescription {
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

$summary = @()

foreach ($node in $nodes) {
    Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$AsJson -Message "Scanning $($node.Caption) (NodeID: $($node.NodeID)) with the tricorder..."

    try {
        # Ask Orion to poke the device via SNMP and see what's hiding in the shadows.
        $discovered = Invoke-SwisVerb $swis "Orion.NPM.Interfaces" "DiscoverInterfacesOnNode" @($node.NodeID)
    } catch {
        Write-SwHubLog -ModuleName $modName -Level ERROR -SuppressConsole:$AsJson -Message "Discovery failed on $($node.Caption) (He's dead, Jim): $_"
        continue
    }

    if ($discovered.Result -ne "Succeed") {
        Write-SwHubLog -ModuleName $modName -Level WARN -SuppressConsole:$AsJson -Message "Discovery returned '$($discovered.Result)' on $($node.Caption). Moving on."
        continue
    }

    # Iterate through the XML payload and Thanos-snap anything that doesn't meet our rules.
    $allIfaces = @($discovered.DiscoveredInterfaces.DiscoveredLiteInterface)
    $toAdd     = @()

    foreach ($iface in $allIfaces) {
        $isNew      = ([int]$iface.InterfaceID -eq 0)   # Not already monitored
        $isAdminUp  = ([int]$iface.ifAdminStatus -eq 1) # Admin Up
        $isOperUp   = ([int]$iface.ifOperStatus -eq 1)  # Oper Up
        $hasDesc    = Test-HasInterfaceDescription -Caption $iface.Caption.InnerText

        if ($isNew -and $isAdminUp -and $isOperUp -and $hasDesc) {
            # "You shall pass!" - Up/Up AND has an actual description.
            $toAdd += [PSCustomObject]@{
                Node        = $node.Caption
                NodeID      = $node.NodeID
                ifIndex     = $iface.ifIndex
                Caption     = $iface.Caption.InnerText
                AdminStatus = $iface.ifAdminStatus
                OperStatus  = $iface.ifOperStatus
            }
        } else {
            # No description, virtual noise, or not Up/Up? Straight to the Phantom Zone.
            $discovered.DiscoveredInterfaces.RemoveChild($iface) | Out-Null
        }
    }

    if ($toAdd.Count -eq 0) {
        Write-SwHubLog -ModuleName $modName -Level INFO -SuppressConsole:$AsJson -Message "  -> 0 new Up/Up interfaces with descriptions on $($node.Caption)."
        continue
    }

    $summary += $toAdd

    if ($Commit) {
        try {
            # Punch it, Chewie! Committing the surviving interfaces to Orion.
            $addRes = Invoke-SwisVerb $swis "Orion.NPM.Interfaces" "AddInterfacesOnNode" @($node.NodeID, $discovered.DiscoveredInterfaces, "AddDefaultPollers")
            if ($addRes.Result -eq "Succeed") {
                Write-SwHubLog -ModuleName $modName -Level SUCCESS -SuppressConsole:$AsJson -Message "  -> Added $($toAdd.Count) interface(s) to $($node.Caption). (Result: $($addRes.Result))"
            } else {
                Write-SwHubLog -ModuleName $modName -Level WARN -SuppressConsole:$AsJson -Message "  -> AddInterfacesOnNode returned '$($addRes.Result)' on $($node.Caption). Check Orion logs."
            }
        } catch {
            Write-SwHubLog -ModuleName $modName -Level ERROR -SuppressConsole:$AsJson -Message "  -> Failed adding interfaces to $($node.Caption) (Game over, man!): $_"
        }
    } else {
        Write-SwHubLog -ModuleName $modName -Level WARN -SuppressConsole:$AsJson -Message "  -> [DRY-RUN] Would add $($toAdd.Count) interface(s) to $($node.Caption)."
    }
}

if ($AsJson) {
    # Handing clean JSON back to the future Web UI. "Resistance is futile."
    [PSCustomObject]@{
        Mode    = if ($Commit) { "COMMIT" } else { "DRY-RUN" }
        Count   = $summary.Count
        Results = $summary
    } | ConvertTo-Json -Depth 4
} elseif ($summary.Count -gt 0) {
    # Behold the loot table.
    $summary | Format-Table -AutoSize
}