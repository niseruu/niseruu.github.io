# /// script
# requires-python = ">=3.11"
# dependencies = ["onnxruntime==1.32.0", "tokenizers==0.23.3", "numpy==2.4.6"]
# ///
"""Turns src/data/coffee/notes.json into src/data/coffee/note-similarity.json.

Run `npm run coffee:notes` after adding a tasting note. It runs on this computer only: the site just
reads the finished numbers. The model (all-MiniLM-L6-v2, 23 MB, Apache-2.0) only turns text into
vectors, and is downloaded once into node_modules/.cache.
"""
import hashlib, json, urllib.request
from pathlib import Path

import numpy as np
import onnxruntime
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "src/data/coffee"
CACHE = ROOT / "node_modules/.cache/coffee-notes"
SOURCE = "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/"
FILES = {
    "onnx/model_quantized.onnx": "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
    "tokenizer.json": "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0",
}


def fetch(name, digest):
    path = CACHE / Path(name).name
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        print(f"Downloading {name}")
        path.write_bytes(urllib.request.urlopen(SOURCE + name, timeout=120).read())
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        path.unlink()
        raise SystemExit(f"{name} is not the expected file. Run this again.")
    return str(path)


model, tokenizer = (fetch(*item) for item in FILES.items())
notes = json.loads((DATA / "notes.json").read_text())
# Notes with the same description are the same flavour, so they share a row.
flavours = list(dict.fromkeys(notes.values()))

tokenizer = Tokenizer.from_file(tokenizer)
tokenizer.enable_padding()
encoded = tokenizer.encode_batch(flavours)
ids = np.array([item.ids for item in encoded])
mask = np.array([item.attention_mask for item in encoded])
hidden = onnxruntime.InferenceSession(model).run(
    None, {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)}
)[0]
vectors = (hidden * mask[..., None]).sum(1) / mask.sum(1)[:, None]
vectors /= np.linalg.norm(vectors, axis=1, keepdims=True)
# Every flavour text is a bit alike. Taking the average away leaves what sets each one apart.
vectors -= vectors.mean(0)
vectors /= np.linalg.norm(vectors, axis=1, keepdims=True)
similarity = np.clip(np.rint(vectors @ vectors.T * 100), 0, 100).astype(int)

rows = ",\n".join("    " + json.dumps(row, separators=(",", ":")) for row in similarity.tolist())
index = json.dumps({name: flavours.index(text) for name, text in notes.items()}, ensure_ascii=False)
(DATA / "note-similarity.json").write_text(f'{{\n  "index": {index},\n  "rows": [\n{rows}\n  ]\n}}\n')
print(f"{len(notes)} notes, {len(flavours)} flavours")
