"""Expanding-window rolling-origin backtesting and model selection."""
from __future__ import annotations

import numpy as np
import pandas as pd
from .aggregation import fill_missing
from .core_math import bias_pct, expanding_origins, mae, mape, rmse, wape
from .models import MODEL_NAMES, fit_series, segment_keys


def rolling_origin_backtest(weekly: pd.DataFrame, horizon: int = 13, origins: int = 3,
                            holidays: pd.DataFrame | None = None, max_segments: int = 12) -> pd.DataFrame:
    rows = []
    for level, h, d, s, dx, metric in segment_keys(weekly, max_segments):
        q = weekly[(weekly["level"] == level) & (weekly["hospital_id"] == h) &
                   (weekly["department"] == d) & (weekly["service_type"] == s) &
                   (weekly["diagnosis_group"] == dx) & (weekly["metric"] == metric)].sort_values("week_start")
        if q.empty:
            continue
        y = fill_missing(q)
        weeks = q["week_start"].reset_index(drop=True)
        obs = q["observed"].to_numpy()
        n = len(y)
        key = f"{level}|{h}|{d}|{s}|{dx}|{metric}"
        min_train = 52 if n >= 80 else 30
        use = expanding_origins(n, horizon, origins, min_train)
        fold_wape: dict[str, list[float]] = {m: [] for m in MODEL_NAMES}
        accum: dict[str, list[tuple[float, float]]] = {m: [] for m in MODEL_NAMES}
        for o in use:
            train = y[:o]
            fits = fit_series(train, weeks.iloc[:o].reset_index(drop=True), horizon, holidays, fast=True)
            for name, res in fits.items():
                pairs = [(float(res["forecast"][i]), float(y[o + i])) for i in range(horizon) if o + i < n and obs[o + i]]
                if not pairs:
                    continue
                f = [p[0] for p in pairs]; a = [p[1] for p in pairs]
                accum[name].extend(pairs)
                w = wape(f, a)
                if np.isfinite(w):
                    fold_wape[name].append(w)
        for name in MODEL_NAMES:
            pairs = accum[name]
            f = [p[0] for p in pairs]; a = [p[1] for p in pairs]
            m, exclusions = mape(f, a)
            wp = wape(f, a)
            b = bias_pct(f, a)
            stability = float(np.std(fold_wape[name])) if len(fold_wape[name]) > 1 else float("nan")
            eligible = len(use) >= 2 and len(pairs) >= int(np.ceil(horizon * 0.7)) and sum(abs(x) for x in a) > 0
            score = wp + 0.15 * abs(b if np.isfinite(b) else 0) + 0.25 * (stability if np.isfinite(stability) else 0) if np.isfinite(wp) else float("inf")
            rows.append({"segment_key": key, "segment": f"{h} / {d} / {s} / {metric}",
                         "metric": metric, "model": name, "origins_used": len(use),
                         "holdout_weeks": len(pairs), "mape_pct": m, "wape_pct": wp,
                         "mae": mae(f, a), "rmse": rmse(f, a), "bias_pct": b,
                         "stability_sd": stability, "mape_zero_actual_exclusions": exclusions,
                         "selection_score": score, "eligible": eligible,
                         "reason": "" if eligible else f"Insufficient origins ({len(use)}) or holdout weeks ({len(pairs)})."})
    return pd.DataFrame(rows)


def select_models(bt: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for key, g in bt.groupby("segment_key"):
        elig = g[g["eligible"] & np.isfinite(g["selection_score"])].sort_values("selection_score")
        naive = g[g["model"] == "Seasonal Naive"]["wape_pct"]
        naive_wape = float(naive.iloc[0]) if len(naive) else float("nan")
        if elig.empty:
            rows.append({"segment_key": key, "segment": g["segment"].iloc[0], "metric": g["metric"].iloc[0],
                         "selected_model": "Seasonal Naive", "wape_pct": float("nan"), "mape_pct": float("nan"),
                         "bias_pct": float("nan"), "naive_wape": naive_wape, "beats_naive": False,
                         "eligible": False, "reliability": "Low"})
            continue
        best = elig.iloc[0]
        wp = float(best["wape_pct"])
        rows.append({"segment_key": key, "segment": best["segment"], "metric": best["metric"],
                     "selected_model": best["model"], "wape_pct": wp, "mape_pct": float(best["mape_pct"]),
                     "bias_pct": float(best["bias_pct"]), "naive_wape": naive_wape,
                     "beats_naive": bool(np.isfinite(naive_wape) and wp < naive_wape),
                     "eligible": True,
                     "reliability": "High" if wp < 10 and abs(float(best["bias_pct"])) < 5 else "Medium" if wp < 20 else "Low"})
    return pd.DataFrame(rows)
