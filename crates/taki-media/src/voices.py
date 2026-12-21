# Huella de la voz de cada línea de la letra (ECAPA-TDNN de SpeechBrain).
# Lo corre Taki con el Python de la separación de voz:
#   python voices.py <voz.wav 16 kHz mono> <segmentos.json> <carpeta del modelo>
# Escribe en stdout una lista JSON: por segmento, un vector o null (sin voz).
import json
import sys
import warnings

warnings.filterwarnings("ignore")

import soundfile as sf
import torch
from speechbrain.inference.speaker import EncoderClassifier

audio, segs_path, model_dir = sys.argv[1], sys.argv[2], sys.argv[3]
segs = json.load(open(segs_path))
from speechbrain.utils.fetching import LocalStrategy

# COPY: el modelo queda dentro de la carpeta de Taki (sin enlaces a otra caché).
enc = EncoderClassifier.from_hparams(
    source="speechbrain/spkrec-ecapa-voxceleb", savedir=model_dir, run_opts={"device": "cpu"}, local_strategy=LocalStrategy.COPY
)
data, sr = sf.read(audio, dtype="float32", always_2d=True)
wav = torch.from_numpy(data.mean(axis=1)).unsqueeze(0)
out = []
for a, b in segs:
    x = wav[:, int(a * sr / 1000) : int(b * sr / 1000)]
    # Muy corto o casi en silencio: no hay voz para reconocer.
    if x.shape[1] < sr * 0.6 or float(x.abs().mean()) < 1e-3:
        out.append(None)
        continue
    with torch.no_grad():
        out.append([round(v, 5) for v in enc.encode_batch(x).squeeze().tolist()])
json.dump(out, sys.stdout)
