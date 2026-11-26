# Brings a Node.js for the launcher into .scanner\runtime and hands over to scripts\launch\main.mjs.
# Needs nothing but Windows itself: PowerShell downloads, the pinned checksum decides whether to trust it.
param([Parameter(ValueFromRemainingArguments = $true)] [string[]] $Rest = @())
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# Windows PowerShell writes redirected output in the OEM code page, which turns Cyrillic into noise.
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }

$Version = '22.23.3'
$Sha256 = '2b0ff57b049cda1bbcea2240eec20467018713c1efe1f7360c2681859b90ed71'
$Name = "node-v$Version-win-x64"

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$NodeDir = Join-Path $Root ".scanner\runtime\$Name"
$Node = Join-Path $NodeDir 'node.exe'

function Fail([string] $Title, [string] $Hint) {
  Write-Host "✗ $Title" -ForegroundColor Red
  if ($Hint) { Write-Host "   $Hint" }
  exit 1
}

if (-not (Test-Path (Join-Path $Root 'pnpm-workspace.yaml'))) {
  Fail "В папке $Root нет файлов проекта Scanner." 'Запускайте LAUNCH_WIN.bat из корня папки проекта.'
}

if (-not (Test-Path $Node)) {
  $Downloads = Join-Path $Root '.scanner\cache\downloads'
  New-Item -ItemType Directory -Force $Downloads | Out-Null
  $Zip = Join-Path $Downloads "$Name.zip"
  if (-not (Test-Path $Zip) -or (Get-FileHash -Algorithm SHA256 $Zip).Hash.ToLower() -ne $Sha256) {
    Write-Host "› Скачиваю Node.js $Version…"
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    try {
      Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/v$Version/$Name.zip" -OutFile "$Zip.part"
    } catch {
      Fail "Не удалось скачать Node.js: $($_.Exception.Message)" 'Проверьте подключение к интернету и запустите снова.'
    }
    if ((Get-FileHash -Algorithm SHA256 "$Zip.part").Hash.ToLower() -ne $Sha256) {
      Remove-Item -Force "$Zip.part"
      Fail 'Скачанный Node.js не совпал с ожидаемой контрольной суммой — файл удалён.' 'Запустите снова.'
    }
    Move-Item -Force "$Zip.part" $Zip
  }
  Write-Host "› Распаковываю Node.js $Version…"
  $Staging = "$NodeDir.staging"
  if (Test-Path $Staging) { Remove-Item -Recurse -Force $Staging }
  New-Item -ItemType Directory -Force $Staging | Out-Null
  # Windows' own tar is far faster than Expand-Archive; Windows 10 before 1803 has only the latter.
  $Tar = Join-Path $env:SystemRoot 'System32\tar.exe'
  if (Test-Path $Tar) { & $Tar -xf $Zip -C $Staging } else { Expand-Archive -Path $Zip -DestinationPath $Staging }
  if (-not (Test-Path (Join-Path $Staging "$Name\node.exe"))) { Fail 'Не удалось распаковать Node.js.' 'Запустите снова.' }
  Move-Item (Join-Path $Staging $Name) $NodeDir
  Remove-Item -Recurse -Force $Staging
}

# A validation run must wait for the worker probe and propagate its exit code to CI.
if ($Rest -contains '--check') {
  & $Node (Join-Path $Root 'scripts\launch\main.mjs') @Rest
  exit $LASTEXITCODE
}

# A console of its own for the launch: Ctrl+C and closing it reach the launcher alone, which then stops
# everything it started — no «Terminate batch job?» question from cmd, no second window left behind.
$env:SCANNER_PAUSE_ON_ERROR = '1'
$Arguments = @("`"$(Join-Path $Root 'scripts\launch\main.mjs')`"") + ($Rest | ForEach-Object { "`"$_`"" })
Start-Process -FilePath $Node -ArgumentList $Arguments -WorkingDirectory $Root
