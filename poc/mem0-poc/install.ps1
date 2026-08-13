$ErrorActionPreference='Stop'
$log = Join-Path $PSScriptRoot 'results\install.log'
$done = Join-Path $PSScriptRoot 'results\install.done'
$fail = Join-Path $PSScriptRoot 'results\install.fail'
Remove-Item $done,$fail -ErrorAction SilentlyContinue
function Log($m){ Add-Content -LiteralPath $log -Value ("{0} {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }
Log '=== start install ==='
& "$PSScriptRoot\.venv\Scripts\python.exe" -m pip install --upgrade pip 2>&1 | ForEach-Object { Log $_ }
Log '--- pip upgraded ---'
& "$PSScriptRoot\.venv\Scripts\python.exe" -m pip install mem0ai==2.0.18 chromadb sentence-transformers 2>&1 | ForEach-Object { Log $_ }
if($LASTEXITCODE -ne 0){ Log "FAILED exit=$LASTEXITCODE"; Set-Content -LiteralPath $fail -Value $LASTEXITCODE; exit 1 }
Log '--- install ok, writing done marker ---'
Set-Content -LiteralPath $done -Value (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
'INSTALL_DONE'
