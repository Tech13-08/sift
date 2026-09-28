# Sift watchdog: every run checks the public site and heals Docker / k3d when it stays down.
# Runs from the "Sift Watchdog" scheduled task (see Install-SiftWatchdog.ps1).
# Uses the Windows Docker CLI directly so healing works even when WSL is unresponsive.
param(
    [string]$SiteUrl = "https://sift.falaktulsi.com/",
    [string]$Cluster = "sift-cluster",
    [string]$WslDistro = "Ubuntu",
    [int]$FailThreshold = 2,
    [int]$HealCooldownMinutes = 10,
    [int]$DockerRestartCooldownMinutes = 30,
    [int]$DockerWaitSeconds = 240,
    [int]$SiteWaitSeconds = 240,
    [int]$LogRetentionDays = 3
)

$ErrorActionPreference = "Continue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$stateDir = Join-Path $env:LOCALAPPDATA "Sift"
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null
$log = Join-Path $stateDir "watchdog.log"
$statePath = Join-Path $stateDir "watchdog-state.json"

$dockerCli = "C:\Program Files\Docker\Docker\resources\bin\docker.exe"
$dockerDesktop = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
$serverNode = "k3d-$Cluster-server-0"
$lbNode = "k3d-$Cluster-serverlb"

function Write-Log([string]$msg) {
    $line = "{0} {1}" -f (Get-Date -Format "yyyy-MM-ddTHH:mm:ss"), $msg
    Add-Content -Path $log -Value $line
}

function Invoke-Exe([string]$file, [string]$arguments, [int]$timeoutSec = 30) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $file
    $psi.Arguments = $arguments
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    try {
        $p = [System.Diagnostics.Process]::Start($psi)
    } catch {
        return @{ Code = -2; Out = ""; Err = $_.Exception.Message }
    }
    $outTask = $p.StandardOutput.ReadToEndAsync()
    $errTask = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit($timeoutSec * 1000)) {
        try { $p.Kill() } catch { }
        return @{ Code = -1; Out = ""; Err = "timeout after ${timeoutSec}s" }
    }
    return @{ Code = $p.ExitCode; Out = $outTask.Result.Trim(); Err = $errTask.Result.Trim() }
}

function Test-Site {
    try {
        $r = Invoke-WebRequest -Uri $SiteUrl -UseBasicParsing -TimeoutSec 20
        return ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400)
    } catch {
        return $false
    }
}

function Test-DockerEngine {
    return ((Invoke-Exe $dockerCli "info --format {{.ServerVersion}}" 20).Code -eq 0)
}

function Get-ContainerStatus([string]$name) {
    $r = Invoke-Exe $dockerCli "inspect -f {{.State.Status}} $name" 15
    if ($r.Code -ne 0) { return "missing" }
    return $r.Out
}

function Wait-Until([scriptblock]$check, [int]$seconds, [int]$pollSeconds = 5) {
    $deadline = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $deadline) {
        if (& $check) { return $true }
        Start-Sleep -Seconds $pollSeconds
    }
    return $false
}

function Get-State {
    if (Test-Path $statePath) {
        try { return (Get-Content $statePath -Raw | ConvertFrom-Json) } catch { }
    }
    return [pscustomobject]@{ fails = 0; lastHeal = ""; lastDockerRestart = ""; logsCleared = "" }
}

# Wipes the Sift logs in this folder every $LogRetentionDays days.
function Clear-OldLogs($s) {
    if (-not ($s.PSObject.Properties.Name -contains "logsCleared")) {
        $s | Add-Member -NotePropertyName logsCleared -NotePropertyValue ""
    }
    if (-not $s.logsCleared) {
        $s.logsCleared = (Get-Date).ToString("o")
        return
    }
    if ((Minutes-Since $s.logsCleared) -lt ($LogRetentionDays * 1440)) { return }
    foreach ($name in "watchdog.log", "watchdog.log.1", "ensure-up.log") {
        Remove-Item -LiteralPath (Join-Path $stateDir $name) -Force -ErrorAction SilentlyContinue
    }
    $s.logsCleared = (Get-Date).ToString("o")
}

function Save-State($s) {
    $s | ConvertTo-Json | Set-Content -Path $statePath -Encoding ASCII
}

function Minutes-Since([string]$iso) {
    if (-not $iso) { return [double]::MaxValue }
    try { return ((Get-Date) - [datetime]::Parse($iso)).TotalMinutes } catch { return [double]::MaxValue }
}

$mutex = New-Object System.Threading.Mutex($false, "Global\SiftWatchdog")
if (-not $mutex.WaitOne(0)) { exit 0 }

try {
    $state = Get-State
    Clear-OldLogs $state

    if (Test-Site) {
        if ($state.fails -gt 0) { Write-Log "site healthy again after $($state.fails) failed check(s)" }
        $state.fails = 0
        Save-State $state
        exit 0
    }

    $state.fails = [int]$state.fails + 1
    Write-Log "site check failed ($($state.fails)/$FailThreshold)"
    if ($state.fails -lt $FailThreshold) { Save-State $state; exit 0 }

    if ((Minutes-Since $state.lastHeal) -lt $HealCooldownMinutes) {
        Write-Log "heal ran $([int](Minutes-Since $state.lastHeal))m ago; waiting for cooldown"
        Save-State $state
        exit 0
    }

    Write-Log "===== heal start ====="
    $state.lastHeal = (Get-Date).ToString("o")
    Save-State $state

    # 1. Docker engine
    if (-not (Test-DockerEngine)) {
        $running = Get-Process -Name "Docker Desktop" -ErrorAction SilentlyContinue
        if (-not $running) {
            Write-Log "Docker Desktop not running; starting it"
            Start-Process -FilePath $dockerDesktop
        } elseif ((Minutes-Since $state.lastDockerRestart) -ge $DockerRestartCooldownMinutes) {
            Write-Log "Docker Desktop running but engine unreachable; restarting Docker Desktop"
            $state.lastDockerRestart = (Get-Date).ToString("o")
            Save-State $state
            $r = Invoke-Exe $dockerCli "desktop restart" 180
            if ($r.Code -ne 0) {
                Write-Log "docker desktop restart failed ($($r.Err)); killing and relaunching"
                Get-Process -Name "Docker Desktop", "com.docker.backend", "com.docker.build" -ErrorAction SilentlyContinue |
                    Stop-Process -Force -ErrorAction SilentlyContinue
                Start-Sleep -Seconds 10
                Start-Process -FilePath $dockerDesktop
            }
        } else {
            Write-Log "engine unreachable but Docker Desktop was restarted recently; waiting"
        }

        if (-not (Wait-Until { Test-DockerEngine } $DockerWaitSeconds)) {
            Write-Log "ERROR: Docker engine still unreachable after ${DockerWaitSeconds}s"
            exit 1
        }
        Write-Log "Docker engine OK"
    }

    # 2. k3d server node
    $serverStatus = Get-ContainerStatus $serverNode
    $startedServer = $false
    if ($serverStatus -eq "missing") {
        Write-Log "ERROR: $serverNode does not exist; recreate the cluster (make start-world)"
        exit 1
    }
    if ($serverStatus -ne "running") {
        Write-Log "$serverNode is '$serverStatus'; starting it"
        $r = Invoke-Exe $dockerCli "start $serverNode" 120
        if ($r.Code -ne 0) {
            Write-Log "ERROR: docker start $serverNode failed: $($r.Err)"
            exit 1
        }
        $startedServer = $true
        Start-Sleep -Seconds 15
    }

    # 3. k3d load balancer (nginx gives up if the server was down when it started)
    $lbStatus = Get-ContainerStatus $lbNode
    if ($startedServer -or $lbStatus -ne "running") {
        Write-Log "restarting $lbNode (was '$lbStatus')"
        $r = Invoke-Exe $dockerCli "restart $lbNode" 60
        if ($r.Code -ne 0) { Write-Log "WARN: docker restart $lbNode failed: $($r.Err)" }
    }

    if (Wait-Until { Test-Site } $SiteWaitSeconds 10) {
        Write-Log "site healthy after heal"
        $state.fails = 0
        Save-State $state
        Write-Log "===== heal done ====="
        exit 0
    }

    # 4. Containers look fine but the site is still down: bounce the tunnel pod.
    Write-Log "site still down with cluster containers running; restarting cloudflared via WSL"
    $r = Invoke-Exe "wsl.exe" "-d $WslDistro -- bash -lc `"kubectl --context k3d-$Cluster rollout restart deploy/cloudflared`"" 60
    Write-Log "cloudflared restart exit=$($r.Code) $($r.Out) $($r.Err)"

    if (Wait-Until { Test-Site } 120 10) {
        Write-Log "site healthy after cloudflared restart"
        $state.fails = 0
        Save-State $state
        exit 0
    }
    Write-Log "ERROR: site still down after heal; needs a human"
    exit 1
} finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
