import joblib
import pandas as pd

label_map = {0: "Neutral", 1: "Stress", 2: "Depression"}

test_df = pd.read_csv("data/test.csv")
model = joblib.load("models/tfidf_svm_baseline.joblib")

test_df["pred"] = model.predict(test_df["text"])
test_df["true_label"] = test_df["label"].map(label_map)
test_df["pred_label"] = test_df["pred"].map(label_map)

errors = test_df[test_df["label"] != test_df["pred"]].copy()
errors["char_len"] = errors["text"].str.len()
errors.to_csv("models/svm_errors.csv", index=False)

print(f"Total test samples: {len(test_df)}")
print(f"Total misclassified: {len(errors)} ({len(errors)/len(test_df)*100:.2f}%)\n")
print("Confusion pairs (Actual -> Predicted):")
print(errors.groupby(["true_label", "pred_label"]).size())

print("\nSample 5 errors:")
for _, row in errors.head(5).iterrows():
    print(f"\n[Actual: {row['true_label']} | Pred: {row['pred_label']}]")
    print(row["text"][:220] + ("..." if len(row["text"]) > 220 else ""))
