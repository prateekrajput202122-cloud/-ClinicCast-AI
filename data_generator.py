"""Reproducible synthetic generator for four fictional Pune community hospitals."""
from __future__ import annotations

import numpy as np
import pandas as pd

HOSPITALS = ["Pune Central Community Hospital", "Pune East Community Hospital",
             "Pune West Community Hospital", "Pune North Community Hospital"]
HOSPITAL_ALIASES = ["PCH", "PEH", "PWH", "PNH"]
DEPARTMENTS = ["General Medicine", "Pediatrics", "Emergency", "Cardiology", "Orthopedics", "Pathology"]
SERVICES = ["OPD", "Laboratory", "IPD", "Emergency"]
LAB_TESTS = ["CBC", "Dengue NS1", "Malaria Smear", "HbA1c", "Lipid Panel", "LFT", "KFT", "Urine Routine", "Widal", "Blood Culture"]
GENDERS = ["Female", "Male", "Other", "Unknown"]
DIAGNOSIS_VARIANTS = {
    "Dengue": ["Dengue Fever", "dengue  ns1 positive", "? Dengue", "DG fever", "s/o dengue", "dengu fever"],
    "Fever": ["Fever", "viral fever", "FVR since 3 days", "pyrexia", "high grade fever", "PUO"],
    "Respiratory Infections": ["URTI", "upper respiratory tract infection", "cough & cold", "pneumonia", "acute bronchitis", "LRTI"],
    "Gastrointestinal Disorders": ["Acute gastroenteritis", "GE with vomiting", "diarrhoea", "loose motions", "gastritis"],
    "Diabetes": ["Type 2 Diabetes Mellitus", "DM follow up", "High HbA1c", "hyperglycemia"],
    "Hypertension": ["Hypertension", "HTN", "high BP", "essential hypertension"],
    "Other": ["Routine checkup", "Fracture R tibia", "Anemia", "Headache", "UTI", "Cardiac evaluation"],
    "Unknown": ["", "not recorded", "NA", "unspecified"],
}
START = pd.Timestamp("2023-01-02")
END = pd.Timestamp("2026-11-29")


def default_holidays() -> pd.DataFrame:
    rows = [
        ("Republic Day", "2023-01-26"), ("Holi", "2023-03-08"), ("Independence Day", "2023-08-15"),
        ("Ganesh Chaturthi", "2023-09-19"), ("Dussehra", "2023-10-24"), ("Diwali", "2023-11-12"),
        ("Republic Day", "2024-01-26"), ("Holi", "2024-03-25"), ("Independence Day", "2024-08-15"),
        ("Ganesh Chaturthi", "2024-09-07"), ("Dussehra", "2024-10-12"), ("Diwali", "2024-10-31"),
        ("Republic Day", "2025-01-26"), ("Holi", "2025-03-14"), ("Independence Day", "2025-08-15"),
        ("Ganesh Chaturthi", "2025-08-27"), ("Dussehra", "2025-10-02"), ("Diwali", "2025-10-20"),
        ("Republic Day", "2026-01-26"), ("Holi", "2026-03-04"), ("Independence Day", "2026-08-15"),
        ("Ganesh Chaturthi", "2026-09-14"), ("Dussehra", "2026-10-20"), ("Diwali", "2026-11-08"),
    ]
    return pd.DataFrame(rows, columns=["holiday", "ds"]).assign(ds=lambda d: pd.to_datetime(d["ds"]))


def generate_synthetic(seed: int = 20261207, records: int = 500000,
                       holidays: pd.DataFrame | None = None) -> pd.DataFrame:
    """Vectorised, reproducible generator with realistic defects and seasonality."""
    rng = np.random.default_rng(seed)
    records = int(max(1000, min(500000, records)))
    weeks = pd.date_range(START, END, freq="7D")
    W = len(weeks)
    w = np.arange(W)
    trend = 1 + 0.00115 * w
    annual = 1 + 0.105 * np.sin(2 * np.pi * w / 52 - 0.7) + 0.042 * np.cos(4 * np.pi * w / 52)
    months = weeks.month
    monsoon = np.where((months >= 7) & (months <= 10), 1 + 0.20 * (0.65 + 0.35 * np.sin(w / 2.7)), 1.0)
    surge = np.where(((months == 8) | (months == 9)) & ((w % 52 >= 30) & (w % 52 <= 40)),
                     1 + 0.45 * (0.55 + 0.45 * np.sin((w % 52) / 2.1)), 1.0)
    festival = np.ones(W)
    if holidays is not None and len(holidays):
        hw = (holidays["ds"] - pd.Timedelta(days=holidays["ds"].dt.weekday)).dt.normalize()
        for x in hw:
            idx = np.where(weeks == x)[0]
            if len(idx):
                festival[idx[0]] *= 0.82
    weights = np.maximum(0.15, trend * annual * monsoon * surge * festival * (0.975 + 0.05 * rng.random(W)))
    base_n = int(records / 1.012)
    counts = np.maximum(1, np.round(weights / weights.sum() * base_n)).astype(int)
    counts[-1] += base_n - counts.sum()
    if counts[-1] < 1:
        counts[-1] = 1
    week_idx = np.repeat(np.arange(W), counts)
    n = len(week_idx)

    hosp = rng.choice(4, n, p=[0.32, 0.24, 0.25, 0.19])
    svc = rng.choice(4, n, p=[0.52, 0.26, 0.14, 0.08])
    dept = np.where(svc == 1, 5, np.where(svc == 3, 2, rng.choice(6, n, p=[0.30, 0.17, 0.16, 0.13, 0.12, 0.12])))
    gender = rng.choice(4, n, p=[0.47, 0.50, 0.012, 0.018])
    weekday = rng.choice(7, n, p=[0.18, 0.17, 0.16, 0.15, 0.14, 0.12, 0.08])
    visit = (weeks.to_numpy()[week_idx] + weekday.astype("timedelta64[D]")).astype("datetime64[D]")

    # Diagnosis group probabilities respond to monsoon dengue pressure.
    dg_names = list(DIAGNOSIS_VARIANTS)
    dg = np.empty(n, dtype=object)
    for k in range(W):
        mask = week_idx == k
        m = int(mask.sum())
        if not m:
            continue
        intensity = 0.24 if ((months[k] == 8 or months[k] == 9) and 30 <= k % 52 <= 40) else (0.10 if 7 <= months[k] <= 10 else 0.025)
        p = np.array([0.035 + intensity, 0.16 + intensity * 0.35, 0.15, 0.115, 0.105, 0.095, 0.29, 0.05], dtype=float)
        p /= p.sum()
        g = rng.choice(8, m, p=p)
        texts = np.array([rng.choice(DIAGNOSIS_VARIANTS[dg_names[j]]) for j in g], dtype=object)
        dg[mask] = texts
    dg = pd.Series(dg).mask(rng.random(n) < 0.025, "").astype(str)

    age = np.minimum(96, rng.exponential(34, n)).astype(int)
    age = np.where(rng.random(n) < 0.18, rng.integers(0, 15, n), age)
    age = np.where(rng.random(n) < 0.007, np.where(rng.random(n) < 0.5, -4, 148), age)
    dob = pd.to_datetime(visit) - pd.to_timedelta((age * 365.25 + rng.random(n) * 364).astype(int), unit="D")
    billing_base = np.array([780, 1250, 18500, 3900])[svc]
    hosp_factor = np.array([1.12, 0.94, 1.03, 0.88])[hosp]
    billing = billing_base * hosp_factor * (1 + 0.00072 * week_idx) * np.exp(0.22 * rng.normal(size=n)) * (0.82 + 0.36 * rng.random(n))
    billing = np.where(rng.random(n) < 0.004, -np.abs(billing) * 0.35, billing)
    billing = np.where(rng.random(n) < 0.015, np.nan, np.round(billing, 2))

    lab = np.where((svc == 1) | (rng.random(n) < 0.34), rng.choice(LAB_TESTS, n), "")
    adm = np.where((svc == 2) | ((svc == 3) & (rng.random(n) < 0.22)), visit + rng.integers(0, 2, n).astype("timedelta64[D]"), np.datetime64("NaT"))
    dis = pd.to_datetime(adm) + pd.to_timedelta(2 + rng.integers(0, 8, n), unit="D")
    dis = dis.where(pd.to_datetime(adm).notna() & (rng.random(n) >= 0.082))

    df = pd.DataFrame({
        "Patient_ID": [f"PT-{i:07d}" for i in range(n)],
        "Hospital_ID": np.where(rng.random(n) < 0.032, np.array(HOSPITAL_ALIASES)[hosp], np.array(HOSPITALS)[hosp]),
        "Visit_Date": pd.to_datetime(visit),
        "Admission_Date": pd.to_datetime(adm),
        "Discharge_Date": dis,
        "Date_of_Birth": dob,
        "Age": np.where(rng.random(n) < 0.012, np.nan, age),
        "Gender": np.array(GENDERS)[gender],
        "Diagnosis": dg,
        "Department": np.array(DEPARTMENTS)[dept],
        "Service_Type": np.array(SERVICES)[svc],
        "Lab_Test_Type": lab,
        "Billing_Amount": billing,
    })
    df.loc[rng.random(n) < 0.005, "Visit_Date"] = pd.NaT
    df.loc[rng.random(n) < 0.012, "Date_of_Birth"] = pd.NaT

    # Exact duplicates are injected (cleaning flags, never deletes).
    extra = records - len(df)
    if extra > 0:
        df = pd.concat([df, df.iloc[rng.integers(0, len(df), extra)]], ignore_index=True)
    return df.iloc[:records].reset_index(drop=True)
