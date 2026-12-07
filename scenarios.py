"""What-if scenario simulator. All multipliers are explicit planning assumptions."""
from __future__ import annotations

from dataclasses import dataclass
import pandas as pd
from .core_math import scenario_multiplier

DENGUE_LEVELS = {"none": 0.0, "mild": 15.0, "moderate": 35.0, "severe": 65.0}


@dataclass
class ScenarioConfig:
    name: str = "Moderate dengue surge"
    dengue_level: str = "moderate"
    dengue_custom_pct: float = 25.0
    dengue_weeks: int = 6
    promotion_enabled: bool = False
    promotion_weeks: int = 4
    promotion_pct: float = 8.0
    price_enabled: bool = False
    price_pct: float = 5.0
    elasticity: float = -0.4
    holiday_enabled: bool = False
    holiday_demand_pct: float = -10.0
    holiday_capacity_pct: float = -15.0
    combined: bool = True


def assumptions(cfg: ScenarioConfig) -> list[str]:
    pct = cfg.dengue_custom_pct if cfg.dengue_level == "custom" else DENGUE_LEVELS.get(cfg.dengue_level, 0.0)
    out = ["Scenario multipliers are planning assumptions, not causal estimates.",
           "No clinical or epidemiological validation is claimed."]
    if pct:
        out.append(f"Dengue surge +{pct}% OPD pressure for {cfg.dengue_weeks} weeks; admissions 85%, labs 110%, billing 50% of uplift.")
    if cfg.promotion_enabled:
        out.append(f"Promotion +{cfg.promotion_pct}% OPD for {cfg.promotion_weeks} weeks.")
    if cfg.price_enabled:
        out.append(f"Price {cfg.price_pct}% with elasticity {cfg.elasticity}: billing x (1+price%) x (1+elasticity x price%).")
    if cfg.holiday_enabled:
        out.append(f"Holiday demand {cfg.holiday_demand_pct}%, capacity {cfg.holiday_capacity_pct}% (capacity affects staffing gaps only).")
    return out


def apply_scenario(fc: pd.DataFrame, cfg: ScenarioConfig) -> pd.DataFrame:
    base = fc[fc["scenario_name"] == "Baseline"].copy()
    weeks = sorted(base["forecast_week"].unique())
    pct = cfg.dengue_custom_pct if cfg.dengue_level == "custom" else DENGUE_LEVELS.get(cfg.dengue_level, 0.0)
    factors = {}
    for i, week in enumerate(weeks):
        dengue = pct if i < cfg.dengue_weeks else 0.0
        promo = cfg.promotion_pct if cfg.promotion_enabled and i < cfg.promotion_weeks else 0.0
        price = cfg.price_pct if cfg.price_enabled else 0.0
        hol = cfg.holiday_demand_pct if cfg.holiday_enabled else 0.0
        elast = cfg.elasticity if cfg.price_enabled else 0.0
        factors[week] = {
            "OPD Visits": scenario_multiplier(1.0, dengue, promo, price, elast, hol),
            "Admissions": max(0.0, 1 + dengue / 100 * 0.85 + promo / 100 * 0.35 + elast * price / 100 * 0.5 + hol / 100 * 0.5),
            "Lab Tests": max(0.0, 1 + dengue / 100 * 1.1 + promo / 100 * 0.5 + elast * price / 100 * 0.5 + hol / 100 * 0.4),
            "Billing": max(0.0, 1 + dengue / 100 * 0.5 + promo / 100 * 0.7 + price / 100 * (1 + elast) + elast * price / 100 * 0.7 + hol / 100 * 0.5),
        }
    out = base.copy()
    out["scenario_name"] = cfg.name
    for col in ["forecast_value", "lower_80", "upper_80", "lower_95", "upper_95"]:
        out[col] = out.apply(lambda r: float(r[col]) * factors[r["forecast_week"]].get(r["service_type"], 1.0), axis=1).round(2)
    return out


def scenario_impact(base: pd.DataFrame, adjusted: pd.DataFrame, cfg: "PlanningConfigLike") -> pd.DataFrame:
    """Weekly baseline vs adjusted demand and resource deltas."""
    rows = []
    for week in sorted(base["forecast_week"].unique()):
        def val(df, label):
            q = df[(df["forecast_week"] == week) & (df["hospital_id"] == "ALL") &
                   (df["department"] == "All Departments") & (df["service_type"] == label)]
            return float(q["forecast_value"].sum())
        b = {k: val(base, k) for k in ["OPD Visits", "Admissions", "Lab Tests", "Billing"]}
        a = {k: val(adjusted, k) for k in b}
        d_adm = a["Admissions"] - b["Admissions"]
        rows.append({"forecast_week": week,
                     "baseline_opd": b["OPD Visits"], "adjusted_opd": a["OPD Visits"],
                     "baseline_admissions": b["Admissions"], "adjusted_admissions": a["Admissions"],
                     "baseline_lab_tests": b["Lab Tests"], "adjusted_lab_tests": a["Lab Tests"],
                     "baseline_billing": b["Billing"], "adjusted_billing": a["Billing"],
                     "additional_beds": d_adm * cfg.avg_stay / (7 * cfg.occupancy),
                     "additional_doctors": (a["OPD Visits"] - b["OPD Visits"]) / cfg.doctor_throughput,
                     "additional_nurses": d_adm * cfg.nurse_hours_per_admission / cfg.nurse_hours_week,
                     "additional_technicians": (a["Lab Tests"] - b["Lab Tests"]) / cfg.tests_per_tech_week})
    return pd.DataFrame(rows)


class PlanningConfigLike:  # structural typing helper for scenario_impact
    avg_stay: float
    occupancy: float
    doctor_throughput: float
    nurse_hours_per_admission: float
    nurse_hours_week: float
    tests_per_tech_week: float
