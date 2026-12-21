import re
import pandas as pd
from sklearn.model_selection import train_test_split

def clean_text(text):
    if not isinstance(text, str):
        return ""
    text = re.sub(r"http\S+|www\S+", "", text)      # remove URLs
    text = re.sub(r"\s+", " ", text).strip()        # normalize whitespace
    return text

# 1. Load Dreaddit (train + test)
d_train = pd.read_csv("data/dreaddit-train.csv")[["text", "label"]]
d_test = pd.read_csv("data/dreaddit-test.csv")[["text", "label"]]
dreaddit = pd.concat([d_train, d_test], ignore_index=True)
dreaddit["text"] = dreaddit["text"].apply(clean_text)
dreaddit["label"] = dreaddit["label"].map({0: 0, 1: 1})

# 2. Load Depression Reddit Cleaned
dep = pd.read_csv("data/depression_dataset_reddit_cleaned.csv")
dep = dep.rename(columns={"clean_text": "text", "is_depression": "label"})
dep["text"] = dep["text"].apply(clean_text)
dep["label"] = dep["label"].map({0: 0, 1: 2})

# 3. Combine & drop junk/duplicates
df = pd.concat([dreaddit, dep], ignore_index=True)
df = df.dropna(subset=["text", "label"])
df = df[df["text"].str.len() >= 15]
df = df.drop_duplicates(subset=["text"]).reset_index(drop=True)
df["label"] = df["label"].astype(int)

print("Before balancing:")
print(df["label"].value_counts().sort_index())

# 4. Balance classes to match the smallest class (1849 each)
min_count = df["label"].value_counts().min()
df_bal = pd.concat(
    [group.sample(n=min_count, random_state=42) for _, group in df.groupby("label")],
    ignore_index=True
).sample(frac=1, random_state=42).reset_index(drop=True)

print("\nAfter balancing (0=neutral, 1=stress, 2=depression):")
print(df_bal["label"].value_counts().sort_index())

# 5. Stratified 80 / 10 / 10 split (FIXED for all models)
train_df, temp_df = train_test_split(
    df_bal, test_size=0.2, random_state=42, stratify=df_bal["label"]
)
val_df, test_df = train_test_split(
    temp_df, test_size=0.5, random_state=42, stratify=temp_df["label"]
)

# 6. Save splits
train_df.to_csv("data/train.csv", index=False)
val_df.to_csv("data/val.csv", index=False)
test_df.to_csv("data/test.csv", index=False)

print(f"\nSaved! Train: {len(train_df)}, Val: {len(val_df)}, Test: {len(test_df)}")
