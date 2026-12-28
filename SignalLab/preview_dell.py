"""Preview saved neural models locally without uploading weights or requiring a second SVM."""
import threading
import webbrowser

import torch
import uvicorn

import api
from neural import build, encode, logits
from study import DATA, ROOT, NAMES, read_data, load_dell, fingerprint, write_json


def predictor(name, folder):
    model, encoder = build(name, folder)
    model.eval()

    @torch.inference_mode()
    def score(text):
        items = encode(name, encoder, [(text, 0)])
        return logits(name, model, encoder, items, "cpu")[0].numpy()

    return score


if __name__ == "__main__":
    torch.set_num_threads(2)
    _, info = read_data(DATA)
    results = load_dell(ROOT/"dell-results.json", info)
    if not results:
        raise SystemExit("Train a model first.")
    for name in results:
        path = ROOT/"runs"/info["split_id"][:16]/name/"best"
        print("Loading", NAMES[name], "for local CPU prediction")
        api.extra[name] = (predictor(name, path), fingerprint(path/"model.safetensors"))
    write_json(ROOT/"web/study.json", {**info, "version": None, "models": results})
    threading.Timer(2, webbrowser.open, args=["http://127.0.0.1:8000/"]).start()
    uvicorn.run(api.app, host="127.0.0.1", port=8000, access_log=False)
