"""Package only the explicitly listed site assets. No credentials or storage needed."""
import argparse
import base64
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
PILOT_SHA256 = "e0ba8243ca5c344f48be73120033be5d9c7a2f329de1c8e213cc45bcf06dff0a"


def encode(data):
    return base64.b64encode(data).decode("ascii")


def transfer_archive():
    out = BytesIO()
    with ZipFile(out, "w") as archive:
        for name in ("Export-Tuned.cmd", "export_lab.py", "README.txt"):
            data = (ROOT / "transfer" / name).read_bytes()
            archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
    return out.getvalue()


def build(pilot):
    catalog = json.loads((ROOT / "assets.json").read_text(encoding="utf-8"))
    assets = {}
    for route, (mime, name) in catalog.items():
        assets[route] = [mime, encode((ROOT / "web" / name).read_bytes())]
    assets["/SignalLab-Transfer.zip"] = ["application/zip", encode(transfer_archive())]
    if pilot:
        data = pilot.read_bytes()
        if sha256(data).hexdigest() != PILOT_SHA256:
            raise SystemExit("This file does not match the public fictional pilot. Refusing to embed it.")
        assets["/pilot.json"] = ["application/json", encode(data)]
    else:
        print("UI preview only. Local pilot weights were omitted.")
    worker = (ROOT / "server.js").read_text(encoding="utf-8")
    target = ROOT / "dist" / "worker.js"
    target.parent.mkdir(exist_ok=True)
    target.write_text("const assets=" + json.dumps(assets) + ";\n" + worker, encoding="utf-8")
    print("Built dist/worker.js")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--pilot", type=Path, help="Optional copy of the public fictional pilot")
    build(parser.parse_args().pilot)
