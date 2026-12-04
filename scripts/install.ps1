# AcroForm PDF — Windows local build + NSIS install
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

Write-Host "=== AcroForm PDF — Installation ==="
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error "Node.js fehlt. Bitte Node 20+ installieren."
}

npm install
npm run dist:win

$setup = Get-ChildItem -Path "release" -Filter "AcroForm-PDF-Setup-*.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $setup) { Write-Error "Kein Setup-EXE in release/ gefunden." }

Write-Host "Starte Installer: $($setup.FullName)"
Start-Process -FilePath $setup.FullName -Wait
Write-Host "Fertig."
