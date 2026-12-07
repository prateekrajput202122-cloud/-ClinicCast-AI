"""Dependency-free core calculations used by the automated test suite.

These pure-Python functions are the mathematical contract shared by the browser
engine and the pandas/Streamlit pipeline.
"""
from __future__ import annotations

import datetime as _dt
import math
from typing import Iterable, Sequence


def monday_of(day: _dt.date) -> _dt.date:
    return day - _dt.timedelta(days=day.weekday())


def iso_day(day: _dt.date) -> str:
    return day.isoformat()


def required_beds(admissions: float, avg_stay: float, occupancy: float) -> float:
    """Beds = Admissions x average length of stay / (7 x target occupancy)."""
    if occupancy <= 0:
        raise ValueError("occupancy must be positive")
    return admissions * avg_stay / (7.0 * occupancy)


def bias_pct(forecast: Sequence[float], actual: Sequence[float]) -> float:
    denom = sum(actual)
    if denom == 0:
        return float("nan")
    return (sum(forecast) - denom) / denom * 100.0


def wape(forecast: Sequence[float], actual: Sequence[float]) -> float:
    denom = sum(abs(a) for a in actual)
    if denom == 0:
        return float("nan")
    return sum(abs(f - a) for f, a in zip(forecast, actual)) / denom * 100.0


def mape(forecast: Sequence[float], actual: Sequence[float]) -> tuple[float, int]:
    """Returns (MAPE %, number of zero-actual observations excluded)."""
    vals = [abs(f - a) / abs(a) for f, a in zip(forecast, actual) if a != 0]
    exclusions = len(actual) - len(vals)
    if not vals:
        return float("nan"), exclusions
    return sum(vals) / len(vals) * 100.0, exclusions


def mae(forecast: Sequence[float], actual: Sequence[float]) -> float:
    if not actual:
        return float("nan")
    return sum(abs(f - a) for f, a in zip(forecast, actual)) / len(actual)


def rmse(forecast: Sequence[float], actual: Sequence[float]) -> float:
    if not actual:
        return float("nan")
    return math.sqrt(sum((f - a) ** 2 for f, a in zip(forecast, actual)) / len(actual))


def _quantile(values: Sequence[float], p: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    idx = (len(s) - 1) * min(1.0, max(0.0, p))
    lo, hi = math.floor(idx), math.ceil(idx)
    return s[lo] + (s[hi] - s[lo]) * (idx - lo)


def prediction_intervals(forecast: Sequence[float], residuals: Sequence[float]) -> dict:
    """Empirical residual-quantile intervals with sqrt(1+h/8) horizon inflation."""
    r = [x for x in residuals if math.isfinite(x)]
    mean_f = sum(forecast) / max(1, len(forecast))
    q10 = _quantile(r, 0.10) if len(r) >= 8 else -0.10 * mean_f
    q90 = _quantile(r, 0.90) if len(r) >= 8 else 0.10 * mean_f
    q025 = _quantile(r, 0.025) if len(r) >= 8 else -0.20 * mean_f
    q975 = _quantile(r, 0.975) if len(r) >= 8 else 0.20 * mean_f
    l80, u80, l95, u95 = [], [], [], []
    for i, f in enumerate(forecast):
        infl = math.sqrt(1 + (i + 1) / 8)
        a, b = max(0.0, f + q10 * infl), max(0.0, f + q90 * infl)
        c, d = max(0.0, f + q025 * infl), max(0.0, f + q975 * infl)
        l80.append(a); u80.append(max(a, b)); l95.append(min(c, a)); u95.append(max(d, b))
    return {"lower_80": l80, "upper_80": u80, "lower_95": l95, "upper_95": u95}


def reconcile_bottom_up(leaves: dict[str, Sequence[float]], horizon: int) -> dict[str, list[float]]:
    """Bottom-up reconciliation: every parent is the exact sum of its leaves."""
    out: dict[str, list[float]] = {}
    parents: dict[str, list[str]] = {}
    for key in leaves:
        parts = key.split("|")
        for level in range(1, len(parts) + 1):
            parent = "|".join(parts[:level])
            parents.setdefault(parent, []).append(key)
    for parent, keys in parents.items():
        out[parent] = [sum(float(leaves[k][h]) for k in keys) for h in range(horizon)]
    return out


def scenario_multiplier(base: float, dengue_pct: float = 0.0, promotion_pct: float = 0.0,
                        price_pct: float = 0.0, elasticity: float = -0.4,
                        holiday_pct: float = 0.0) -> float:
    """Explicit planning assumption, not a causal estimate."""
    d, pr, p, hol = dengue_pct / 100, promotion_pct / 100, price_pct / 100, holiday_pct / 100
    demand = 1 + d * 0.6 + pr + elasticity * p + hol
    return max(0.0, base * demand)


def classify_reliability(coverage: float, wape_pct: float, bias: float, volume: float,
                         interval_width: float, stability: float) -> str:
    points = 0
    points += 2 if coverage >= 0.9 else 1 if coverage >= 0.7 else 0
    points += 2 if wape_pct < 10 else 1 if wape_pct < 20 else 0
    points += 2 if abs(bias) < 5 else 1 if abs(bias) < 12 else 0
    points += 2 if volume >= 500 else 1 if volume >= 100 else 0
    points += 2 if interval_width < 0.5 else 1 if interval_width < 1 else 0
    points += 2 if stability < 5 else 1 if stability < 12 else 0
    return "High" if points >= 9 else "Medium" if points >= 5 else "Low"


def expanding_origins(n: int, horizon: int, origins: int, min_train: int = 52) -> list[int]:
    """Chronological rolling origins; never includes future data in training."""
    return [n - horizon * (k + 1) for k in range(origins)
            if n - horizon * (k + 1) >= min_train]
