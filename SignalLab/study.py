"""Shared checks and aggregate reports. No posts, tokens, paths or user IDs in exports."""
import csv
import hashlib
import json
import math
import os
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT.parent / "data"
MODEL = ROOT.parent / "models" / "tfidf_svm_baseline.joblib"
LABELS = ["Neutral", "Stress", "Depression"]
NAMES = {"svm": "TF-IDF + LinearSVC", "bilstm": "BiLSTM", "distilbert": "DistilBERT"}
SPLITS = ("train", "val", "test")
EPOCHS = {"bilstm": 8, "distilbert": 4}


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, indent=2, allow_nan=False), encoding="utf8")
    os.replace(temp, path)


def fingerprint(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()[:12]


def read_data(folder):
    parts, sizes, seen = {}, {}, set()
    digest = hashlib.sha256()
    for split in SPLITS:
        rows = []
        path = folder / (split + ".csv")
        if not path.is_file():
            raise FileNotFoundError(f"Missing {path}. Copy train.csv, val.csv and test.csv from the Surface into {folder}.")
        with path.open(encoding="utf-8-sig", newline="") as f:
            for i, row in enumerate(csv.DictReader(f), 2):
                text = (row.get("text") or "").strip()
                label = (row.get("label") or "").strip()
                if not text or label not in ("0", "1", "2"):
                    raise ValueError(f"Invalid text or label in {path.name}, row {i}")
                if text in seen:
                    raise ValueError(f"Repeated passage in {path.name}, row {i}. Check the original split.")
                seen.add(text)
                rows.append((text, int(label)))
                digest.update(json.dumps([split, text, int(label)], ensure_ascii=False).encode("utf8"))
        counts = Counter(y for x, y in rows)
        if len(counts) != 3:
            raise ValueError(f"Expected all three classes in {path.name}")
        parts[split] = rows
        sizes[split] = [counts[i] for i in range(3)]
    return parts, {"split_id": digest.hexdigest(), "sizes": sizes}


def matrix_for(rows, predictions):
    m = [[0]*3 for _ in range(3)]
    for (_, y), p in zip(rows, predictions, strict=True):
        if int(p) not in range(3):
            raise ValueError("Invalid predicted label")
        m[y][int(p)] += 1
    return m


def stats(m):
    result = []
    total = sum(map(sum, m))
    for i in range(3):
        tp, support, predicted = m[i][i], sum(m[i]), sum(row[i] for row in m)
        result.append({"precision": tp/max(predicted, 1), "recall": tp/max(support, 1),
                       "f1": 2*tp/max(support+predicted, 1), "support": support})
    return {"matrix": m, "classes": result, "accuracy": sum(m[i][i] for i in range(3))/total,
            "macro_f1": sum(c["f1"] for c in result)/3,
            "macro_recall": sum(c["recall"] for c in result)/3}


def validate_result(name, record, sizes):
    if name not in NAMES or not isinstance(record, dict):
        raise ValueError("Unexpected model")
    m = record["matrix"]
    if (not isinstance(m, list) or len(m) != 3 or
        any(not isinstance(row, list) or len(row) != 3 or
            any(type(x) is not int or x < 0 for x in row) for row in m) or
        list(map(sum, m)) != sizes["test"]):
        raise ValueError(f"{name} test counts do not match this dataset")
    verified = stats(m)
    if name in EPOCHS:
        history = record["validation"]
        if (not isinstance(history, list) or len(history) != EPOCHS[name] or
                any(type(x) not in (int, float) or not math.isfinite(x) or not 0 <= x <= 1 for x in history)):
            raise ValueError("Invalid validation scores")
        verified.update(validation=history, best_epoch=history.index(max(history))+1)
    return verified


def load_dell(file, info):
    if not file.exists():
        return {}
    if file.stat().st_size > 64000:
        raise ValueError("Use only the small dell-results.json report")
    data = json.loads(file.read_text(encoding="utf8"))
    if data["split_id"] != info["split_id"] or data["sizes"] != info["sizes"]:
        raise ValueError("Dell data differs from the Surface. Use the same three CSVs in the same order.")
    models = data["models"]
    if not isinstance(models, dict) or not models or set(models) - set(EPOCHS):
        raise ValueError("Unexpected report format")
    return {k: validate_result(k, v, info["sizes"]) for k, v in models.items()}


def surface(model_path=MODEL, folder=DATA, report=ROOT/"dell-results.json", out=ROOT/"web/study.json"):
    from api import load
    parts, info = read_data(folder)
    model = load(model_path)
    test = parts["test"]
    predicted = model.predict([x for x, y in test])
    baseline = stats(matrix_for(test, predicted))
    results = {"svm": baseline, **load_dell(report, info)}
    print("Test Macro F1")
    for key, row in results.items():
        print(f'  {NAMES[key]} = {row["macro_f1"]:.4f}')
    write_json(out, {**info, "version": fingerprint(model_path), "models": results})


if __name__ == "__main__":
    surface()
