param(
  [Parameter(Mandatory=$true)][string]$PythonExe,
  [Parameter(Mandatory=$true)][string]$DataRoot
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $PythonExe)) { throw 'Python 3.11+ çalıştırıcısı bulunamadı.' }
$sourcePin = '205003ec30193e60ac42f58df2d3f93ee6d410c0'
New-Item -ItemType Directory -Path $DataRoot -Force | Out-Null
$dataDirectory = (Resolve-Path -LiteralPath $DataRoot).Path
$diskRoot = [System.IO.Path]::GetPathRoot($dataDirectory)
$disk = [System.IO.DriveInfo]::new($diskRoot)
if ($disk.AvailableFreeSpace -lt 11GB) { throw 'Katalog hazırlığı için en az 11 GiB boş alan gerekli.' }
$swarmDir = Join-Path $dataDirectory 'swarmholler'
if (-not (Test-Path -LiteralPath $swarmDir)) {
  git clone https://github.com/emberian/swarmholler.git $swarmDir
  if ($LASTEXITCODE -ne 0) { throw 'Swarmholler indirilemedi.' }
  git -C $swarmDir checkout $sourcePin
  if ($LASTEXITCODE -ne 0) { throw 'Sabitlenen kaynak sürümü seçilemedi.' }
}
$currentPin = (git -C $swarmDir rev-parse HEAD).Trim()
if ($currentPin -ne $sourcePin) { throw 'Kaynak sürümü beklenenden farklı; mevcut klasör değiştirilmedi.' }
$environmentDir = Join-Path $dataDirectory 'python'
$python = Join-Path $environmentDir 'Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) {
  & $PythonExe -m venv $environmentDir
  if ($LASTEXITCODE -ne 0) { throw 'Python ortamı oluşturulamadı.' }
}
& $python -m pip install duckdb==2.0.1
if ($LASTEXITCODE -ne 0) { throw 'DuckDB kurulamadı.' }
$stateDir = Join-Path $env:LOCALAPPDATA 'EbookRemote'
New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
$swarmDir | Set-Content (Join-Path $stateDir 'swarm-path.txt')
$python | Set-Content (Join-Path $stateDir 'swarm-python.txt')
Push-Location $swarmDir
try {
  if (-not (Test-Path 'swarmholler.db')) {
    & $python -u fetch.py
    if ($LASTEXITCODE -ne 0) { throw 'Katalog verisi indirilemedi.' }
    & $python -u build.py
    if ($LASTEXITCODE -ne 0) { throw 'Katalog indeksi oluşturulamadı. building.db dosyasını kontrol et; tamamlanmamış veriyi yayımlama.' }
  }
} finally { Pop-Location }
Write-Output 'Swarmholler araması hazır. Ebook servisini yeniden başlat.'
