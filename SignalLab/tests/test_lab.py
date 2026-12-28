import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

import joblib
from fastapi.testclient import TestClient
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import make_pipeline
from sklearn.svm import LinearSVC

import api


def fixture(path):
    pipeline = make_pipeline(TfidfVectorizer(), LinearSVC())
    pipeline.fit(["library books", "deadline workload", "empty lost"], [0, 1, 2])
    joblib.dump(pipeline, path)


class TestLab(unittest.TestCase):
    def test_offline(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(api, "MODEL", Path(folder)/"missing"), patch.dict("os.environ", REQUIRE_MODEL="0"):
            with TestClient(api.app) as client:
                self.assertEqual(client.get("/").status_code, 200)
                self.assertEqual(client.get("/health").status_code, 503)
                self.assertEqual(client.post("/predict", json={"text":"hello"}).status_code, 503)

    def test_prediction(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(api, "MODEL", Path(folder)/"model"):
            fixture(api.MODEL)
            with TestClient(api.app) as client:
                self.assertEqual(client.get("/health").status_code, 200)
                self.assertEqual(client.get("/models/tfidf_svm_baseline.joblib").status_code, 404)
                for value in ["    ", "sensitive"*200, "sensitive"*3000]:
                    result = client.post("/predict", json={"text":value})
                    self.assertIn(result.status_code, [413, 422])
                    self.assertNotIn("sensitive", result.text)
                def send(i):
                    response = client.post("/predict", json={"text":["library","workload","lost"][i%3]})
                    self.assertIn(response.status_code, [200,429])
                    if response.status_code == 200:
                        self.assertEqual(response.json()["class_id"], i%3)
                    return response.status_code
                with ThreadPoolExecutor(12) as pool:
                    self.assertIn(200, list(pool.map(send, range(120))))
