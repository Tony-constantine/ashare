$ErrorActionPreference='Stop'
$taskRoot=Split-Path $PSScriptRoot -Parent
$taskExe=(Resolve-Path -LiteralPath (Join-Path $taskRoot 'src-tauri/target/release/ashare-codex.exe')).Path
if (@(Get-Process -Name ashare-codex -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $taskExe}).Count) {throw 'Exit the existing application before this check.'}
$taskOutput=Join-Path $taskRoot 'output'
New-Item -ItemType Directory -Path $taskOutput -Force | Out-Null
$taskReport=Join-Path $taskOutput ('transition-'+[guid]::NewGuid().ToString('N')+'.json')
$previous=$env:ASHARE_TRANSITION_REPORT
try {
 $env:ASHARE_TRANSITION_REPORT=$taskReport
 Start-Process -FilePath $taskExe -WindowStyle Hidden
} finally {$env:ASHARE_TRANSITION_REPORT=$previous}
$deadline=[DateTime]::UtcNow.AddSeconds(25)
while (!(Test-Path -LiteralPath $taskReport) -and [DateTime]::UtcNow -lt $deadline) {Start-Sleep -Milliseconds 200}
if(!(Test-Path -LiteralPath $taskReport)){throw 'Native transition probe timed out'}
$result=Get-Content -Raw -Encoding UTF8 -LiteralPath $taskReport | ConvertFrom-Json
if(!$result.metrics.passed){throw ($result.metrics | ConvertTo-Json -Depth 5)}
[pscustomobject]@{Passed=$true;Frames=$result.metrics.frames;P95FrameMs=$result.metrics.p95FrameMs;MaxFrameMs=$result.metrics.maxFrameMs;States=$result.metrics.states;Report=$taskReport}|ConvertTo-Json -Depth 5
