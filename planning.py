"""Resource planning from aggregated forecasts only."""
from __future__ import annotations

from dataclasses import dataclass
import pandas as pd
from .core_math import required_beds


@dataclass
class PlanningConfig:
    avg_stay: float = 5.2
    occupancy: float = 0.82
    existing_beds: int = 420
    doctor_throughput: float = 140.0
    nurse_hours_per_admission: float = 14.0
    nurse_hours_week: float = 40.0
    tests_per_tech_week: float = 320.0
    support_throughput: float = 260.0
    follow_up_pct: float = 18.0
    calls_per_staff_week: float = 210.0
    lab_capacity: float = 4500.0


def resource_plan(fc: pd.DataFrame, cfg: PlanningConfig | None = None) -> pd.DataFrame:
    cfg = cfg or PlanningConfig()
    base = fc[fc["scenario_name"] == "Baseline"].copy()
    rows = []
    for week in sorted(base["forecast_week"].unique()):
        def val(label):
            q = base[(base["forecast_week"] == week) & (base["hospital_id"] == "ALL") &
                     (base["department"] == "All Departments") & (base["service_type"] == label)]
            return float(q["forecast_value"].sum())
        opd, adm, lab, billing = val("OPD Visits"), val("Admissions"), val("Lab Tests"), val("Billing")
        beds = required_beds(adm, cfg.avg_stay, cfg.occupancy)
        doctors = opd / cfg.doctor_throughput
        nurses = adm * cfg.nurse_hours_per_admission / cfg.nurse_hours_week
        tech = lab / cfg.tests_per_tech_week
        support = opd / cfg.support_throughput
        eligible = opd + adm
        calls = eligible * cfg.follow_up_pct / 100
        gap = beds - cfg.existing_beds
        lab_gap = lab - cfg.lab_capacity
        actions = [f"Add {int(-gap + 0.999)} beds / defer elective admissions" if gap > 0 else "Bed capacity sufficient"]
        if lab_gap > 0:
            actions.append(f"+{int(lab_gap / cfg.tests_per_tech_week + 0.999)} lab technicians")
        if calls / cfg.calls_per_staff_week > 8:
            actions.append(f"Schedule {int(calls / cfg.calls_per_staff_week + 0.999)} follow-up call staff")
        rows.append({"Week": week, "OPD": round(opd, 1), "Admissions": round(adm, 1),
                     "Required Beds": round(beds, 1), "Doctors": round(doctors, 1),
                     "Nurses": round(nurses, 1), "Lab Tests": round(lab, 1),
                     "Follow-up Calls": round(calls, 1), "Capacity Gap": round(gap, 1),
                     "Recommended Action": "; ".join(actions),
                     "Existing Beds": cfg.existing_beds, "Technicians": round(tech, 1),
                     "Support Staff": round(support, 1), "Billing INR": round(billing, 2)})
    return pd.DataFrame(rows)
