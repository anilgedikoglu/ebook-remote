[CmdletBinding(SupportsShouldProcess)]
param([ValidateSet('On', 'Off', 'Status')][string]$Action = 'Status')

$ErrorActionPreference = 'Stop'
$stateDir = Join-Path $env:LOCALAPPDATA 'EbookRemote'

function Test-OwnedBookProcess([string]$Kind) {
  $pidFile = Join-Path $stateDir ($Kind + '.pid')
  if (-not (Test-Path -LiteralPath $pidFile)) { return $false }
  $savedId = (Get-Content -LiteralPath $pidFile -Raw).Trim()
  $serviceProcessId = 0
  if (-not [int]::TryParse($savedId, [ref]$serviceProcessId) -or $serviceProcessId -le 0) { return $false }
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $serviceProcessId"
  if (-not $process) { return $false }
  $expectedName = if ($Kind -eq 'server') { 'node.exe' } else { 'cloudflared.exe' }
  $expected = if ($Kind -eq 'server') { Join-Path $PSScriptRoot 'server.mjs' } else { 'http://127.0.0.1:8787' }
  return $process.Name -eq $expectedName -and $process.CommandLine -and $process.CommandLine.Contains($expected)
}

if ($Action -eq 'On' -and $PSCmdlet.ShouldProcess('Kitap arama sunucusu ve dış bağlantısı', 'Aç')) {
  # Reuses healthy processes, refreshes automatic phone discovery if URL changes.
  $null = & (Join-Path $PSScriptRoot 'start.ps1') -NoBrowser
}
if ($Action -eq 'Off' -and $PSCmdlet.ShouldProcess('Kitap arama sunucusu ve dış bağlantısı', 'Kapat')) {
  & (Join-Path $PSScriptRoot 'stop.ps1')
}

$serverRunning = [bool](Test-OwnedBookProcess 'server')
$tunnelRunning = [bool](Test-OwnedBookProcess 'tunnel')
$healthy = $false
if ($serverRunning) {
  try {
    $health = Invoke-RestMethod 'http://127.0.0.1:8787/health' -TimeoutSec 3
    $healthy = $health.service -eq 'ebook-remote'
  } catch {}
}
if ($Action -eq 'On' -and -not $WhatIfPreference -and (-not $serverRunning -or -not $tunnelRunning -or -not $healthy)) {
  throw 'Kitap servisleri tam olarak açılamadı; yerel servis/tünel günlüklerini kontrol et.'
}
if ($Action -eq 'Off' -and -not $WhatIfPreference -and ($serverRunning -or $tunnelRunning)) {
  throw 'Kitap servisleri tamamen kapanmadı.'
}
$status = if ($serverRunning -and $tunnelRunning -and $healthy) { 'on' } elseif (-not $serverRunning -and -not $tunnelRunning) { 'off' } else { 'partial' }
[pscustomobject]@{status=$status;serverRunning=$serverRunning;tunnelRunning=$tunnelRunning;healthy=$healthy} | ConvertTo-Json -Compress
