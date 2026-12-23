# ==============================================================================
# web/Start-SwHubWeb.ps1
# "I'm sorry, Dave. I'm afraid I can't let you use IIS for this."
# Zero-dependency PowerShell HTTP server for SW-Hub (Track A - Milestone 1).
# ==============================================================================

#region 01. PARAMETERS & BOOTSTRAP
[CmdletBinding()]
param(
    [int]$Port = 8085,
    [string]$BindHost = "localhost",
    [switch]$OpenBrowser
)

$ErrorActionPreference = "Stop"

$WebRoot     = $PSScriptRoot
$HubRoot     = (Resolve-Path (Join-Path $WebRoot "..")).Path
$AssetsRoot  = Join-Path $WebRoot "assets"
$ModulesRoot = Join-Path $HubRoot "modules"
$LogsRoot    = Join-Path $HubRoot "logs"
$ConfigPath  = Join-Path $HubRoot "config\settings.json"
$CoreModule  = Join-Path $HubRoot "core\SwHub.Core.psm1"

Import-Module $CoreModule -Force
$script:HubConfig = Get-SwHubConfig -ConfigPath $ConfigPath

# Session state lives strictly in RAM—nothing sensitive ever touches disk.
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
}
#endregion 01. PARAMETERS & BOOTSTRAP

#region 02. HTTP & DATA HELPERS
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
        [Parameter(Mandatory)] [string]$FilePath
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

function Get-SwHubModules {
    # Reusing the exact #HUB_META_* contract from Start-SwHub.ps1 so CLI and Web never drift.
    $found = [System.Collections.Generic.List[object]]::new()
    if (-not (Test-Path $ModulesRoot)) { return @() }

    Get-ChildItem -Path $ModulesRoot -Filter "*.ps1" -Recurse -File | ForEach-Object {
        $head      = Get-Content $_.FullName -TotalCount 12
        $nameMatch = $head | Select-String '^#HUB_META_NAME:\s*(.+)$'
        if ($nameMatch) {
            $catMatch  = $head | Select-String '^#HUB_META_CATEGORY:\s*(.+)$'
            $verMatch  = $head | Select-String '^#HUB_META_VERSION:\s*(.+)$'
            $descMatch = $head | Select-String '^#HUB_META_DESC:\s*(.+)$'

            $relPath   = $_.FullName.Substring($HubRoot.Length + 1).Replace('\', '/')
            $found.Add([PSCustomObject]@{
                id          = ($_.BaseName -replace '[^A-Za-z0-9_-]', '-').ToLowerInvariant()
                name        = $nameMatch.Matches.Groups[1].Value.Trim()
                category    = if ($catMatch)  { $catMatch.Matches.Groups[1].Value.Trim() }  else { $_.Directory.Name }
                version     = if ($verMatch)  { $verMatch.Matches.Groups[1].Value.Trim() }  else { "1.0" }
                description = if ($descMatch) { $descMatch.Matches.Groups[1].Value.Trim() } else { "" }
                fileName    = $_.Name
                relativePath= $relPath
                lastWrite   = $_.LastWriteTime.ToString("yyyy-MM-dd HH:mm")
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
                name      = $_.Name
                sizeKB    = [math]::Round($_.Length / 1KB, 2)
                modified  = $_.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss")
            }
        }
    return @($items)
}

function Invoke-SwHubConnectionTest {
    param($Body)

    # Apply any overrides passed from the "Switch Server / Test" modal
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

    $targetServer = $script:Session.OrionServer
    $targetMode   = $script:Session.ConnectionMode
    $isOrionBox   = [bool](Get-Service -Name "SWInformationService" -ErrorAction SilentlyContinue)
    $effective    = if ($targetMode -eq "Auto") { if ($isOrionBox) { "Local" } else { "Remote" } } else { $targetMode }

    try {
        # If targeting the configured default server, go straight through SwHub.Core.psm1.
        # If testing an alternate server on the fly, reuse our vaulted or session creds without rewriting settings.json.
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

        # Smoke test + quick KPI pulse from Orion
        $webSrv    = Get-SwisData $swis "SELECT TOP 1 ServerName FROM Orion.Websites"
        $nodeCount = Get-SwisData $swis "SELECT COUNT(NodeID) AS Cnt FROM Orion.Nodes"
        $ifCount   = Get-SwisData $swis "SELECT COUNT(InterfaceID) AS Cnt FROM Orion.NPM.Interfaces"

        $script:Session.LastStatus  = "Connected"
        $script:Session.LastChecked = (Get-Date).ToString("HH:mm:ss")

        Write-SwHubLog -ModuleName "SW-Hub-Web" -Level SUCCESS -Message "Connected to $targetServer ($effective) -> Orion Web: $webSrv | Nodes: $nodeCount | Interfaces: $ifCount"

        return @{
            ok             = $true
            server         = if ($effective -eq "Local") { "localhost ($targetServer)" } else { $targetServer }
            rawServer      = $targetServer
            configuredMode = $targetMode
            effectiveMode  = $effective
            orionWebServer = [string]$webSrv
            nodeCount      = [int]$nodeCount
            interfaceCount = [int]$ifCount
            testedAt       = $script:Session.LastChecked
            message        = "Connected to $targetServer via $effective mode."
        }
    } catch {
        $script:Session.LastStatus  = "Disconnected"
        $script:Session.LastChecked = (Get-Date).ToString("HH:mm:ss")
        $errMsg = $_.Exception.Message
        Write-SwHubLog -ModuleName "SW-Hub-Web" -Level ERROR -Message "Connection test failed for $targetServer ($effective): $errMsg"

        return @{
            ok             = $false
            server         = $targetServer
            rawServer      = $targetServer
            configuredMode = $targetMode
            effectiveMode  = $effective
            testedAt       = $script:Session.LastChecked
            error          = $errMsg
        }
    }
}
#endregion 02. HTTP & DATA HELPERS

#region 03. API ROUTE DISPATCHER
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
                ok              = $true
                hubRoot         = $HubRoot
                orionServer     = $script:Session.OrionServer
                connectionMode  = $script:Session.ConnectionMode
                hasVaultedCred  = (Test-Path $script:HubConfig.CredentialPath)
                hasSessionCred  = ($null -ne $script:Session.Credential)
                lastStatus      = $script:Session.LastStatus
                lastChecked     = $script:Session.LastChecked
                serverTime      = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
            }
            return
        }

        # API: Test / Switch Orion Connection
        if ($method -eq "POST" -and $path -eq "/api/connection/test") {
            $body   = Read-JsonBody -Request $req
            $result = Invoke-SwHubConnectionTest -Body $body
            Send-JsonResponse -Response $res -Payload $result
            return
        }

        # API: Dynamic Module Scanner
        if ($method -eq "GET" -and $path -eq "/api/modules") {
            $mods = @(Get-SwHubModules)
            Send-JsonResponse -Response $res -Payload @{
                ok      = $true
                count   = $mods.Count
                modules = $mods
            }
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
                Send-JsonResponse -Response $res -Payload @{
                    ok       = $true
                    fileName = $safeLog
                    lines    = $lines
                }
                return
            }

            $logs = @(Get-SwHubLogList)
            Send-JsonResponse -Response $res -Payload @{
                ok    = $true
                count = $logs.Count
                logs  = $logs
            }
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
#endregion 03. API ROUTE DISPATCHER

#region 04. HTTP LISTENER LOOP & GRACEFUL SHUTDOWN
$prefix   = "http://${BindHost}:${Port}/"
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($prefix)

try {
    $listener.Start()
    Write-Host ""
    Write-Host "==============================================================" -ForegroundColor DarkYellow
    Write-Host "  SW-HUB WEB CONSOLE // SOLARWINDS COMMAND CENTER (v0.1 - M1)" -ForegroundColor Yellow
    Write-Host "  Listening on : $prefix" -ForegroundColor Cyan
    Write-Host "  Target Orion : $($script:Session.OrionServer) (Mode: $($script:Session.ConnectionMode))" -ForegroundColor White
    Write-Host "  Press Ctrl+C in this terminal (or Stop in UI) to shut down." -ForegroundColor DarkGray
    Write-Host "==============================================================" -ForegroundColor DarkYellow
    Write-Host ""

    if ($OpenBrowser) { Start-Process $prefix }

    while ($listener.IsListening -and -not $script:Session.ShutdownFlag) {
        # Async wait with 250ms pulse so Ctrl+C breaks out immediately instead of hanging.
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
#endregion 04. HTTP LISTENER LOOP & GRACEFUL SHUTDOWN