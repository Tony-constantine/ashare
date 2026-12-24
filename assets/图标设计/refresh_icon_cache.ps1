# Stop explorer to release locks on icon cache files
Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

# Delete icon cache files (explorer rebuilds them on restart)
$dir = Join-Path $env:LOCALAPPDATA "Microsoft\Windows\Explorer"
$removed = 0
Get-ChildItem -LiteralPath $dir -Filter "iconcache_*.db" -ErrorAction SilentlyContinue | ForEach-Object {
    Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path -LiteralPath $_.FullName)) { $removed++ }
}

# Remove legacy IconCache.db if present
$legacy = Join-Path $env:LOCALAPPDATA "IconCache.db"
if (Test-Path -LiteralPath $legacy) { Remove-Item -LiteralPath $legacy -Force -ErrorAction SilentlyContinue }

# Restart explorer
Start-Process explorer.exe
Start-Sleep -Seconds 4

if (Get-Process -Name explorer -ErrorAction SilentlyContinue) {
    "explorer restarted; removed $removed cache file(s)"
} else {
    "WARNING: explorer did not restart; run explorer.exe manually"
}

Get-ChildItem -LiteralPath $dir -Filter "iconcache_*.db" -ErrorAction SilentlyContinue |
    Select-Object Name, LastWriteTime | Format-Table -AutoSize
