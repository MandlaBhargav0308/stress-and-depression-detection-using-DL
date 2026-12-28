"""Single-origin research demo. Load only the project's trusted local pipeline."""
import hashlib
import os
import warnings
from contextlib import asynccontextmanager
from pathlib import Path
from threading import BoundedSemaphore
from typing import Literal
from study import NAMES

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from sklearn.exceptions import InconsistentVersionWarning

ROOT = Path(__file__).resolve().parent
MODEL = ROOT / "models/tfidf_svm_baseline.joblib"
LABELS = ["Neutral", "Stress", "Depression"]
slots = BoundedSemaphore(4)
deep_slots = BoundedSemaphore(1)
extra = {}


def scores_for(model, text):
    return normalize(model.decision_function([text])[0])


def normalize(raw):
    scores = np.asarray(raw, dtype=float)
    if scores.shape != (3,) or not np.isfinite(scores).all():
        raise ValueError("Invalid model output")
    weights = np.exp(scores - scores.max())
    return weights / weights.sum()


def load(path):
    with warnings.catch_warnings():
        warnings.simplefilter("error", InconsistentVersionWarning)
        model = joblib.load(path)
    if list(model.classes_) != [0, 1, 2]:
        raise ValueError("Expected classes 0, 1 and 2")
    scores_for(model, "A short example.")
    return model


@asynccontextmanager
async def lifespan(app):
    app.state.model = None
    app.state.version = None
    if MODEL.exists() or os.getenv("REQUIRE_MODEL") == "1":
        app.state.model = load(MODEL)
        with MODEL.open("rb") as source:
            app.state.version = hashlib.file_digest(source, "sha256").hexdigest()[:12]
    yield


app = FastAPI(title="Early Distress Signal Screener", lifespan=lifespan)
app.mount("/web", StaticFiles(directory=ROOT / "web"), name="web")


@app.middleware("http")
async def guard(request: Request, call_next):
    if request.method == "POST":
        size = request.headers.get("content-length", "")
        if not size.isdecimal() or len(size) > 6 or int(size) > 16384 or "transfer-encoding" in request.headers:
            return JSONResponse({"detail": "Invalid payload size"}, 413)
        if request.headers.get("content-type", "").split(";")[0] != "application/json":
            return JSONResponse({"detail": "JSON required"}, 415)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path == "/" or request.url.path.startswith("/web/"):
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; "
            "base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    return response


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return JSONResponse({"detail": "Enter 1–1500 characters."}, 422)


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(ROOT / "web/index.html")


@app.get("/health")
def health():
    models = (["svm"] if app.state.model is not None else []) + list(extra)
    ready = bool(models)
    return JSONResponse({"ready": ready, "version": app.state.version,
                         "models": {k:NAMES[k] for k in models},
                         "evaluation": (ROOT / "web/study.json").is_file()}, 200 if ready else 503)


class Sample(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    model: Literal["svm", "bilstm", "distilbert"] = "svm"
    text: str = Field(min_length=1, max_length=1500)


@app.post("/predict")
def predict(req: Sample):
    if (req.model == "svm" and app.state.model is None) or (req.model != "svm" and req.model not in extra):
        raise HTTPException(503, "Model unavailable")
    pool = slots if req.model == "svm" else deep_slots
    if not pool.acquire(blocking=False):
        raise HTTPException(429, "Busy", headers={"Retry-After": "2"})
    try:
        if req.model == "svm":
            weights = scores_for(app.state.model, req.text)
            version = app.state.version
        else:
            score, version = extra[req.model]
            weights = normalize(score(req.text))
    except Exception:
        raise HTTPException(503, "Inference unavailable") from None
    finally:
        pool.release()
    best = int(weights.argmax())
    values = dict(zip(LABELS, [round(float(w) * 100, 1) for w in weights]))
    return {"label": LABELS[best], "class_id": best, "scores": values,
            "confidence": values[LABELS[best]], "model": NAMES[req.model],
            "version": version, "score_type": "relative, uncalibrated"}
