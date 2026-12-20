# Instala o actualiza yt-dlp en la carpeta de Taki (Windows).
# Lo corre el Doctor; a mano: powershell -ExecutionPolicy Bypass -File install-ytdlp.ps1
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$BinDir = if ($env:TAKI_BIN_DIR) { $env:TAKI_BIN_DIR } else { Join-Path $env:APPDATA "Taki\bin" }
$Base = "https://github.com/yt-dlp/yt-dlp/releases/latest/download"

Write-Output "→ Carpeta destino: $BinDir"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
$Tmp = Join-Path ([IO.Path]::GetTempPath()) ("taki-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $Tmp | Out-Null
try {
  Write-Output "→ Descargando yt-dlp.exe…"
  Invoke-WebRequest "$Base/yt-dlp.exe" -OutFile "$Tmp\yt-dlp.exe" -UseBasicParsing
  Invoke-WebRequest "$Base/SHA2-256SUMS" -OutFile "$Tmp\SUMS" -UseBasicParsing
  Write-Output "→ Verificando SHA-256…"
  $Expected = (Select-String -Path "$Tmp\SUMS" -Pattern " yt-dlp\.exe$").Line.Split(" ")[0]
  $Actual = (Get-FileHash "$Tmp\yt-dlp.exe" -Algorithm SHA256).Hash.ToLower()
  if ($Expected -ne $Actual) { Write-Output "ERROR: el SHA-256 no coincide"; exit 3 }
  Move-Item -Force "$Tmp\yt-dlp.exe" (Join-Path $BinDir "yt-dlp.exe")
  $v = & (Join-Path $BinDir "yt-dlp.exe") --version
  Write-Output "✓ yt-dlp $v instalado en $BinDir"
} finally { Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue }
