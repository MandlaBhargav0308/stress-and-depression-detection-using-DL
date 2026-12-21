import joblib
import numpy as np
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

app = FastAPI(title="Early Distress Signal API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

model = joblib.load("models/tfidf_svm_baseline.joblib")
label_map = {0: "Neutral", 1: "Stress", 2: "Depression"}

class TextRequest(BaseModel):
    text: str

def softmax(x):
    e_x = np.exp(x - np.max(x))
    return e_x / e_x.sum()

@app.post("/predict")
def predict(req: TextRequest):
    scores = model.decision_function([req.text])[0]
    probs = softmax(scores)
    pred = int(np.argmax(probs))
    return {
        "label": label_map[pred],
        "class_id": pred,
        "confidence": round(float(probs[pred]) * 100, 1),
        "scores": {
            label_map[i]: round(float(probs[i]) * 100, 1)
            for i in range(3)
        },
        "model": "TF-IDF + LinearSVC Baseline",
    }
