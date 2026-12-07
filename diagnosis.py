"""Free-text diagnosis normalisation and TF-IDF / keyword classification.

Computational grouping only - NOT clinically validated.
"""
from __future__ import annotations

import re
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

CATEGORIES = ["Dengue", "Fever", "Respiratory Infections", "Gastrointestinal Disorders",
              "Diabetes", "Hypertension", "Other", "Unknown"]
KEYWORDS = {
    "Dengue": "dengue ns1 dengue fever dengue hemorrhagic dhf platelet thrombocytopenia",
    "Fever": "fever pyrexia febrile viral fever typhoid malaria puo high grade fever",
    "Respiratory Infections": "respiratory cough cold urti lrti pneumonia bronchitis asthma copd sore throat influenza breathlessness",
    "Gastrointestinal Disorders": "gastro gastroenteritis diarrhoea diarrhea vomiting abdominal pain gastritis dysentery loose motions nausea",
    "Diabetes": "diabetes diabetic dm hba1c hyperglycemia blood sugar insulin type 2 diabetes",
    "Hypertension": "hypertension htn high blood pressure hypertensive blood pressure",
    "Other": "injury fracture routine checkup follow up anemia headache back pain dermatitis urinary tract infection cardiac orthopedic observation",
    "Unknown": "",
}
ABBREVIATIONS = {
    "dg": "dengue", "dng": "dengue", "fvr": "fever", "pyrex": "pyrexia",
    "urti": "upper respiratory tract infection", "lrti": "lower respiratory tract infection",
    "ge": "gastroenteritis", "dm": "diabetes mellitus", "t2dm": "type 2 diabetes mellitus",
    "htn": "hypertension", "puo": "fever of unknown origin", "uti": "urinary tract infection",
    "s/o": "suspected", "h/o": "history of", "c/o": "complaints of",
}
_VOCAB = set()
for _v in KEYWORDS.values():
    _VOCAB.update(_v.split())
_VOCAB.update(["fever", "patient", "suspected", "acute", "chronic", "mild", "severe", "positive", "negative", "follow", "up", "pain", "infection", "checkup", "routine", "evaluation"])


def _levenshtein(a: str, b: str, max_d: int = 1) -> int:
    if abs(len(a) - len(b)) > max_d:
        return max_d + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def normalize_diagnosis(raw: str) -> str:
    s = re.sub(r"[^a-z0-9/+?&().\-\s]", " ", str(raw).lower().replace("_", " "))
    s = re.sub(r"\s+", " ", s).strip()
    for ab, full in ABBREVIATIONS.items():
        s = re.sub(rf"\b{re.escape(ab)}\b", full, s)
    out = []
    for token in s.split():
        if len(token) < 5 or token in _VOCAB:
            out.append(token); continue
        cand = [v for v in _VOCAB if v[0] == token[0] and _levenshtein(token, v, 1) <= 1]
        out.append(cand[0] if len(cand) == 1 else token)
    return " ".join(out)


def classify_diagnoses(df: pd.DataFrame) -> pd.DataFrame:
    """Adds diagnosis_normalized, diagnosis_group and diagnosis_confidence."""
    out = df.copy()
    corpus = [KEYWORDS[c] for c in CATEGORIES]
    vectorizer = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)
    X = vectorizer.fit_transform(corpus)
    uniques = out["Diagnosis"].fillna("").astype(str).unique()
    norm = {u: normalize_diagnosis(u) for u in uniques}
    scores: dict[str, np.ndarray] = {}
    for u in uniques:
        n = norm[u]
        if not n or n in ("na", "not recorded", "unspecified", "unknown", "--", "nil"):
            scores[u] = np.array([0, 0, 0, 0, 0, 0, 0, 1.0]); continue
        sim = cosine_similarity(vectorizer.transform([n]), X).ravel()
        boost = np.array([sum(0.10 + 0.02 * len(k.split()) for k in KEYWORDS[c].split("  ") if k and k in n) for c in CATEGORIES])
        boost = np.array([0.12 * sum(1 for kw in KEYWORDS[c].split() if len(kw) > 3 and kw in n) for c in CATEGORIES])
        s = sim + boost
        s[7] = 0
        scores[u] = s
    groups, confs = [], []
    for u in out["Diagnosis"].fillna("").astype(str):
        s = scores[u]
        top = float(s.max())
        if top < 0.075:
            groups.append("Unknown"); confs.append(0.12); continue
        order = np.argsort(-s)
        best = int(order[0])
        if best == 6 and top < 0.16:
            best = 7
        margin = (s[order[0]] - s[order[1]]) / max(top, 1e-9)
        groups.append(CATEGORIES[best])
        confs.append(float(min(0.99, max(0.15, 0.45 + 0.5 * margin + 0.2 * min(1, top)))))
    out["diagnosis_normalized"] = out["Diagnosis"].fillna("").astype(str).map(norm)
    out["diagnosis_group"] = groups
    out["diagnosis_confidence"] = confs
    return out
