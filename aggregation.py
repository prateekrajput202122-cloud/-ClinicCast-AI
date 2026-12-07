"""Continuous Monday-Sunday weekly aggregation with explicit observation flags."""
from __future__ import annotations

import numpy as np
import pandas as pd
from .data_generator import default_holidays

METRICS = ["opd", "admissions", "lab", "billing"]


def _holiday_map(holidays: pd.DataFrame | None) -> dict:
    h = default_holidays() if holidays is None else holidays
    out: dict = {}
    for _, r in h.iterrows():
        d = pd.Timestamp(r["ds"])
        w = (d - pd.Timedelta(days=d.weekday())).normalize()
        out.setdefault(w, []).append(str(r["holiday"]))
    return out


def weekly_aggregate(clean: pd.DataFrame, holidays: pd.DataFrame | None = None) -> pd.DataFrame:
    """Long-format weekly table for network, hospital, department, service and diagnosis levels."""
    d = clean[clean["usable"] == 1].copy()
    d["week_start"] = (d["Visit_Date"] - pd.to_timedelta(d["Visit_Date"].dt.weekday, unit="D")).dt.normalize()
    all_weeks = pd.date_range(d["week_start"].min(), d["week_start"].max(), freq="7D")
    hm = _holiday_map(holidays)
    specs = [
        ("network", {"hospital_id": "ALL", "department": "All Departments", "service_type": "All Services", "diagnosis_group": "All Diagnoses"}, d),
    ]
    for h, g in d.groupby("hospital_canonical"):
        specs.append(("hospital", {"hospital_id": h, "department": "All Departments", "service_type": "All Services", "diagnosis_group": "All Diagnoses"}, g))
    for dep, g in d.groupby("Department"):
        specs.append(("department", {"hospital_id": "ALL", "department": dep, "service_type": "All Services", "diagnosis_group": "All Diagnoses"}, g))
    for svc, g in d.groupby("Service_Type"):
        specs.append(("service", {"hospital_id": "ALL", "department": "All Departments", "service_type": svc, "diagnosis_group": "All Diagnoses"}, g))
    for dx, g in d.groupby("diagnosis_group"):
        specs.append(("diagnosis", {"hospital_id": "ALL", "department": "All Departments", "service_type": "All Services", "diagnosis_group": dx}, g))
    for (h, dep, svc), g in d.groupby(["hospital_canonical", "Department", "Service_Type"]):
        specs.append(("leaf", {"hospital_id": h, "department": dep, "service_type": svc, "diagnosis_group": "All Diagnoses"}, g))

    rows = []
    for level, dims, g in specs:
        pres = g.groupby("week_start").size()
        opd = g[g["Service_Type"] == "OPD"].groupby("week_start").size()
        adm = g[(g["Service_Type"] == "IPD") | g["Admission_Date"].notna()].groupby("week_start").size()
        lab = g[g["Lab_Test_Type"].fillna("").ne("")].groupby("week_start").size()
        bill = g.groupby("week_start")["Billing_Amount"].sum(min_count=1)
        for metric, s in zip(METRICS, [opd, adm, lab, bill]):
            for w in all_weeks:
                observed = w in pres.index
                rows.append({**dims, "level": level, "week_start": w, "metric": metric,
                             "value": float(s.get(w, 0.0)) if observed else 0.0,
                             "observed": bool(observed),
                             "holidays": ", ".join(hm.get(w, []))})
    out = pd.DataFrame(rows)
    # IQR outlier flags on observed weekly values, retained.
    out["outlier"] = False
    for (_, _, metric), g in out.groupby(["hospital_id", "service_type", "metric"]):
        v = g.loc[g["observed"], "value"]
        if len(v) < 10:
            continue
        q1, q3 = v.quantile(0.25), v.quantile(0.75)
        lo, hi = q1 - 2.5 * (q3 - q1), q3 + 2.5 * (q3 - q1)
        out.loc[g.index, "outlier"] = g["value"].lt(lo) | g["value"].gt(hi)
    return out


def weekly_series(weekly: pd.DataFrame, metric: str = "opd", level: str = "network",
                  hospital_id: str = "ALL", department: str = "All Departments",
                  service_type: str = "All Services", diagnosis_group: str = "All Diagnoses") -> pd.DataFrame:
    q = (weekly["metric"].eq(metric) & weekly["level"].eq(level) &
         weekly["hospital_id"].eq(hospital_id) & weekly["department"].eq(department) &
         weekly["service_type"].eq(service_type) & weekly["diagnosis_group"].eq(diagnosis_group))
    return weekly[q].sort_values("week_start").reset_index(drop=True)


def fill_missing(series: pd.DataFrame) -> np.ndarray:
    """Linear interpolation only for missing weeks; genuine zeros are preserved."""
    v = series["value"].astype(float).to_numpy().copy()
    obs = series["observed"].to_numpy()
    idx = np.arange(len(v))
    if obs.sum() < 2:
        return np.where(obs, v, 0.0)
    v[~obs] = np.interp(idx[~obs], idx[obs], v[obs])
    return v
