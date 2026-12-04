param(
  [string]$Version,
  [switch]$SkipSmoke
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

if (-not $Version) {
  $Version = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
}

function Copy-PreservedTree {
  param([string]$From, [string]$To, [string]$Label)
  if (-not (Test-Path -LiteralPath $From)) { return }
  Write-Host "$Label korunuyor: $From -> $To"
  & robocopy $From $To /E /COPY:DAT /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -gt 7) {
    throw "$Label kopyalanamadı (robocopy kodu $LASTEXITCODE)."
  }
}

$name = "ECHO-DIRECTOR-$Version"
$releaseRoot = Join-Path (Get-Location) 'release'
$target = Join-Path $releaseRoot $name
$exe = Join-Path $target 'ECHO DIRECTOR.exe'
$backup = $null

if (Test-Path -LiteralPath $target) {
  $backup = Join-Path $releaseRoot ($name + '-old-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  Rename-Item -LiteralPath $target -NewName (Split-Path $backup -Leaf)
  Write-Host "Önceki paket korundu: $backup"
}

npm.cmd run package -- $name
if ($LASTEXITCODE -ne 0) { throw "Paketleme başarısız: $name" }

if (-not (Test-Path -LiteralPath $exe)) {
  throw "Paketlenmiş uygulama bulunamadı: $exe"
}

if ($backup) {
  $oldApp = Join-Path $backup 'resources\app'
  $newApp = Join-Path $target 'resources\app'
  Copy-PreservedTree (Join-Path $oldApp '.echo-director') (Join-Path $newApp '.echo-director') 'Kullanıcı verisi'
  Copy-PreservedTree (Join-Path $oldApp '.self-heal') (Join-Path $newApp '.self-heal') 'Onarma kayıtları'
}

if (-not $SkipSmoke) {
  node scripts/smoke-packaged-v06.mjs $exe
  if ($LASTEXITCODE -ne 0) { throw "v06 packaged smoke başarısız." }

  node scripts/smoke-packaged-v05.mjs $exe
  if ($LASTEXITCODE -ne 0) { throw "v05 packaged smoke başarısız." }
}

Write-Host "Release hazır: $exe"
