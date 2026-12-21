import os
import json
import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from torch.utils.data import Dataset, DataLoader
from collections import Counter
from sklearn.metrics import classification_report, f1_score, recall_score

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
MAX_LEN = 128
BATCH_SIZE = 32
EPOCHS = 8
EMBED_DIM = 128
HIDDEN_DIM = 128
VOCAB_SIZE = 15000

def tokenize(text):
    return str(text).lower().split()

train_df = pd.read_csv("data/train.csv")
val_df = pd.read_csv("data/val.csv")
test_df = pd.read_csv("data/test.csv")

# Build vocabulary from training set only
counter = Counter()
for t in train_df["text"]:
    counter.update(tokenize(t))
vocab = {"<PAD>": 0, "<UNK>": 1}
for word, _ in counter.most_common(VOCAB_SIZE - 2):
    vocab[word] = len(vocab)

def encode(text):
    ids = [vocab.get(w, 1) for w in tokenize(text)[:MAX_LEN]]
    return ids + [0] * (MAX_LEN - len(ids))

class TextDataset(Dataset):
    def __init__(self, df):
        self.X = torch.tensor([encode(t) for t in df["text"]], dtype=torch.long)
        self.y = torch.tensor(df["label"].values, dtype=torch.long)
    def __len__(self):
        return len(self.y)
    def __getitem__(self, idx):
        return self.X[idx], self.y[idx]

train_loader = DataLoader(TextDataset(train_df), batch_size=BATCH_SIZE, shuffle=True)
val_loader = DataLoader(TextDataset(val_df), batch_size=BATCH_SIZE)
test_loader = DataLoader(TextDataset(test_df), batch_size=BATCH_SIZE)

class BiLSTMClassifier(nn.Module):
    def __init__(self, vocab_size, embed_dim, hidden_dim, num_classes=3):
        super().__init__()
        self.embed = nn.Embedding(vocab_size, embed_dim, padding_idx=0)
        self.lstm = nn.LSTM(embed_dim, hidden_dim, batch_first=True, bidirectional=True, dropout=0.3)
        self.drop = nn.Dropout(0.4)
        self.fc = nn.Linear(hidden_dim * 2, num_classes)
    def forward(self, x):
        e = self.embed(x)
        out, _ = self.lstm(e)
        pooled = out.mean(dim=1)
        return self.fc(self.drop(pooled))

model = BiLSTMClassifier(len(vocab), EMBED_DIM, HIDDEN_DIM).to(DEVICE)
criterion = nn.CrossEntropyLoss()
optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3)

os.makedirs("models", exist_ok=True)
best_f1 = 0.0

for epoch in range(1, EPOCHS + 1):
    model.train()
    for X, y in train_loader:
        X, y = X.to(DEVICE), y.to(DEVICE)
        optimizer.zero_grad()
        loss = criterion(model(X), y)
        loss.backward()
        optimizer.step()

    model.eval()
    preds, trues = [], []
    with torch.no_grad():
        for X, y in val_loader:
            logits = model(X.to(DEVICE))
            preds.extend(logits.argmax(dim=1).cpu().numpy())
            trues.extend(y.numpy())
    val_f1 = f1_score(trues, preds, average="macro")
    print(f"Epoch {epoch}/{EPOCHS} | Val Macro F1: {val_f1:.4f}")
    if val_f1 > best_f1:
        best_f1 = val_f1
        torch.save(model.state_dict(), "models/bilstm_best.pt")

# Test evaluation
model.load_state_dict(torch.load("models/bilstm_best.pt", map_location=DEVICE))
model.eval()
preds, trues = [], []
with torch.no_grad():
    for X, y in test_loader:
        preds.extend(model(X.to(DEVICE)).argmax(dim=1).cpu().numpy())
        trues.extend(y.numpy())

print("\n=== BiLSTM Test Results ===")
print(classification_report(trues, preds, target_names=["Neutral", "Stress", "Depression"], digits=4))
with open("models/bilstm_vocab.json", "w", encoding="utf-8") as f:
    json.dump(vocab, f)
print("Saved models/bilstm_best.pt and models/bilstm_vocab.json")
