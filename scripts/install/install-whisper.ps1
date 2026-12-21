# Instala whisper.cpp y su modelo «large-v3-turbo» (~550 MB) para sacar la letra con IA
# en esta compu cuando LRCLIB no la tiene.
$ErrorActionPreference = "Stop"
$BinDir = if ($env:TAKI_BIN_DIR) { $env:TAKI_BIN_DIR } else { Join-Path $env:APPDATA "Taki\bin" }
$Zip = "https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip"
$ModelName = "ggml-large-v3-turbo-q5_0.bin"
$Model = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$ModelName"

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
  if (-not (Test-Path (Join-Path $BinDir $ModelName))) {
    Write-Output "→ Descargando el modelo (~550 MB; entiende el canto mucho mejor que el «base»)…"
    Invoke-WebRequest -Uri $Model -OutFile (Join-Path $Tmp $ModelName) -UseBasicParsing
    Move-Item (Join-Path $Tmp $ModelName) (Join-Path $BinDir $ModelName) -Force
  }
  # El modelo «base» de antes ya no se usa.
  Remove-Item (Join-Path $BinDir "ggml-base.bin") -Force -ErrorAction SilentlyContinue
  Write-Output "✓ whisper.cpp listo en $BinDir"
} finally {
  Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue
}
