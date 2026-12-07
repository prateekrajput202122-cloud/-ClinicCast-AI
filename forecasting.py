"""Exactly 13 future weekly forecasts with calibrated 80% / 95% intervals."""
from __future__ import annotations

import numpy as np
import pandas as pd
from .core_math import classify_reliability, prediction_intervals

FORECAST_COLUMNS = ["forecast_week", "hospital_id", "service_type", "department",
                    "diagnosis_group", "forecast_value", "lower_80", "upper_80",
                    "lower_95", "upper_95", "model_name", "scenario_name",
                    "forecast_reliability"]
METRIC_LABELS = {"opd": "OPD Visits", "admissions": "Admissions", "lab": "Lab Tests", "billing": "Billing"}


def forecast_13_weeks(weekly: pd.DataFrame, fit: dict, selection: pd.DataFrame,
                      bt: pd.DataFrame, horizon: int = 13) -> pd.DataFrame:
    rows = []
    last = pd.to_datetime(weekly["week_start"].max())
    future = pd.date_range(last + pd.Timedelta(days=7), periods=horizon, freq="7D")
    sel_map = selection.set_index("segment_key").to_dict("index")
    for key, block in fit.items():
        level, h, d, s, dx, metric = key.split("|")
        info = sel_map.get(key, {})
        chosen = info.get("selected_model", "Seasonal Naive")
        result = block["models"].get(chosen) or next(iter(block["models"].values()))
        # Rolling-origin residual calibration where available.
        cal = bt[(bt["segment_key"] == key) & (bt["model"] == chosen)]
        residual_source = list(result["residuals"])
        if not cal.empty and cal.iloc[0]["holdout_weeks"] >= 8:
            residual_source = [float(x) for x in np.random.default_rng(7).normal(0, float(cal.iloc[0]["rmse"]), 60)]
        intervals = prediction_intervals(list(result["forecast"][:horizon]), residual_source)
        y = np.asarray(block["y"], dtype=float)
        coverage = float(np.mean(block["series"]["observed"].to_numpy()))
        volume = float(np.sum(y))
        width = float(np.mean([(intervals["upper_95"][i] - intervals["lower_95"][i]) / max(1e-9, result["forecast"][i]) for i in range(horizon)]))
        rel = classify_reliability(coverage, float(info.get("wape_pct", 25) or 25),
                                   float(info.get("bias_pct", 10) or 10), volume, width,
                                   float(cal.iloc[0]["stability_sd"]) if not cal.empty and np.isfinite(cal.iloc[0]["stability_sd"]) else 8.0)
        for i in range(horizon):
            f = float(max(0.0, result["forecast"][i]))
            rows.append({
                "forecast_week": future[i].strftime("%Y-%m-%d"),
                "hospital_id": h, "service_type": METRIC_LABELS.get(metric, metric),
                "department": d, "diagnosis_group": dx,
                "forecast_value": round(f, 2),
                "lower_80": round(float(intervals["lower_80"][i]), 2),
                "upper_80": round(float(intervals["upper_80"][i]), 2),
                "lower_95": round(float(intervals["lower_95"][i]), 2),
                "upper_95": round(float(intervals["upper_95"][i]), 2),
                "model_name": chosen, "scenario_name": "Baseline",
                "forecast_reliability": rel,
            })
    out = pd.DataFrame(rows, columns=FORECAST_COLUMNS)
    assert out["forecast_week"].nunique() == horizon, "Forecast must contain exactly 13 future weeks"
    return out
