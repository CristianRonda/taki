# Instala la separación de voz con IA (audio-separator + modelo Mel-Band RoFormer)
# para que la pista sin voz salga limpia y la guía de tono siga solo a la voz.
# Usa uv para traer su propio Python (no toca el del sistema). Baja ~1–2 GB.
$ErrorActionPreference = "Stop"
$BinDir = if ($env:TAKI_BIN_DIR) { $env:TAKI_BIN_DIR } else { Join-Path $env:APPDATA "Taki\bin" }
$SepDir = Join-Path $BinDir "separator"
$Model = if ($env:TAKI_SEPARATOR_MODEL) { $env:TAKI_SEPARATOR_MODEL } else { "vocals_mel_band_roformer.ckpt" }

# audio-separator usa ffmpeg (el que instala el Doctor en la carpeta de Taki, o uno del sistema).
$env:PATH = "$BinDir;$env:PATH"
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) { Write-Output "ERROR: falta ffmpeg. Instálalo primero desde el Doctor («ffmpeg») y vuelve a intentar."; exit 6 }

Write-Output "→ Carpeta destino: $SepDir"
New-Item -ItemType Directory -Force -Path (Join-Path $SepDir "models") | Out-Null

# Nombre del paquete de pip para un módulo que falta (casi siempre es el mismo).
function PipName([string]$Mod) {
  switch ($Mod) { "yaml" { "pyyaml" } "PIL" { "pillow" } "sklearn" { "scikit-learn" } "cv2" { "opencv-python" } default { $Mod } }
}

# Corre el programa y, si falla porque a Python le falta un módulo (una versión nueva que
# se olvidó de declararlo, como audio-separator 0.49.2 con `packaging`), lo instala en el
# Python de audio-separator y vuelve a probar. Así el arreglo es solo y sirve también
# para el próximo módulo olvidado.
function Heal([string]$Exe, [string[]]$ArgList) {
  for ($i = 0; $i -lt 6; $i++) {
    # Con "Stop", Windows PowerShell 5.1 corta en cuanto el programa escribe en stderr.
    $prev = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    $out = (& $Exe @ArgList 2>&1 | Out-String)
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($code -eq 0) { return $true }
    $m = [regex]::Matches($out, "No module named '([^'.]+)")
    if ($m.Count -eq 0) { Write-Output ($out.Trim() -split "`n" | Select-Object -Last 20); return $false }
    $mod = $m[$m.Count - 1].Groups[1].Value
    Write-Output "→ Faltaba el módulo de Python «$mod»: instalándolo…"
    & $Uv pip install --python $Py (PipName $mod)
  }
  Write-Output ($out.Trim() -split "`n" | Select-Object -Last 20)
  return $false
}

$Uv = (Get-Command uv -ErrorAction SilentlyContinue).Source
$LocalUv = Join-Path $SepDir "uv\uv.exe"
if (-not $Uv -and (Test-Path $LocalUv)) { $Uv = $LocalUv }
if (-not $Uv) {
  Write-Output "→ Instalando uv…"
  $env:UV_INSTALL_DIR = Join-Path $SepDir "uv"
  $env:UV_NO_MODIFY_PATH = "1"
  Invoke-RestMethod https://astral.sh/uv/install.ps1 | Invoke-Expression
  $Uv = $LocalUv
}
if (-not (Test-Path $Uv)) { Write-Output "ERROR: no se pudo instalar uv"; exit 2 }
Write-Output "→ uv: $Uv"

$env:UV_TOOL_DIR = Join-Path $SepDir "tools"
$env:UV_TOOL_BIN_DIR = $SepDir
$env:UV_PYTHON_INSTALL_DIR = Join-Path $SepDir "python"
Write-Output "→ Instalando audio-separator (puede tardar unos minutos)…"
# `--with packaging`: audio-separator 0.49.2 lo importa sin declararlo y sin él no abre.
& $Uv tool install --force --python 3.11 --with packaging "audio-separator[cpu]"
if ($LASTEXITCODE -ne 0) { Write-Output "ERROR: uv no pudo instalar audio-separator"; exit 3 }
$Cli = Join-Path $SepDir "audio-separator.exe"
$Py = Join-Path $SepDir "tools\audio-separator\Scripts\python.exe"
if (-not (Test-Path $Cli)) { Write-Output "ERROR: audio-separator no quedó instalado"; exit 3 }
if (-not (Heal $Py @("-I", "-c", "from audio_separator.separator import Separator"))) { Write-Output "ERROR: audio-separator quedó instalado pero no abre"; exit 3 }

Write-Output "→ Descargando el modelo $Model…"
& $Cli --download_model_only --model_filename $Model --model_file_dir (Join-Path $SepDir "models")
if ($LASTEXITCODE -ne 0) { Write-Output "ERROR: no se pudo bajar el modelo"; exit 4 }
Set-Content -Path (Join-Path $SepDir "model.txt") -Value $Model -Encoding ascii

# Reconocer voces (quién canta cada línea): SpeechBrain + modelo ECAPA (~80 MB).
Write-Output "→ Instalando el reconocedor de voces…"
& $Uv pip install --python $Py speechbrain soundfile
if ($LASTEXITCODE -ne 0) { Write-Output "ERROR: no se pudo instalar el reconocedor de voces"; exit 5 }
if (-not (Heal $Py @("-I", "-c", "import speechbrain.inference.speaker, soundfile"))) { Write-Output "ERROR: el reconocedor de voces no abre"; exit 5 }
$env:HF_HOME = Join-Path $SepDir "hf"
$Ecapa = (Join-Path $SepDir "models\ecapa") -replace "\\", "/"
& $Py -I -c "from speechbrain.inference.speaker import EncoderClassifier as E; from speechbrain.utils.fetching import LocalStrategy as L; E.from_hparams(source='speechbrain/spkrec-ecapa-voxceleb', savedir='$Ecapa', run_opts={'device': 'cpu'}, local_strategy=L.COPY)"
if ($LASTEXITCODE -ne 0) { Write-Output "ERROR: no se pudo bajar el modelo de voces"; exit 5 }
New-Item -ItemType File -Force -Path (Join-Path $SepDir "voices.ok") | Out-Null
Write-Output "✓ Separación de voz lista ($Cli, modelo $Model)"
