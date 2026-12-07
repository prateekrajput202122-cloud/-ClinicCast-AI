"""Non-destructive cleaning, quality flags and a data-quality report."""
from __future__ import annotations

import numpy as np
import pandas as pd
from .diagnosis import classify_diagnoses
from .data_generator import HOSPITALS

ALIASES = {
    "pune central": 0, "pune central community hospital": 0, "pch": 0, "pune central hosp": 0,
    "pune east": 1, "pune east community hospital": 1, "peh": 1, "east pune": 1,
    "pune west": 2, "pune west community hospital": 2, "pwh": 2, "west pune": 2,
    "pune north": 3, "pune north community hospital": 3, "pnh": 3, "north pune": 3,
}
ISSUES = ["missing_diagnosis", "missing_billing", "missing_dob", "missing_age",
          "missing_discharge", "invalid_date", "invalid_age", "negative_billing",
          "inconsistent_hospital", "incomplete_admission", "duplicate", "outlier_billing", "age_derived"]


def canonical_hospital(raw: str) -> str:
    s = " ".join(str(raw).lower().replace("-", " ").split())
    s = "".join(c if c.isalnum() or c.isspace() else " " for c in s)
    s = " ".join(s.split())
    if s in ALIASES:
        return HOSPITALS[ALIASES[s]]
    for k, v in ALIASES.items():
        if len(k) >= 7 and (k in s or s in k):
            return HOSPITALS[v]
    return "Unknown"


def clean_data(raw: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Returns (cleaned copy with flags, quality report). Raw is never mutated."""
    df = raw.copy()
    for c in ["Visit_Date", "Admission_Date", "Discharge_Date", "Date_of_Birth"]:
        df[c] = pd.to_datetime(df[c], errors="coerce")
    df["Age"] = pd.to_numeric(df["Age"], errors="coerce")
    df["Billing_Amount"] = pd.to_numeric(df["Billing_Amount"], errors="coerce")
    n = len(df)
    flags = pd.DataFrame(False, index=df.index, columns=ISSUES)

    raw_hosp = df["Hospital_ID"].fillna("").astype(str)
    df["hospital_canonical"] = raw_hosp.map(canonical_hospital)
    flags["inconsistent_hospital"] = raw_hosp.str.lower().str.replace(r"[^a-z0-9]", "", regex=True) != df["hospital_canonical"].str.lower().str.replace(r"[^a-z0-9]", "", regex=True)

    vd = df["Visit_Date"]
    dob = df["Date_of_Birth"]
    derived = ((df["Age"].isna()) | (df["Age"] < 0) | (df["Age"] > 120)) & vd.notna() & dob.notna() & (dob < vd)
    df.loc[derived, "Age"] = (vd[derived] - dob[derived]).dt.days / 365.25
    flags["age_derived"] = derived
    flags["missing_age"] = df["Age"].isna()
    flags["missing_dob"] = dob.isna()
    flags["invalid_age"] = df["Age"].isna() | (df["Age"] < 0) | (df["Age"] > 120)

    flags["invalid_date"] = (
        vd.isna() | (vd < pd.Timestamp("2000-01-01")) | (vd > pd.Timestamp("2027-12-31")) |
        (df["Admission_Date"].notna() & (df["Admission_Date"] < vd - pd.Timedelta(days=2))) |
        (df["Discharge_Date"].notna() & df["Admission_Date"].notna() & (df["Discharge_Date"] < df["Admission_Date"])) |
        (dob.notna() & vd.notna() & (dob > vd))
    )
    flags["missing_discharge"] = df["Admission_Date"].notna() & df["Discharge_Date"].isna()
    flags["incomplete_admission"] = flags["missing_discharge"]
    flags["negative_billing"] = df["Billing_Amount"] < 0
    df.loc[flags["negative_billing"], "Billing_Amount"] = np.nan
    flags["missing_billing"] = df["Billing_Amount"].isna()
    flags["missing_diagnosis"] = df["Diagnosis"].fillna("").astype(str).str.strip().eq("")

    key = (df["Patient_ID"].astype(str) + "|" + vd.dt.strftime("%Y-%m-%d").fillna("NA") + "|" +
           df["hospital_canonical"] + "|" + df["Service_Type"].astype(str) + "|" +
           df["Billing_Amount"].round(0).fillna(-1).astype(str) + "|" + df["Diagnosis"].astype(str))
    flags["duplicate"] = key.duplicated(keep="first")

    # Robust IQR outliers per service, retained.
    flags["outlier_billing"] = False
    for svc, part in df.groupby("Service_Type"):
        v = part["Billing_Amount"].dropna()
        if len(v) < 10:
            continue
        q1, q3 = v.quantile(0.25), v.quantile(0.75)
        lo, hi = q1 - 1.5 * (q3 - q1), q3 + 1.5 * (q3 - q1)
        flags.loc[part.index, "outlier_billing"] = part["Billing_Amount"].lt(lo) | part["Billing_Amount"].gt(hi)

    for c in ISSUES:
        df[f"flag_{c}"] = flags[c].astype(int)
    df["usable"] = ((~flags["duplicate"]) & vd.notna() & df["hospital_canonical"].ne("Unknown")).astype(int)
    df = classify_diagnoses(df)

    invalid_mask = flags[["invalid_date", "invalid_age", "negative_billing", "incomplete_admission"]].any(axis=1)
    missing_mask = flags[["missing_diagnosis", "missing_billing", "missing_dob", "missing_age", "missing_discharge"]].any(axis=1)
    valid = int((df["usable"].eq(1) & ~invalid_mask).sum())

    # Genuine dengue surges are preserved (robust median + 3 x MAD).
    dengue = df[(df["usable"] == 1) & (df["diagnosis_group"] == "Dengue")]
    weekly = dengue.groupby(dengue["Visit_Date"].dt.to_period("W-MON").dt.start_time).size()
    med = weekly.median() if len(weekly) else 0
    mad = (weekly - med).abs().median() if len(weekly) else 0
    surge_weeks = weekly[weekly > med + 3 * 1.4826 * max(1, mad)].index.strftime("%Y-%m-%d").tolist()

    rows = [
        ("summary", "total_records", n), ("summary", "valid_records", valid),
        ("summary", "records_with_missing_fields", int(missing_mask.sum())),
        ("summary", "duplicate_records", int(flags["duplicate"].sum())),
        ("summary", "invalid_records", int(invalid_mask.sum())),
        ("summary", "outliers_retained", int(flags["outlier_billing"].sum())),
        ("summary", "genuine_dengue_surge_weeks", len(surge_weeks)),
    ]
    rows += [("issue", c, int(flags[c].sum())) for c in ISSUES]
    for col in ["Patient_ID", "Hospital_ID", "Visit_Date", "Admission_Date", "Discharge_Date",
                "Date_of_Birth", "Age", "Gender", "Diagnosis", "Department", "Service_Type",
                "Lab_Test_Type", "Billing_Amount"]:
        rows.append(("column_missingness", col, int(df[col].isna().sum() if col in df else 0)))
    quality = pd.DataFrame(rows, columns=["category", "field", "count"])
    quality["pct_of_total"] = quality["count"] / max(1, n) * 100
    return df, quality
