# Start Yotsuba Clover in production mode on http://0.0.0.0:5175
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

if (-not $env:NODE_ENV) { $env:NODE_ENV = "production" }
if (-not $env:PORT) { $env:PORT = "5175" }
if (-not $env:HOST) { $env:HOST = "0.0.0.0" }

if (-not (Test-Path "dist\index.html") -or -not (Test-Path "dist-server\index.js")) {
  npm run build
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
node dist-server\index.js
