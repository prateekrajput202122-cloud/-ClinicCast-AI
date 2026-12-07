"""Hierarchical reconciliation: Network -> Hospital -> Department -> Service."""
from __future__ import annotations

import numpy as np
import pandas as pd


def reconcile(fc: pd.DataFrame, weekly: pd.DataFrame, method: str = "MinT-style") -> pd.DataFrame:
    """Returns before/after values with exact lower-level coherence."""
    base = fc[fc["scenario_name"] == "Baseline"].copy()
    rows = []
    for metric_label, g in base.groupby("service_type"):
        weeks = sorted(g["forecast_week"].unique())
        net = g[(g["hospital_id"] == "ALL") & (g["department"] == "All Departments")]
        leaves = g[(g["hospital_id"] != "ALL") & (g["department"] != "All Departments")]
        hospitals = g[(g["hospital_id"] != "ALL") & (g["department"] == "All Departments")]
        if leaves.empty:
            leaves = hospitals.copy()
        for week in weeks:
            top = float(net.loc[net["forecast_week"] == week, "forecast_value"].sum())
            leaf_rows = leaves[leaves["forecast_week"] == week]
            leaf_base = leaf_rows["forecast_value"].to_numpy(dtype=float)
            total_leaf = float(leaf_base.sum()) or 1.0
            if method == "Proportional":
                adjusted = leaf_base * (top / total_leaf)
            elif method == "MinT-style":
                w = 0.65
                prop = leaf_base * (top / total_leaf)
                blended = w * leaf_base + (1 - w) * prop
                adjusted = blended * ((w * total_leaf + (1 - w) * top) / (blended.sum() or 1))
            else:
                adjusted = leaf_base
            after_net = float(adjusted.sum())
            rows.append({"metric": metric_label, "level": "Network", "key": "ALL", "week": week,
                         "before": top, "after": after_net, "adjustment": after_net - top, "method": method})
            for (_, r), a in zip(leaf_rows.iterrows(), adjusted):
                rows.append({"metric": metric_label, "level": "Leaf",
                             "key": f"{r['hospital_id']}|{r['department']}|{r['service_type']}",
                             "week": week, "before": float(r["forecast_value"]), "after": float(a),
                             "adjustment": float(a) - float(r["forecast_value"]), "method": method})
            for _, r in hospitals[hospitals["forecast_week"] == week].iterrows():
                share = float(r["forecast_value"]) / max(1e-9, top)
                rows.append({"metric": metric_label, "level": "Hospital", "key": str(r["hospital_id"]),
                             "week": week, "before": float(r["forecast_value"]),
                             "after": after_net * share, "adjustment": after_net * share - float(r["forecast_value"]),
                             "method": method})
    return pd.DataFrame(rows)
