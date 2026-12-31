Signal Lab | One-time private transfer

This small tool runs on your Surface. It doesn’t contain your models.
It reads the completed run from %LOCALAPPDATA%\SignalLab\tuning and uses
your original trusted Dell encoder files. No CSVs or example feedback are read.

1. Extract the ZIP into a private writable folder, outside GitHub and synced
   folders. Allow at least 600 MB of free space. Run Export-Tuned.cmd.
2. If you ran multiple experiments, select the desired run. If the weights
   folder moved, enter the path to the folder containing bilstm and distilbert.
3. Sign into your owner account on the private site. In Setup select Enable
   owner tools if shown. Choose SignalLab.slpack and select Verify and import.
   Verification compares predictions for one fixed sentence against Python.
   The roughly 280 MB upload may take several minutes. Use Wi-Fi and keep
   the tab open. If it fails, keep the message and retry.
4. Reload the private site on your phone using the same owner account.
   Choose Add to Home screen from the browser menu. The app requires
   internet. Your laptop can be off after import.

The export contains your tuned classification heads, learned vocabulary,
aggregate evaluation matrices, and shared encoder layers. It omits the
old SVM and old neural classification heads. Vocabulary can contain
sensitive text fragments. Keep this file, the private site and the model
assets private. Do not publish them or put them on GitHub.

Use fictional inputs while testing. The browser performs normal inference.
A voluntary contribution requires a reviewed passage, confirmed label and
consent. Automatic masking can miss identifiers. Only approve reviewed
examples fit for the study. Receipt withdrawal removes the active record.
The separate research classifier rebuilds on approved examples. It does
not replace the three tuned models. The private site currently limits
contributions and model access to the owner. Public recruitment would
require separate access, privacy, consent and evaluation arrangements.
