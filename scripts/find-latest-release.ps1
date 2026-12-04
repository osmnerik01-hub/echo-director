param()
$release = Join-Path $PSScriptRoot '..\release'
if (-not (Test-Path -LiteralPath $release)) { exit 1 }
$latest = Get-ChildItem -LiteralPath $release -Directory -Filter 'ECHO-DIRECTOR-*' -ErrorAction SilentlyContinue |
  Where-Object {
    (Test-Path -LiteralPath (Join-Path $_.FullName 'ECHO DIRECTOR.exe')) -and
    -not (Test-Path -LiteralPath (Join-Path $_.FullName '.auto-package.json')) -and
    $_.Name -notmatch '(-old-|CANLI)'
  } |
  Sort-Object -Property @(
    @{
      Expression = {
        $match = [regex]::Match($_.Name, '^ECHO-DIRECTOR-(\d+\.\d+\.\d+)')
        if ($match.Success) { [version]$match.Groups[1].Value } else { [version]'0.0.0' }
      }
      Descending = $true
    },
    @{
      Expression = {
        $match = [regex]::Match($_.Name, 'PAKET(\d+(?:\.\d+)?)')
        if ($match.Success) { [double]$match.Groups[1].Value } else { 0.0 }
      }
      Descending = $true
    }
  ) |
  Select-Object -First 1
if (-not $latest) { exit 1 }
Write-Output $latest.FullName
