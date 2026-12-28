"""Train one model per process. Re-run to resume from a completed epoch."""
import argparse
import gc
import os
import random
import shutil
from pathlib import Path

from study import DATA, ROOT, EPOCHS, NAMES, load_dell, matrix_for, read_data, stats, write_json

REPORT = ROOT / "dell-results.json"


def train(name, parts, info, micro, results):
    import torch
    from torch.nn.functional import cross_entropy
    from neural import build, encode, export, logits

    transformer = name == "distilbert"
    batch = 16 if transformer else 32
    micro = micro if transformer else 32
    epochs = EPOCHS[name]
    run = ROOT/"runs"/info["split_id"][:16]/name
    run.mkdir(parents=True, exist_ok=True)
    checkpoint = run/"last.pt"
    final = run/"best"
    if name in results and (final/"model.safetensors").is_file():
        print(f"{NAMES[name]} already finished for these splits. Skipping.")
        return
    if shutil.disk_usage(run).free < (4 if transformer else 1)*2**30:
        raise SystemExit("Make more disk space before training. Allow 4 GiB for the transformer run.")
    torch.manual_seed(42)
    torch.backends.cudnn.benchmark = False
    print(f"{NAMES[name]} | microbatch {micro} | effective batch {batch} | {epochs} epochs")
    model, encoder = build(name, final, parts["train"])
    model.to("cuda")
    optimizer = torch.optim.AdamW(model.parameters(), lr=2e-5 if transformer else 1e-3,
                                  weight_decay=0.01, foreach=False)
    scaler = torch.amp.GradScaler("cuda", enabled=transformer)
    history, best = [], None
    if checkpoint.exists():
        print("Restoring previous epoch from", checkpoint)
        state = torch.load(checkpoint, map_location="cpu", weights_only=True)
        if state["split_id"] != info["split_id"] or state["name"] != name:
            raise ValueError("Checkpoint and data differ")
        model.load_state_dict(state["model"])
        optimizer.load_state_dict(state["optimizer"])
        scaler.load_state_dict(state["scaler"])
        history, best = state["history"], state["best"]
        del state
        gc.collect()
    sequences = {k:encode(name, encoder, rows) for k,rows in parts.items()}

    @torch.inference_mode()
    def evaluate(split):
        model.eval()
        preds = []
        data = sequences[split]
        for i in range(0, len(data), micro):
            outputs = logits(name, model, encoder, data[i:i+micro], "cuda")
            if not torch.isfinite(outputs).all():
                raise RuntimeError("Non-finite evaluation scores")
            preds.extend(outputs.argmax(1).tolist())
        return stats(matrix_for(parts[split], preds))

    for epoch in range(len(history)+1, epochs+1):
        model.train()
        torch.manual_seed(42+epoch)
        order = list(range(len(parts["train"])))
        random.Random(42+epoch).shuffle(order)
        for start in range(0, len(order), batch):
            group = order[start:start+batch]
            optimizer.zero_grad(set_to_none=True)
            for j in range(0, len(group), micro):
                ids = group[j:j+micro]
                features = [sequences["train"][i] for i in ids]
                labels = torch.tensor([parts["train"][i][1] for i in ids], device="cuda")
                with torch.autocast("cuda", dtype=torch.float16, enabled=transformer):
                    scores = logits(name, model, encoder, features, "cuda")
                    loss = cross_entropy(scores, labels, reduction="sum") / len(group)
                if not torch.isfinite(loss):
                    raise RuntimeError("Training loss is not finite. Stopped before writing a checkpoint.")
                scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(optimizer)
            scaler.update()
            if start % (batch*40) == 0:
                print(f"Epoch {epoch}/{epochs}: {start+len(group)}/{len(order)}", flush=True)
        f1 = evaluate("val")["macro_f1"]
        if not history or f1 > max(history):
            best = {k: v.detach().cpu().clone() for k,v in model.state_dict().items()}
        history.append(f1)
        print(f"Epoch {epoch}/{epochs} | validation macro F1 {f1:.4f} | best {max(history):.4f}")
        temp = checkpoint.with_suffix(".tmp")
        torch.save(dict(split_id=info["split_id"], name=name, model=model.state_dict(),
                        optimizer=optimizer.state_dict(), scaler=scaler.state_dict(),
                        history=history, best=best), temp)
        os.replace(temp, checkpoint)
    model.load_state_dict(best)
    result = evaluate("test")
    result.update(validation=history, best_epoch=history.index(max(history))+1)
    export(name, model.cpu(), encoder, final)
    results[name] = result
    write_json(REPORT, {**info, "models": results})
    print(f"{NAMES[name]} test macro F1 {result['macro_f1']:.4f} | accuracy {result['accuracy']:.4f}")
    print("Model:", final, "\nAggregate report:", REPORT)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("name", choices=[*EPOCHS, "check"])
    parser.add_argument("--data", type=Path, default=DATA)
    parser.add_argument("--micro", type=int, choices=[1,2,4], default=4)
    args = parser.parse_args()
    parts, info = read_data(args.data)
    print("Data ID", info["split_id"][:16], "Counts [Neutral, Stress, Depression]", info["sizes"])
    results = load_dell(REPORT, info)
    if args.name == "check":
        return
    from gpu_check import check
    check()
    import torch
    try:
        train(args.name, parts, info, args.micro, results)
    except torch.cuda.OutOfMemoryError:
        print("CUDA ran out of memory. Close GPU applications and rerun with --micro 1 for DistilBERT.")
        raise SystemExit(42)


if __name__ == "__main__":
    main()
