param([switch]$LocalOnly, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$projectDir = $PSScriptRoot
$stateDir = Join-Path $env:LOCALAPPDATA 'EbookRemote'
New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
$nodeExe = (Get-Command node.exe -ErrorAction Stop).Source
$zlibCommand = Get-Command zlib.exe -ErrorAction SilentlyContinue
if ($zlibCommand) { $env:ZLIB_EXECUTABLE = $zlibCommand.Source }
else { $env:ZLIB_EXECUTABLE = (Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\heartleo.zlib*" -Filter zlib.exe -Recurse | Select-Object -First 1).FullName }
if (-not $env:ZLIB_EXECUTABLE) { throw 'Zlib kurulu değil.' }
$env:ZLIB_DOWNLOAD_DIR = Join-Path ([Environment]::GetFolderPath('Desktop')) 'ebook'
$env:EBOOK_STATE_DIR = $stateDir
$serverReady = $false
try { $health = Invoke-RestMethod 'http://127.0.0.1:8787/health' -TimeoutSec 2; $serverReady = $health.service -eq 'ebook-remote' } catch {}
if (-not $serverReady) {
  $serverProcess = Start-Process -FilePath $nodeExe -ArgumentList @('"' + (Join-Path $projectDir 'server.mjs') + '"') -WorkingDirectory $projectDir -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $stateDir 'server.log') -RedirectStandardError (Join-Path $stateDir 'server-error.log')
  $serverProcess.Id | Set-Content (Join-Path $stateDir 'server.pid')
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    Start-Sleep -Milliseconds 300
    try { $health = Invoke-RestMethod 'http://127.0.0.1:8787/health' -TimeoutSec 1; if ($health.service -eq 'ebook-remote') { $serverReady = $true; break } } catch {}
    if ($serverProcess.HasExited) { throw 'Servis başlatılamadı. EbookRemote/server-error.log dosyasını kontrol et.' }
  }
  if (-not $serverReady) { throw 'Servis hazır olmadı.' }
}
$publicURL = 'http://127.0.0.1:8787'
if (-not $LocalOnly) {
  $cloudflaredCommand = Get-Command cloudflared.exe -ErrorAction SilentlyContinue
  $cloudflaredExe = if ($cloudflaredCommand) { $cloudflaredCommand.Source } else { 'C:\Program Files (x86)\cloudflared\cloudflared.exe' }
  if (-not (Test-Path $cloudflaredExe)) { $cloudflaredExe = 'C:\Program Files\cloudflared\cloudflared.exe' }
  if (-not (Test-Path $cloudflaredExe)) { $cloudflaredExe = Join-Path $stateDir 'bin\cloudflared.exe' }
  if (-not (Test-Path $cloudflaredExe)) { throw 'cloudflared bulunamadı. winget install --id Cloudflare.cloudflared --exact' }
  $reuseTunnel = $false
  $tunnelPidFile = Join-Path $stateDir 'tunnel.pid'
  $publicURLFile = Join-Path $stateDir 'public-url.txt'
  if ((Test-Path $tunnelPidFile) -and (Test-Path $publicURLFile)) {
    $existingTunnel = Get-Process -Id ([int](Get-Content $tunnelPidFile)) -ErrorAction SilentlyContinue
    if ($existingTunnel -and $existingTunnel.ProcessName -eq 'cloudflared') {
      $candidateURL = (Get-Content $publicURLFile -Raw).Trim()
      if ($candidateURL -match '^https://[a-z0-9-]+\.trycloudflare\.com$') { $publicURL = $candidateURL; $reuseTunnel = $true }
    }
  }
  if (-not $reuseTunnel) {
    $tunnelLog = Join-Path $stateDir 'tunnel.log'
    $tunnelProcess = Start-Process -FilePath $cloudflaredExe -ArgumentList @('tunnel', '--url', 'http://127.0.0.1:8787', '--protocol', 'http2', '--no-autoupdate') -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $stateDir 'tunnel-output.log') -RedirectStandardError $tunnelLog
    $tunnelProcess.Id | Set-Content $tunnelPidFile
    $foundURL = $false
    for ($attempt = 0; $attempt -lt 80; $attempt++) {
      Start-Sleep -Milliseconds 500
      if (Test-Path $tunnelLog) {
        $match = [regex]::Match((Get-Content $tunnelLog -Raw), 'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($match.Success) { $publicURL = $match.Value; $foundURL = $true; break }
      }
      if ($tunnelProcess.HasExited) { throw 'Dış bağlantı açılamadı. EbookRemote/tunnel.log dosyasını kontrol et.' }
    }
    if (-not $foundURL) { throw 'Dış bağlantı adresi alınamadı.' }
    $publicURL | Set-Content $publicURLFile
  }
}
if (-not $LocalOnly) {
  & $nodeExe (Join-Path $projectDir 'publish-godmode.mjs')
  if ($LASTEXITCODE -ne 0) { Write-Warning 'GodMode otomatik bağlantısı güncellenemedi.' }
}
if (-not $NoBrowser) {
  & $nodeExe (Join-Path $projectDir 'pairing.mjs') $publicURL
  if ($LASTEXITCODE -ne 0) { throw 'Eşleştirme sayfası hazırlanamadı.' }
  Start-Process (Join-Path $stateDir 'phone.html') -WindowStyle Normal
}
Write-Output ('Ebook hazır: ' + $publicURL)
if (-not $NoBrowser) { Write-Output 'Açılan sayfadaki QR kodunu iPhone kamerasıyla okut. Bağlantı anahtarı yalnız o sayfada gösterilir.' }
