import csv
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient
from sklearn.metrics import f1_score, recall_score

import api
import study
from test_lab import fixture


class StudyTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name)
        self.report = self.path/"dell-results.json"
        self.output = self.path/"study.json"
        self.model = self.path/"fixture.joblib"
        fixture(self.model)
        for split in study.SPLITS:
            with (self.path/(split+".csv")).open("w", newline="", encoding="utf-8-sig") as f:
                writer = csv.writer(f)
                writer.writerow(["text", "label", "extra"])
                for label, word in enumerate(["library", "workload", "empty"]):
                    writer.writerow([f"{split} private {word}", label, "do not publish"])
        self.data, self.info = study.read_data(self.path)
        m = [[1,0,0],[0,1,0],[0,1,0]]
        self.sample = {**self.info, "models": {k:{"matrix":m, "validation":[0.4]*n,
                       "macro_f1":1.0, "extra":"private"} for k,n in study.EPOCHS.items()}}

    def test_end_to_end(self):
        study.write_json(self.report, self.sample)
        study.surface(self.model, self.path, self.report, self.output)
        raw = self.output.read_text()
        self.assertNotIn("private",raw)
        self.assertNotIn("do not publish",raw)
        result = json.loads(raw)["models"]
        self.assertEqual(set(result), set(study.NAMES))
        self.assertEqual(result["svm"]["accuracy"], 1)
        self.assertAlmostEqual(result["bilstm"]["macro_f1"], 5/9)
        self.assertEqual(result["distilbert"]["best_epoch"], 1)

    def test_svm_only(self):
        study.surface(self.model, self.path, self.report, self.output)
        self.assertEqual(list(json.loads(self.output.read_text())["models"]), ["svm"])

    def test_reject_mismatch(self):
        study.write_json(self.report, self.sample)
        test = self.path/"test.csv"
        test.write_text(test.read_text(encoding="utf-8-sig").replace("empty","different"))
        with self.assertRaisesRegex(ValueError, "differs"):
            study.surface(self.model, self.path, self.report, self.output)

    def test_duplicates(self):
        (self.path/"test.csv").write_bytes((self.path/"val.csv").read_bytes())
        with self.assertRaisesRegex(ValueError,"Repeated"):
            study.read_data(self.path)

    def test_reject_invalid_counts(self):
        self.sample["models"]["bilstm"]["matrix"][0][0] = -1
        study.write_json(self.report, self.sample)
        with self.assertRaisesRegex(ValueError,"counts"):
            study.load_dell(self.report, self.info)

    def test_metric_math(self):
        rng = np.random.default_rng(42)
        y = rng.integers(3,size=555)
        predicted = rng.integers(3,size=555)
        stats = study.stats(study.matrix_for(zip([""]*555,y),predicted))
        self.assertAlmostEqual(stats["macro_f1"], f1_score(y,predicted,average="macro"))
        self.assertAlmostEqual(stats["macro_recall"], recall_score(y,predicted,average="macro"))

    def test_select_available(self):
        with patch.object(api, "MODEL", self.path/"missing"), patch.dict("os.environ", REQUIRE_MODEL="0"), \
                patch.dict(api.extra, {"bilstm":(lambda text:[0,2,-1], "fixture")}):
            with TestClient(api.app) as client:
                self.assertEqual(client.get("/health").json()["models"], {"bilstm":"BiLSTM"})
                def post(name):
                    return client.post("/predict",json={"model":name,"text":"workload"})
                self.assertEqual(post("bilstm").json()["label"], "Stress")
                self.assertEqual(post("svm").status_code,503)
                self.assertEqual(post("distilbert").status_code,503)
                self.assertEqual(post("unknown").status_code,422)
