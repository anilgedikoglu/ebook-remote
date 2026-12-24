[CmdletBinding(SupportsShouldProcess)]
param()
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
    if ($PSCmdlet.ShouldProcess("$kind (PID $ownedProcessId)", 'Kitap servisini ve alt süreçlerini durdur')) {
      # aria2/Python/zlib children must not keep consuming CPU/network after Off.
      & "$env:SystemRoot\System32\taskkill.exe" /PID $ownedProcessId /T /F | Out-Null
      if ($LASTEXITCODE -ne 0) {
        if (Get-Process -Id $ownedProcessId -ErrorAction SilentlyContinue) { throw "$kind durdurulamadı." }
      }
      Write-Output ($kind + ' durduruldu.')
    }
  } else { Write-Warning ($kind + ' süreç kimliği artık başka bir uygulamaya ait; dokunulmadı.') }
}
