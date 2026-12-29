param(
    [int]$WebPort = 5173,
    [string]$NodePath = 'D:\Program Files\nodejs\node.exe',
    [switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$pythonPath = Join-Path $projectRoot '.venv\Scripts\python.exe'
$frontendPath = Join-Path $projectRoot 'frontend'
if ($WebPort -lt 1024 -or $WebPort -gt 65535 -or $WebPort -eq 8000) { throw 'Invalid web port.' }
foreach ($executable in @($pythonPath, $NodePath)) {
    if (-not (Test-Path -LiteralPath $executable)) { throw "Missing runtime: $executable" }
}
foreach ($port in @(8000, $WebPort)) {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
    try { $listener.Start() } catch { throw "Local port $port is occupied; no process was stopped." } finally { $listener.Stop() }
}
if ($CheckOnly) { Write-Output "Ready: API 127.0.0.1:8000; web 127.0.0.1:$WebPort; real Vite proxy, no fixtures."; exit 0 }
$logDirectory = Join-Path $projectRoot '.superpowers\sdd\2026-12-29-compass-full-integration'
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
$env:CAREERPILOT_ENVIRONMENT = 'development'
$env:CAREERPILOT_CORS_ORIGINS = "http://127.0.0.1:$WebPort,http://localhost:$WebPort"
$apiProcess = Start-Process -FilePath $pythonPath -ArgumentList '-m','uvicorn','careerpilot.api.app:create_app','--factory','--host','127.0.0.1','--port','8000' -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logDirectory 'local-api.out.log') -RedirectStandardError (Join-Path $logDirectory 'local-api.err.log')
$webProcess = Start-Process -FilePath $NodePath -ArgumentList 'node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',"$WebPort",'--strictPort' -WorkingDirectory $frontendPath -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logDirectory 'local-web.out.log') -RedirectStandardError (Join-Path $logDirectory 'local-web.err.log')
Write-Output "API PID: $($apiProcess.Id); web PID: $($webProcess.Id)"
Write-Output "Real application: http://127.0.0.1:$WebPort/compass"
