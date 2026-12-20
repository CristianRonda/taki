# Instala ffmpeg (estático) en la carpeta de Taki (Windows).
# Alternativa: winget install Gyan.FFmpeg  (Taki también lo encuentra en el PATH)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$BinDir = if ($env:TAKI_BIN_DIR) { $env:TAKI_BIN_DIR } else { Join-Path $env:APPDATA "Taki\bin" }
$Url = "https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-win32-x64.gz"

Write-Output "→ Carpeta destino: $BinDir"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
$Tmp = Join-Path ([IO.Path]::GetTempPath()) ("taki-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $Tmp | Out-Null
try {
  Write-Output "→ Descargando ffmpeg (~25 MB)…"
  Invoke-WebRequest $Url -OutFile "$Tmp\ffmpeg.gz" -UseBasicParsing
  $in = [IO.File]::OpenRead("$Tmp\ffmpeg.gz")
  $out = [IO.File]::Create("$Tmp\ffmpeg.exe")
  $gz = New-Object IO.Compression.GZipStream($in, [IO.Compression.CompressionMode]::Decompress)
  $gz.CopyTo($out); $gz.Close(); $out.Close(); $in.Close()
  Move-Item -Force "$Tmp\ffmpeg.exe" (Join-Path $BinDir "ffmpeg.exe")
  $v = (& (Join-Path $BinDir "ffmpeg.exe") -hide_banner -version)[0]
  Write-Output "✓ $v instalado en $BinDir"
} finally { Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue }
