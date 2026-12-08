"""Keep only the voice of a recording (Demucs), so no music or instrument is left in it.

Usage: vocals.py IN.wav OUT.wav   (44.1 kHz stereo in)
Prints the level, in dB, of what was taken away compared with the voice.
"""
import json
import sys

import numpy as np
import soundfile as sf
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model

data, rate = sf.read(sys.argv[1], dtype="float32", always_2d=True)
model = get_model("htdemucs")
model.eval()
wav = torch.from_numpy(data.T)
mean, std = wav.mean(), wav.std() + 1e-8
with torch.no_grad():
    parts = apply_model(model, ((wav - mean) / std)[None], device="cpu", split=True, overlap=0.25)[0]
voice = (parts[model.sources.index("vocals")] * std + mean).numpy()
rms = lambda x: float(np.sqrt(np.mean(np.square(x))) + 1e-9)
sf.write(sys.argv[2], np.clip(voice.T, -1, 1), rate)
print(json.dumps({"removed_db": round(20 * np.log10(rms(wav.numpy() - voice) / rms(voice)), 1)}))
