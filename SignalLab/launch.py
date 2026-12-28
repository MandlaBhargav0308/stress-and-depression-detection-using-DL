"""Run in the environment that created your trusted baseline model."""
import argparse
from importlib.metadata import version
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("--open", action="store_true", help="Open the local site in your browser")
parser.add_argument("--model", type=Path, default=ROOT.parent/"models/tfidf_svm_baseline.joblib")
parser.add_argument("--deploy", metavar="GOOGLE_CLOUD_PROJECT")
parser.add_argument("--public", action="store_true", help="Permit anonymous internet access")
args = parser.parse_args()
if args.public and not args.deploy:
    parser.error("--public requires --deploy")
if not args.model.is_file():
    parser.error(f"Missing {args.model}. Supply --model PATH to your own trusted joblib.")
import api
api.MODEL = args.model.resolve()
api.load(api.MODEL)
if not args.deploy:
    import uvicorn
    if args.open:
        import threading
        import webbrowser
        threading.Timer(2, webbrowser.open, args=["http://127.0.0.1:8000/"]).start()
    print("Open http://127.0.0.1:8000")
    uvicorn.run(api.app, host="127.0.0.1", port=8000, access_log=False)
    sys.exit()
gcloud = shutil.which("gcloud")
if not gcloud:
    parser.error("Install Google Cloud CLI and run gcloud init first.")
if not args.deploy.replace("-", "").isalnum() or args.deploy.startswith("-"):
    parser.error("Use your Google Cloud project ID.")
with TemporaryDirectory() as folder:
    staging = Path(folder)
    for name in ["api.py", "study.py", "web/index.html", "web/style.css", "web/lab.js"]:
        dest = staging/name
        dest.parent.mkdir(exist_ok=True)
        shutil.copyfile(ROOT/name, dest)
    # Only regenerate aggregate metrics from verified numeric counts for deployment.
    from study import surface
    surface(model_path=api.MODEL, out=staging/"web/study.json")
    (staging/"models").mkdir()
    shutil.copyfile(api.MODEL, staging/"models/tfidf_svm_baseline.joblib")
    py = f"{sys.version_info.major}.{sys.version_info.minor}"
    (staging/"Dockerfile").write_text((ROOT/"Dockerfile").read_text().replace(
        "PYTHON_VERSION=3.12", "PYTHON_VERSION="+py))
    deps = ["fastapi", "uvicorn", "scikit-learn", "numpy", "joblib", "scipy", "threadpoolctl"]
    (staging/"requirements.txt").write_text("".join(f"{name}=={version(name)}\n" for name in deps))
    print("Uploading the web app and trained model to project", args.deploy)
    subprocess.run([gcloud, "run", "deploy", "signal-lab", "--source", ".",
                    "--project", args.deploy, "--region", "asia-south1", "--cpu", "1",
                    "--memory", "1Gi", "--concurrency", "4", "--max-instances", "3",
                    "--min-instances", "0", "--timeout", "30s",
                    "--allow-unauthenticated" if args.public else "--no-allow-unauthenticated"],
                   cwd=folder, check=True)
