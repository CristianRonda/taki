# Instala whisper.cpp y su modelo «base» (~150 MB) para sacar la letra con IA
# en esta compu cuando LRCLIB no la tiene.
$ErrorActionPreference = "Stop"
$BinDir = if ($env:TAKI_BIN_DIR) { $env:TAKI_BIN_DIR } else { Join-Path $env:APPDATA "Taki\bin" }
$Zip = "https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip"
$Model = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin"

Write-Output "→ Carpeta destino: $BinDir"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
$Tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("taki-whisper-" + [guid]::NewGuid())
New-Item -ItemType Directory -Force -Path $Tmp | Out-Null
try {
  if (-not (Test-Path (Join-Path $BinDir "whisper-cli.exe"))) {
    Write-Output "→ Descargando whisper.cpp…"
    Invoke-WebRequest -Uri $Zip -OutFile (Join-Path $Tmp "w.zip") -UseBasicParsing
    Expand-Archive -Path (Join-Path $Tmp "w.zip") -DestinationPath (Join-Path $Tmp "w") -Force
    Get-ChildItem -Path (Join-Path $Tmp "w") -Recurse -Include *.exe,*.dll | Copy-Item -Destination $BinDir -Force
    if (-not (Test-Path (Join-Path $BinDir "whisper-cli.exe"))) { Write-Output "ERROR: el zip no trae whisper-cli.exe"; exit 3 }
  }
  if (-not (Test-Path (Join-Path $BinDir "ggml-base.bin"))) {
    Write-Output "→ Descargando el modelo (~150 MB)…"
    Invoke-WebRequest -Uri $Model -OutFile (Join-Path $Tmp "ggml-base.bin") -UseBasicParsing
    Move-Item (Join-Path $Tmp "ggml-base.bin") (Join-Path $BinDir "ggml-base.bin") -Force
  }
  Write-Output "✓ whisper.cpp listo en $BinDir"
} finally {
  Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue
}
