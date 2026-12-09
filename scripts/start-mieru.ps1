# Start Mieru Stream in production mode on http://0.0.0.0:5175
$ErrorActionPreference = 'Stop'
$env:PATH = "C:\Tools\nodejs;$env:PATH"
$env:PORT = "5175"
$env:HOST = "0.0.0.0"

Set-Location "C:\media-server\Mieru-Stream"
if (-not (Test-Path "dist\index.html") -or -not (Test-Path "dist-server\index.js")) {
  npm run build
}
node dist-server\index.js
