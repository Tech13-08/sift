# Registers the "Sift Watchdog" task: runs Watch-Sift.ps1 every few minutes while you are signed in.
# Copies the script to %LOCALAPPDATA%\Sift\ so it runs even when WSL is down.
#
# Prefer: make install-watchdog
#
# Uninstall:
#   Unregister-ScheduledTask -TaskName 'Sift Watchdog' -Confirm:$false

param(
    [string]$TaskName = "Sift Watchdog",
    [string]$WslDistro = "Ubuntu",
    [int]$IntervalMinutes = 5
)

$ErrorActionPreference = "Stop"

function Resolve-RepoFile([string]$name) {
    $unix = "/home/falak/repos/sift/scripts/windows/$name"
    $src = ""
    try { $src = (wsl.exe -d $WslDistro -- wslpath -w $unix).Trim() } catch { $src = "" }
    if (-not $src) { $src = "\\wsl$\$WslDistro\home\falak\repos\sift\scripts\windows\$name" }
    if (-not (Test-Path -LiteralPath $src)) { throw "Cannot find $name at $src" }
    return $src
}

$destDir = Join-Path $env:LOCALAPPDATA "Sift"
New-Item -ItemType Directory -Force -Path $destDir | Out-Null
$script = Join-Path $destDir "Watch-Sift.ps1"
Copy-Item -LiteralPath (Resolve-RepoFile "Watch-Sift.ps1") -Destination $script -Force

# wscript with window style 0 keeps a console from flashing every run.
$launcher = Join-Path $destDir "Watch-Sift.vbs"
@"
CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ""$script""", 0, True
"@ | Set-Content -Path $launcher -Encoding ASCII

$action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$launcher`""

$repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$logon.Delay = "PT5M"

$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 20)

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger @($repeat, $logon) `
    -Principal $principal `
    -Settings $settings `
    -Description "Checks the Sift site every $IntervalMinutes min; restarts Docker Desktop / k3d nodes if it stays down." | Out-Null

Write-Host "Registered '$TaskName' (every ${IntervalMinutes}m + AtLogOn)."
Write-Host "Script: $script"
Write-Host "Log:    $(Join-Path $destDir 'watchdog.log')"
Write-Host "Run now: Start-ScheduledTask -TaskName '$TaskName'"
