"""Where the faces are in a clip, where the camera changes, and a sheet of its frames to look at.

Usage: faces.py VIDEO --model yunet.onnx --out OUT.json --sheet SHEET.jpg
Output: {"width", "height", "samples": [{"t", "faces": [[x, y, w, h]], "cut"}]}
"""
import argparse
import json

import cv2
import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument("video")
parser.add_argument("--model", required=True)
parser.add_argument("--out", required=True)
parser.add_argument("--sheet", required=True)
args = parser.parse_args()

cap = cv2.VideoCapture(args.video)
fps = cap.get(cv2.CAP_PROP_FPS) or 30
width, height = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
small = 960 / max(width, 960)
size = (round(width * small), round(height * small))
finder = cv2.FaceDetectorYN.create(args.model, "", size, 0.7)

samples, frames, previous, n, due, changed = [], [], None, 0, 0.0, False
while cap.grab():
    t = n / fps
    n += 1
    ok, frame = cap.retrieve()
    if not ok:
        break
    # Every frame is compared with the one before it, so a change of camera is found on its exact frame.
    tiny = cv2.resize(frame, (64, 36)).astype(np.float32)
    cut = previous is not None and float(np.mean(np.abs(tiny - previous))) > 32
    previous = tiny
    if not cut and t < due:
        continue
    due = t + 0.25
    _, found = finder.detect(cv2.resize(frame, size))
    faces = [[round(float(v) / small) for v in f[:4]] for f in (found if found is not None else [])]
    samples.append({"t": round(t, 3), "faces": faces, "cut": bool(cut)})
    frames.append((t, cut, cv2.resize(frame, (384, round(384 * height / width)))))

# The sheet: a frame every few seconds, and the first of every new shot.
every = max(1, len(frames) // 12)
chosen = [f for i, (t, cut, f) in enumerate(frames) if cut or i % every == 0][:36]
while len(chosen) % 3:
    chosen.append(np.zeros_like(chosen[0]))
cv2.imwrite(args.sheet, np.vstack([np.hstack(chosen[i : i + 3]) for i in range(0, len(chosen), 3)]), [cv2.IMWRITE_JPEG_QUALITY, 80])

with open(args.out, "w", encoding="utf-8") as f:
    json.dump({"width": width, "height": height, "samples": samples}, f)
