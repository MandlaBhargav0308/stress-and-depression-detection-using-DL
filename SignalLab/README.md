# Signal Lab | Early Distress Signal Screener

**[Hosted Signal Lab source and local preview](site/README.md)** · [Open the live site](https://signal-lab-neurons.hillybeach512.chatgpt.site/)

The `site` directory contains the responsive hosted app. The instructions below cover the Windows training and evaluation workflow.

This folder adds a Windows workflow for training on a Dell G15 and evaluating and presenting results on a Surface. The original scripts and app at the repository root are unchanged. Use this folder’s launchers for new runs.

This is a research prototype for classifying English passages. It cannot diagnose people or assess whether they are safe. Use invented examples in demonstrations.

## First run

Download the [signal-lab-dell ZIP](https://github.com/MandlaBhargav0308/stress-and-depression-detection-using-DL/archive/refs/heads/signal-lab-dell.zip). Extract it. On each computer copy just the new **SignalLab** folder next to the existing **data** folder. If an earlier SignalLab version exists, rename it as a backup first. Leave the existing project root files alone.

| Computer | Where the inputs go | What to run inside SignalLab |
| --- | --- | --- |
| Surface | Existing data folder with train.csv, val.csv and test.csv and existing models folder with tfidf_svm_baseline.joblib | Surface-Start.cmd |
| Dell G15 | Same three CSVs inside data, one level above SignalLab | Dell-Train.cmd, then optionally Dell-Preview.cmd |
| Surface after training | Copy the small dell-results.json into SignalLab alongside study.py | Stop the previous server with Ctrl+C and rerun Surface-Start.cmd |

Example layout on either drive in PowerShell, from your project root:

    .\SignalLab\Dell-Train.cmd

On the Surface:

    cd D:\Capstone
    .\SignalLab\Surface-Start.cmd

1. **Surface.** Run with the Python environment that originally trained the SVM. The launcher installs the web dependencies, evaluates your own saved baseline on your local CSV, then starts http://127.0.0.1:8000. It never retrains or replaces the SVM. Only load your own trusted joblib file. If scikit-learn versions differ, restore the original environment. An incompatible model fails the loading check.
2. **Dell.** Keep the computer plugged in and awake. Finish the PyTorch install before starting the launcher. It selects Python 3.12 on Windows, or uses python from an activated virtual environment when run inside that terminal. Use the same environment as the CUDA install. The training package list excludes torch. A new installation needs an appropriate NVIDIA driver and the following PyTorch command just once.

       py -3.12 -m pip install torch==2.6.0 --index-url https://download.pytorch.org/whl/cu124

3. **Data.** Privately transfer the exact three split files if authorized. Do not rerun prepare_data.py on the Dell. The data checker needs UTF-8 CSVs with text and label columns, all three class IDs in each split and no repeated passages. It works without torch. From this directory you can run it separately.

       py -3.12 train_dell.py check

4. **Training.** CUDA must pass a matrix calculation. The launcher installs the extra packages, runs a tiny synthetic CUDA and reload test for both network types, then trains BiLSTM and DistilBERT sequentially. DistilBERT downloads public base weights and the tokenizer from Hugging Face, so keep internet access available. No Google account is required. Allow several GiB of disk space. If the GPU check fails, run nvidia-smi and verify the Python interpreter and NVIDIA driver. There is no silent CPU training fallback.
5. **Resume.** Rerun the launcher after a failure. One local checkpoint per model under runs holds the last completed epoch, optimizer state, mixed precision state and best validation weights. A partially completed epoch repeats. A DistilBERT CUDA out-of-memory error retries once with microbatch 1. Use only trusted local checkpoints. Back up runs and dell-results.json together before starting a fresh experiment. Run one training process at a time.
6. **View results.** The Dell saves trained weights and vocabulary or tokenizer under runs. Dell-Preview.cmd loads the available deep models locally on CPU with a model picker. This preview does not need the SVM. The Surface and cloud use SVM inference and can display both deep model reports without hosting their weights. The deployment does not run GPU training. A deep model is selectable only where its weights are loaded.
7. **Transfer.** Copy just dell-results.json back to the Surface. A partial report after BiLSTM is valid. The Surface compares fingerprints of the ordered text and label pairs in all three CSVs. It recalculates scores from confusion counts and exports only recognized fields. A matching fingerprint checks split consistency, not authorship or independent validity. The original report remains separate. No CSVs, model weights, individual errors, teaching examples or generated reports belong in the public repository.

## Research protocol

The original [preparation script](../scripts/prepare_data.py) merges Dreaddit train and test partitions with the cleaned depression CSV, strips URLs, normalizes whitespace, removes short texts and exact duplicates, downsamples to the smallest class, then uses a stratified 80/10/10 split with seed 42. This is a new benchmark. Both negative labels map to Neutral (0), Dreaddit positives to Stress (1), and depression positives to Depression (2). Class and source are confounded. Check author overlap, near duplicates, the depression dataset citation and licensing before publication. The [original SVM training script](../scripts/train_svm.py) uses TF-IDF unigrams and bigrams with up to 10,000 features and balanced LinearSVC.

| Training setting | BiLSTM | DistilBERT |
| --- | --- | --- |
| Input | 128 whitespace tokens, training-only vocabulary up to 15,000 | distilbert/distilbert-base-uncased, 256 tokens, dynamic padding |
| Architecture | 128-d embeddings, 128 hidden units per direction, packed sequences and mean pooling, dropout 0.4 | Three-label classification head and fine-tuned encoder |
| Batch | 32 | 4 or 1 per forward pass, accumulated to 16 except the last group |
| AdamW learning rate | 0.001 | 0.00002 |
| Precision | FP32 | CUDA mixed precision with scaling |
| Epochs | 8 | 4 |

Both use weight decay 0.01, gradient clipping at norm 1, constant learning rates and epoch seeds 42 + epoch. These are revised training methods. They do not reproduce the old scripts exactly. Select the earliest maximum validation macro F1, then evaluate that checkpoint on the test split. Record environment versions and the downloaded model revision for replication. GPU runs can vary. The historical baseline comes from the original [project page](../web/index.html). It is not a new measurement. Keep test results out of tuning decisions.

## Live learning demonstration

Analyze the library example, expand Try live learning and teach Neutral. Analyze the deadline example and teach Stress. Analyze a new sentence such as “The library has two books.” Compare the server label with the tab prediction. Teach all three labels for a three-way comparison. Click Forget examples or refresh to erase the adaptive model. The browser holds word vectors, which can contain sensitive words, in memory. It does not persist them or send the teaching clicks to the server. Each Analyze action still sends the text to the server. This is an experimental nearest-centroid classifier with a similarity cutoff, not a calibrated probability or a shared retraining service.

For future shared learning, agree on a protocol with your supervisor before collecting data. Require separate informed opt-in, removal of identifying details, secure private storage, deletion and withdrawal procedures, and human review of labels. Split by author where feasible, reject duplicates and abusive feedback, and train a candidate offline. Compare macro F1, per-class recall, subgroup errors and severe misses on a locked evaluation set. Keep the current release unless a reviewer approves the candidate. Track versions and retain rollback capability. Never treat predictions as ground truth.

## Host on Google Cloud Run

1. Use an authorized Google Cloud project with billing, the Google Cloud CLI and permission to deploy from source. Follow https://cloud.google.com/run/docs/deploying-source-code for prerequisites, APIs and roles. Run gcloud init to sign in and select that project. Set billing alerts before deploying. Building and storage can cost money even when traffic is low.
2. Inspect the model and web/study.json before upload. Confirm permission to host the trained model. Its vocabulary can contain fragments of training data. The launcher regenerates the study report and stages the app, pinned runtime versions, the trained artifact and optional metrics in a temporary folder. It does not stage CSVs, other checkpoints, Git history or local credentials. Google Cloud receives the staged files and retains build artifacts. Restrict access to the project and image registry.
3. Deploy privately first. Replace YOUR_PROJECT_ID with the real ID.

       py launch.py --deploy YOUR_PROJECT_ID

4. For a private service use an authorized account and the Cloud Run proxy. Open http://localhost:8080 in a separate window.

       gcloud run services proxy signal-lab --region asia-south1 --project YOUR_PROJECT_ID --port 8080

5. Check /health for ready=true and a version. Test three samples, feedback, reset, CSV download, mobile layout and reduced motion. Run representative concurrent requests on staging and monitor response times, 429s, 5xx, CPU and memory. Check the build log for missing wheels if using an unusual Python version. A custom preprocessing module outside the serialized pipeline would need to be added to the deployment.
6. Before public use review the privacy notice and hosting logs, arrange abuse controls and rate limiting, and obtain your institution's approval where applicable. The public option makes the UI, aggregate metrics, docs and prediction API available to anyone with the URL. It can generate costs. Only run this if intended.

       py launch.py --deploy YOUR_PROJECT_ID --public

7. Open the HTTPS URL printed by Cloud Run. Keep the previous healthy revision available. In Cloud Run, use Manage traffic to restore that revision if latency or errors spike. For a demo that has ended, revoke public access, remove unused services and check stored images and build sources for ongoing charges.

Starting settings are Mumbai region, one CPU, 1 GiB per instance, four concurrent requests per instance, minimum zero and maximum three instances per revision. The service may cold-start. The maximum is not a spending cap. Adjust based on real tests. For a scheduled presentation, warm up the service beforehand. The container validates the model during build and startup. The /health route supports monitoring. The launcher does not provision alerts, a custom domain, a firewall or continuous training. No system guarantees zero downtime.

## Developer checks

    py -m pip install httpx
    py -m unittest discover -s tests
    node tests/ui.cjs

Tests use synthetic examples. The Node checks use a simulated DOM. CUDA training, Docker builds, real-model throughput and Cloud Run deployment need independent verification.
