"""STL decomposition, EDA summaries and matplotlib chart exports."""
from __future__ import annotations

import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from statsmodels.tsa.seasonal import STL


def stl_decompose(weekly: pd.DataFrame, metric: str = "opd", period: int = 52) -> dict:
    s = weekly_series(weekly, metric)
    y = pd.Series(fill_missing(s), index=pd.to_datetime(s["week_start"]))
    if len(y) >= 2 * period:
        res = STL(y, period=period, robust=True).fit()
        trend, seasonal, residual = res.trend.to_numpy(), res.seasonal.to_numpy(), res.resid.to_numpy()
    else:
        trend = y.rolling(13, center=True, min_periods=1).mean().to_numpy()
        det = y.to_numpy() - trend
        seasonal = np.array([np.mean(det[np.arange(len(y)) % 13 == k]) for k in range(len(y)) % 13])
        residual = det - seasonal
    var = lambda a: float(np.var(a))
    tot = var(trend) + var(seasonal) + var(residual) or 1
    return {"weeks": pd.to_datetime(s["week_start"]).to_numpy(), "observed": y.to_numpy(),
            "trend": trend, "seasonal": seasonal, "residual": residual,
            "variance": {"trend": var(trend) / tot * 100, "seasonal": var(seasonal) / tot * 100,
                         "residual": var(residual) / tot * 100}}


def plot_decomposition(dec: dict, path: str = "cliniccast_stl_decomposition.png") -> str:
    fig, axes = plt.subplots(3, 1, figsize=(11, 7), sharex=True)
    x = dec["weeks"]
    for ax, key, color in zip(axes, ["observed", "trend", "residual"], ["#1d4ed8", "#0d9488", "#e07a3f"]):
        ax.plot(x, dec[key], color=color, lw=1.3)
        ax.set_ylabel(key)
        ax.grid(alpha=0.25)
    fig.tight_layout(); fig.savefig(path, dpi=150); plt.close(fig)
    return path


def eda_summary(clean: pd.DataFrame, weekly: pd.DataFrame) -> dict:
    net = weekly[(weekly["level"] == "network") & (weekly["metric"] == "opd")]
    return {
        "records": int(len(clean)),
        "hospitals": int(clean["hospital_canonical"].nunique()),
        "weeks": int(net["week_start"].nunique()),
        "missing_weeks_network_opd": int((~net["observed"]).sum()),
        "mean_weekly_opd": float(net.loc[net["observed"], "value"].mean()),
        "peak_weekly_opd": float(net["value"].max()),
        "diagnosis_mix": clean.loc[clean["usable"] == 1, "diagnosis_group"].value_counts().to_dict(),
        "department_mix": clean.loc[clean["usable"] == 1, "Department"].value_counts().to_dict(),
        "mean_classification_confidence": float(clean["diagnosis_confidence"].mean()),
    }

from .aggregation import weekly_series, fill_missing  # noqa: E402
