$ErrorActionPreference = 'Stop'
$stateDir = Join-Path $env:LOCALAPPDATA 'EbookRemote'
foreach ($kind in @('server', 'tunnel')) {
  $pidFile = Join-Path $stateDir ($kind + '.pid')
  if (-not (Test-Path $pidFile)) { continue }
  $ownedProcessId = [int](Get-Content $pidFile)
  $processInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $ownedProcessId"
  if (-not $processInfo) { continue }
  $expected = if ($kind -eq 'server') { Join-Path $PSScriptRoot 'server.mjs' } else { 'http://127.0.0.1:8787' }
  $expectedName = if ($kind -eq 'server') { 'node.exe' } else { 'cloudflared.exe' }
  if ($processInfo.Name -eq $expectedName -and $processInfo.CommandLine.Contains($expected)) {
    Stop-Process -Id $ownedProcessId
    Write-Output ($kind + ' durduruldu.')
  } else { Write-Warning ($kind + ' süreç kimliği artık başka bir uygulamaya ait; dokunulmadı.') }
}
