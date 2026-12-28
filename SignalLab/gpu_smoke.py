"""A small CUDA training and reload check with invented inputs. No network."""
from pathlib import Path
from tempfile import TemporaryDirectory

import torch
from torch.nn.functional import cross_entropy
from transformers import DistilBertConfig, DistilBertForSequenceClassification, DistilBertTokenizerFast

from neural import build, encode, export, logits

rows = [("red",0),("blue green",1),("green blue red",2)]


def smoke(name, folder):
    if name == "bilstm":
        model, encoder = build(name, folder, rows)
    else:
        vocab = folder/"vocab.txt"
        vocab.write_text("[PAD]\n[UNK]\n[CLS]\n[SEP]\n[MASK]\nred\nblue\ngreen\n")
        encoder = DistilBertTokenizerFast(vocab_file=str(vocab))
        model = DistilBertForSequenceClassification(DistilBertConfig(
            vocab_size=len(encoder), n_layers=1, dim=32, hidden_dim=64, n_heads=2, num_labels=3))
    model.cuda().train()
    seq = encode(name, encoder, rows)
    opt = torch.optim.AdamW(model.parameters(),lr=0.001)
    with torch.autocast("cuda", dtype=torch.float16, enabled=name=="distilbert"):
        loss = cross_entropy(logits(name, model, encoder, seq, "cuda"), torch.arange(3, device="cuda"))
    scaler = torch.amp.GradScaler("cuda", enabled=name=="distilbert")
    scaler.scale(loss).backward()
    scaler.step(opt)
    scaler.update()
    if not torch.isfinite(loss):
        raise RuntimeError("Non-finite smoke loss")
    model.cpu().eval()
    export(name, model, encoder, folder/"saved")
    restored, tok = build(name, folder/"saved")
    restored.eval()
    with torch.inference_mode():
        expected = logits(name, model, encoder, seq, "cpu")
        got = logits(name, restored, tok, encode(name,tok,rows), "cpu")
        torch.testing.assert_close(got, expected)
        if got.shape != (3,3):
            raise ValueError("Unexpected score shape")
    print(name, "CUDA and reload check passed.")


if __name__ == "__main__":
    for key in ("bilstm", "distilbert"):
        with TemporaryDirectory() as tmp:
            smoke(key, Path(tmp))
