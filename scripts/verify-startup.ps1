param([string]$Executable)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path $PSScriptRoot -Parent
$taskExe = if ($Executable) { (Resolve-Path -LiteralPath $Executable).Path } else { Join-Path $taskRoot 'src-tauri\target\release\ashare-codex.exe' }
$existing = @(Get-Process -Name ashare-codex -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $taskExe })
if ($existing.Count) { throw 'Exit the existing application before running the startup check.' }
$taskOutput = Join-Path $taskRoot 'output'
New-Item -ItemType Directory -Path $taskOutput -Force | Out-Null
$taskReport = Join-Path $taskOutput ('startup-' + [guid]::NewGuid().ToString('N') + '.json')
$previousReport = $env:ASHARE_STARTUP_REPORT
try {
    $env:ASHARE_STARTUP_REPORT = $taskReport
    $taskProcess = Start-Process -FilePath $taskExe -WindowStyle Hidden -PassThru
} finally {
    $env:ASHARE_STARTUP_REPORT = $previousReport
}
$taskDeadline = [DateTime]::UtcNow.AddSeconds(15)
while (!(Test-Path -LiteralPath $taskReport) -and [DateTime]::UtcNow -lt $taskDeadline) {
    if ($taskProcess.HasExited) { throw 'The application exited before rendering.' }
    Start-Sleep -Milliseconds 200
}
if (!(Test-Path -LiteralPath $taskReport)) { throw 'No rendered card was reported by the native WebView within 15 seconds.' }
$taskResult = Get-Content -Raw -Encoding UTF8 -LiteralPath $taskReport | ConvertFrom-Json
if (!$taskResult.production -or $taskResult.url -notmatch '^https?://tauri\.localhost' -or [string]::IsNullOrWhiteSpace($taskResult.text)) {
    throw ('Native startup check failed: ' + ($taskResult | ConvertTo-Json -Compress))
}
$second = Start-Process -FilePath $taskExe -WindowStyle Hidden -PassThru
if (!$second.WaitForExit(5000)) { throw 'Duplicate instance did not exit.' }
$remaining = @(Get-Process -Name ashare-codex -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $taskExe })
if ($remaining.Count -ne 1 -or $remaining[0].Id -ne $taskProcess.Id) { throw 'Single-instance check failed.' }
[pscustomobject]@{ Production=$taskResult.production; URL=$taskResult.url; RenderedText=$taskResult.text; SingleInstance=$true; Report=$taskReport } | ConvertTo-Json
