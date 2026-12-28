"""Shared network definitions for Dell training and optional local inference."""
import json
from collections import Counter

import torch
from torch import nn
from torch.nn.utils.rnn import pack_padded_sequence, pad_sequence, pad_packed_sequence

from study import LABELS

SOURCE = "distilbert/distilbert-base-uncased"


class BiLSTM(nn.Module):
    def __init__(self, size):
        super().__init__()
        self.embedding = nn.Embedding(size, 128, padding_idx=0)
        self.lstm = nn.LSTM(128, 128, batch_first=True, bidirectional=True)
        self.dropout = nn.Dropout(0.4)
        self.fc = nn.Linear(256, 3)

    def forward(self, ids, lengths):
        # Padding must never influence the backward pass or temporal mean.
        packed = pack_padded_sequence(self.embedding(ids), lengths, batch_first=True, enforce_sorted=False)
        output, _ = self.lstm(packed)
        values, _ = pad_packed_sequence(output, batch_first=True)
        mean = values.sum(1) / lengths.to(values.device).unsqueeze(1)
        return self.fc(self.dropout(mean))


def vocabulary(rows):
    counts = Counter(word for text, _ in rows for word in text.lower().split())
    vocab = {"<PAD>": 0, "<UNK>": 1}
    for word, _ in counts.most_common(14998):
        vocab[word] = len(vocab)
    return vocab


def build(name, folder, rows=None):
    if name == "bilstm":
        if rows is not None:
            vocab = vocabulary(rows)
        else:
            vocab = json.loads((folder/"vocab.json").read_text(encoding="utf8"))
        model = BiLSTM(len(vocab))
        if rows is None:
            from safetensors.torch import load_file
            model.load_state_dict(load_file(str(folder/"model.safetensors")))
        return model, vocab
    from transformers import AutoModelForSequenceClassification, AutoTokenizer
    src = SOURCE if rows is not None else str(folder)
    tok = AutoTokenizer.from_pretrained(src, local_files_only=rows is None)
    model = AutoModelForSequenceClassification.from_pretrained(
        src, num_labels=3, use_safetensors=True, local_files_only=rows is None,
        id2label=dict(enumerate(LABELS)), label2id={v:i for i,v in enumerate(LABELS)})
    return model, tok


def encode(name, encoder, rows):
    if name == "bilstm":
        return [torch.tensor([encoder.get(w, 1) for w in text.lower().split()[:128]] or [1],
                             dtype=torch.long) for text, _ in rows]
    return encoder([x for x, _ in rows], truncation=True, max_length=256, padding=False)["input_ids"]


def logits(name, model, encoder, sequences, device):
    if name == "bilstm":
        ids = pad_sequence(sequences, batch_first=True, padding_value=0)
        return model(ids.to(device), torch.tensor([len(s) for s in sequences]))
    batch = encoder.pad({"input_ids": sequences}, padding=True, pad_to_multiple_of=8,
                        return_tensors="pt", return_attention_mask=True)
    return model(**batch.to(device)).logits


def export(name, model, encoder, folder):
    folder.mkdir(exist_ok=True, parents=True)
    if name == "bilstm":
        from safetensors.torch import save_file
        save_file(model.state_dict(), str(folder/"model.safetensors"))
        (folder/"vocab.json").write_text(json.dumps(encoder), encoding="utf8")
    else:
        model.save_pretrained(folder, safe_serialization=True)
        encoder.save_pretrained(folder)
