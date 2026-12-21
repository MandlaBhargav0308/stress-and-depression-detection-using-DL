import joblib
import numpy as np
import streamlit as st

st.set_page_config(
    page_title="Early Distress Signal Screener",
    page_icon="🧠",
    layout="centered",
)

# Dark-mode glassmorphic styling
st.markdown("""
<style>
.stApp {
    background: radial-gradient(circle at top right, #1a1f2e, #000000 60%);
    color: #f1f5f9;
}
.glass-card {
    background: rgba(255, 255, 255, 0.05);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 16px;
    padding: 1.25rem 1.5rem;
    margin: 1rem 0;
}
.stTextArea textarea {
    background: rgba(255, 255, 255, 0.04) !important;
    border: 1px solid rgba(255, 255, 255, 0.15) !important;
    border-radius: 12px !important;
    color: #f8fafc !important;
}
</style>
""", unsafe_allow_html=True)

@st.cache_resource
def load_model():
    return joblib.load("models/tfidf_svm_baseline.joblib")

def softmax(x):
    e_x = np.exp(x - np.max(x))
    return e_x / e_x.sum()

model = load_model()
label_map = {0: "Neutral", 1: "Stress", 2: "Depression"}

st.title("Early Distress Signal Screener")
st.caption("Privacy-safe local text analysis | TF-IDF + LinearSVC Baseline | Screening support, not a medical diagnosis.")

user_text = st.text_area(
    "Enter text (journal entry, post, or note):",
    height=150,
    placeholder="Type or paste text here..."
)

if st.button("Analyze Locally", type="primary", use_container_width=True):
    if not user_text.strip():
        st.warning("Please enter some text first.")
    else:
        scores = model.decision_function([user_text])[0]
        probs = softmax(scores)
        pred = int(np.argmax(probs))
        label = label_map[pred]

        st.markdown(f"""
        <div class="glass-card">
            <h3 style="margin:0 0 0.25rem 0;">Detected Signal: {label}</h3>
            <p style="margin:0; opacity:0.8;">Estimated relative confidence: <strong>{probs[pred]*100:.1f}%</strong></p>
        </div>
        """, unsafe_allow_html=True)

        st.subheader("Signal Breakdown")
        for idx, name in label_map.items():
            st.write(f"**{name}** — {probs[idx]*100:.1f}%")
            st.progress(float(probs[idx]))

        st.divider()
        if pred == 0:
            st.success("Risk Level: **Low (Neutral)** — No strong distress signals detected.")
        elif pred == 1:
            st.warning("Risk Level: **Moderate (Stress)** — Signs of pressure or overwhelm detected.")
            st.info(
                "**Need someone to talk to?** Consider reaching out to your campus counselling center "
                "or **Tele-MANAS (India): 14416** (24/7, free, confidential)."
            )
        else:
            st.error("Risk Level: **High (Depression)** — Stronger distress signals detected.")
            st.info(
                "**Support is available.** Please consider talking to a trusted person, campus counsellor, "
                "or **Tele-MANAS (India): 14416** / **KIRAN: 1800-599-0019** (24/7, free, confidential)."
            )

        st.caption(
            "Disclaimer: This tool runs locally on your device (no text leaves your laptop). "
            "It is an AI-assisted screening prototype for academic research, **not** a clinical diagnosis. "
            "LinearSVC scores are converted via softmax as relative indicators, not calibrated clinical probabilities."
        )
