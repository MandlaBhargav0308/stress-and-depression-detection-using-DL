# Signal Lab hosted app

[Open Signal Lab](https://signal-lab-neurons.hillybeach512.chatgpt.site/) · [Try the Guide](https://signal-lab-neurons.hillybeach512.chatgpt.site/#methods)

This directory contains the hosted version of Signal Lab. The Windows launchers in the parent directory still run the original local app.

Screener, Research, Setup and Guide use square cards. Tap a title to turn the card and expand its contents. Use the back arrow to collapse it. Controls and typed passages keep their state. The grid adapts to phone screens and the motion toggle pauses the tilt and rotation.

## Local preview

From the repository root, use Python 3.10 or newer and Node.js 24 or newer. No package installation is needed.

```sh
cd SignalLab/site
python build.py
node scripts/privacy-test.mjs
node scripts/dev.mjs
```

Open [the local preview](http://127.0.0.1:5173/). Rebuild and restart after editing. The preview uses temporary in-memory storage. It has no connection to the live research database. Keep it on localhost.

The default build lets you preview the UI. Predictions need model files. The deployed service has the private tuned models. This repository contains no trained weights. To try local inference, you can save the [public fictional pilot file](https://signal-lab-neurons.hillybeach512.chatgpt.site/pilot.json) outside the repository and build with `python build.py --pilot PATH_TO_FILE`. The build checks that the file matches this version of the public pilot. Restart the preview and select Pilot SVM or Pilot Logistic. Never embed a private model as a browser asset.

## Source map

| Path | Purpose |
| --- | --- |
| `web/index.html`, `web/lab.js`, `web/style.css` | Public interface, neurons, tilt, card flip and responsive layout |
| `web/owner.html`, `web/owner.js`, `web/report.*` | Owner interface and research report |
| `web/engine.js`, `web/owner-engine.js` | Browser inference workers |
| `server.js` | Request handling, inference, consent, withdrawal, review and calibration |
| `drizzle/0000_lab.sql` | Empty database schema |
| `transfer/` | Scripts for preparing an owner-only transfer locally |
| `assets.json`, `build.py` | Explicit asset list and Worker packaging |
| `scripts/privacy-test.mjs` | Access, consent, review, retraining and report checks with synthetic fixtures |

## Hosting and privacy

Use the Worker entry point generated in `dist/worker.js`. The production app relies on a trusted hosting layer for identity, a database binding named `DB`, private object storage named `BUCKET` and an existing owner record. The server denies owner access when that record is absent. The local preview simulates identity for development. Do not expose that server publicly or trust identity headers supplied by visitors.

Keep private model packs, credentials, submissions, exports and generated bundles out of Git. The public and owner views share source code here. Access to records is enforced on the server.

The model scores are for text classification research. They cannot diagnose a person.
