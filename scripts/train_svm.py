import os
import joblib
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.svm import LinearSVC
from sklearn.pipeline import Pipeline
from sklearn.metrics import classification_report, confusion_matrix, f1_score, recall_score

# 1. Load fixed splits
train_df = pd.read_csv("data/train.csv")
val_df = pd.read_csv("data/val.csv")
test_df = pd.read_csv("data/test.csv")

label_names = ["Neutral", "Stress", "Depression"]

# 2. Build TF-IDF + Linear SVM pipeline
model = Pipeline([
    ("tfidf", TfidfVectorizer(max_features=10000, ngram_range=(1, 2), sublinear_tf=True)),
    ("svm", LinearSVC(class_weight="balanced", random_state=42))
])

# 3. Train
print("Training TF-IDF + LinearSVC baseline...")
model.fit(train_df["text"], train_df["label"])

# 4. Evaluate on Test Set
y_true = test_df["label"]
y_pred = model.predict(test_df["text"])

print("\n=== TF-IDF + SVM Test Results ===")
print(classification_report(y_true, y_pred, target_names=label_names, digits=4))

macro_f1 = f1_score(y_true, y_pred, average="macro")
macro_recall = recall_score(y_true, y_pred, average="macro")
print(f"Macro F1:     {macro_f1:.4f}")
print(f"Macro Recall: {macro_recall:.4f}")

# 5. Save model
os.makedirs("models", exist_ok=True)
joblib.dump(model, "models/tfidf_svm_baseline.joblib")
print("\nSaved model to models/tfidf_svm_baseline.joblib")

# 6. Save Confusion Matrix plot
cm = confusion_matrix(y_true, y_pred)
plt.figure(figsize=(6, 5))
sns.heatmap(cm, annot=True, fmt="d", cmap="Blues", xticklabels=label_names, yticklabels=label_names)
plt.xlabel("Predicted")
plt.ylabel("Actual")
plt.title("TF-IDF + SVM Confusion Matrix")
plt.tight_layout()
plt.savefig("models/cm_tfidf_svm.png", dpi=150)
print("Saved confusion matrix to models/cm_tfidf_svm.png")
