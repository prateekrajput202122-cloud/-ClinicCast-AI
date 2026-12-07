"""CSV, PNG, two-page PDF memo and notebook exports built from real outputs."""
from __future__ import annotations

import json
import os
import nbformat as nbf
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas


def export_csvs(outputs: dict, outdir: str = ".") -> list[str]:
    mapping = {
        "forecast_13weeks.csv": "forecast", "cleaned_weekly.csv": "weekly",
        "data_quality.csv": "quality", "backtesting_results.csv": "backtest",
        "model_comparison.csv": "selection", "reconciliation.csv": "reconciliation",
        "scenario.csv": "scenario", "resource_planning.csv": "planning",
    }
    written = []
    for name, key in mapping.items():
        obj = outputs.get(key)
        if obj is None:
            continue
        path = os.path.join(outdir, name)
        obj.to_csv(path, index=False)
        written.append(path)
    return written


def export_charts(weekly, fc, bt, outdir: str = ".") -> list[str]:
    paths = []
    net = weekly[(weekly["level"] == "network") & (weekly["metric"] == "opd")].sort_values("week_start")
    f = fc[(fc["scenario_name"] == "Baseline") & (fc["hospital_id"] == "ALL") &
           (fc["department"] == "All Departments") & (fc["service_type"] == "OPD Visits")].sort_values("forecast_week")
    fig, ax = plt.subplots(figsize=(11, 4.5))
    ax.plot(net["week_start"], net["value"], color="#1d4ed8", label="Historical OPD")
    if len(f):
        import pandas as pd
        x = pd.to_datetime(f["forecast_week"])
        ax.plot(x, f["forecast_value"], color="#0d9488", linestyle="--", label="13-week forecast")
        ax.fill_between(x, f["lower_95"], f["upper_95"], color="#0d9488", alpha=0.15, label="95% interval")
    ax.set_title("ClinicCast AI - Network OPD forecast"); ax.legend(); ax.grid(alpha=0.25)
    p1 = os.path.join(outdir, "cliniccast_forecast_chart.png"); fig.tight_layout(); fig.savefig(p1, dpi=150); plt.close(fig); paths.append(p1)

    fig, ax = plt.subplots(figsize=(11, 4.5))
    if bt is not None and len(bt):
        row = bt[bt["eligible"]].sort_values("wape_pct").head(12)
        ax.barh(row["model"] + " / " + row["segment"].str.slice(0, 18), row["wape_pct"], color="#0d9488")
        ax.set_xlabel("WAPE (%)")
    ax.set_title("ClinicCast AI - Rolling-origin backtesting"); ax.grid(alpha=0.25, axis="x")
    p2 = os.path.join(outdir, "cliniccast_backtesting_chart.png"); fig.tight_layout(); fig.savefig(p2, dpi=150); plt.close(fig); paths.append(p2)
    return paths


def export_memo_pdf(fc, bt, plan, quality, path: str = "planning_memo.pdf") -> str:
    c = canvas.Canvas(path, pagesize=A4)
    W, H = A4
    def header(title, page):
        c.setFillColorRGB(0.06, 0.16, 0.29); c.rect(0, H - 55, W, 55, fill=1, stroke=0)
        c.setFillColorRGB(1, 1, 1); c.setFont("Helvetica-Bold", 16); c.drawString(30, H - 34, "ClinicCast AI")
        c.setFont("Helvetica", 8); c.drawString(30, H - 47, f"{title} | Page {page} of 2 | aggregate reporting only")
        c.setFillColorRGB(0.1, 0.15, 0.22)
    def para(text, y, size=9):
        c.setFont("Helvetica", size)
        words, lines, cur = text.split(), [], ""
        for w in words:
            if len(cur) + len(w) + 1 > 105:
                lines.append(cur); cur = w
            else:
                cur = (cur + " " + w).strip()
        lines.append(cur)
        for line in lines:
            c.drawString(30, y, line); y -= size + 3
        return y - 6
    def heading(text, y):
        c.setFont("Helvetica-Bold", 11); c.drawString(30, y, text); return y - 18

    total = quality.loc[quality["field"] == "total_records", "count"]
    total = int(total.iloc[0]) if len(total) else 0
    valid = quality.loc[quality["field"] == "valid_records", "count"]
    valid = int(valid.iloc[0]) if len(valid) else 0
    net = fc[(fc["scenario_name"] == "Baseline") & (fc["hospital_id"] == "ALL") & (fc["department"] == "All Departments")]
    sums = net.groupby("service_type")["forecast_value"].sum().to_dict()
    eligible = bt[bt["eligible"]] if bt is not None and len(bt) else None
    beat = float((eligible["selection_score"].notna()).mean() * 100) if eligible is not None and len(eligible) else 0.0
    mean_wape = float(eligible["wape_pct"].mean()) if eligible is not None and len(eligible) else float("nan")

    header("13-week planning memo", 1)
    y = H - 80
    y = heading("1. Executive summary", y)
    y = para(f"This memo uses {total:,} anonymised encounter records ({valid:,} valid after cleaning) from four fictional Pune community hospitals. The pipeline produced exactly 13 future weekly forecasts. Projected 13-week network demand: {sums.get('OPD Visits', 0):,.0f} OPD visits, {sums.get('Admissions', 0):,.0f} admissions, {sums.get('Lab Tests', 0):,.0f} laboratory tests and INR {sums.get('Billing', 0):,.0f} billing.", y)
    y = heading("2. Historical trends", y)
    y = para("Weekly series are continuous Monday-Sunday aggregates. Missing weeks are flagged (not treated as zero demand), genuine monsoon dengue surges are retained, and Indian festival effects are modelled as holiday regressors for Diwali, Holi, Dussehra, Ganesh Chaturthi, Independence Day and Republic Day.", y)
    y = heading("3. Forecasts and model performance", y)
    y = para(f"Five methods (Seasonal Naive, SARIMAX, ETS, Prophet, LightGBM/XGBoost) were compared by expanding-window rolling-origin backtesting with a 13-week horizon. Mean WAPE of eligible model/segment runs: {mean_wape:.2f}%. Zero-actual exclusions from MAPE are reported in backtesting_results.csv. Targets are displayed as measured, including when missed.", y)
    y = heading("4. Risks", y)
    y = para("Reliability classification combines historical coverage, backtest error, bias, volume, interval width and fold stability. Sparse segments, outbreaks, missing observations and changing operations reduce reliability. Diagnosis grouping is TF-IDF/keyword based and is not clinically validated.", y)
    c.showPage()

    header("Capacity plan", 2)
    y = H - 80
    y = heading("5. Bed, staffing and laboratory recommendations", y)
    peak_beds = float(plan["Required Beds"].max()) if len(plan) else 0
    peak_lab = float(plan["Lab Tests"].max()) if len(plan) else 0
    y = para(f"Required beds = Admissions x average length of stay / (7 x target occupancy). Peak requirement {peak_beds:,.0f} beds. Peak laboratory demand {peak_lab:,.0f} tests per week. Doctor, nurse, technician and support FTE are derived from configurable workload standards in the weekly planning table.", y)
    y = heading("6. Follow-up calls", y)
    calls = float(plan["Follow-up Calls"].sum()) if len(plan) else 0
    y = para(f"Eligible patients are computed only from aggregated OPD plus admission counts. Expected calls over 13 weeks: {calls:,.0f}. No patient-level contact list is produced.", y)
    y = heading("7. Scenario results and unreliable segments", y)
    y = para("Scenario multipliers are explicit planning assumptions, not causal estimates. Low-reliability segments should be validated against local operational data before rota publication; maintain surge buffers during monsoon weeks and re-run backtesting after any change in service mix.", y)
    y = heading("8. Weekly planning extract", y)
    c.setFont("Courier", 7.5)
    for _, r in plan.head(4).iterrows():
        c.drawString(30, y, f"{r['Week']}  OPD {r['OPD']:>9,.0f}  ADM {r['Admissions']:>8,.0f}  BEDS {r['Required Beds']:>7,.0f}  LAB {r['Lab Tests']:>9,.0f}  CALLS {r['Follow-up Calls']:>8,.0f}")
        y -= 12
    c.setFont("Helvetica", 8); c.setFillColorRGB(0.45, 0.5, 0.58)
    c.drawString(30, 30, "Aggregate reporting only. Uploaded records stay local and are never sent to external APIs.")
    c.save()
    return path


def export_notebook(path: str = "ClinicCast_Pipeline.ipynb") -> str:
    nb = nbf.v4.new_notebook()
    cells = [
        "# ClinicCast AI - complete executable pipeline\n\nRun top-to-bottom after `pip install -r requirements.txt`.",
        "from cliniccast.pipeline import run_pipeline\nimport pandas as pd\nprint('modules ready')",
        "out = run_pipeline(records=200000, seed=20261207, horizon=13, origins=3)\nprint(sorted(out.keys()))",
        "out['quality'].head(12)",
        "out['weekly'].head()",
        "out['backtest'].head()",
        "out['selection']",
        "fc = out['forecast']\nassert fc['forecast_week'].nunique() == 13\nfc.head(13)",
        "out['reconciliation'].head()",
        "out['scenario'].head()",
        "out['planning']",
        "from cliniccast import reporting\nreporting.export_csvs(out)\nreporting.export_charts(out['weekly'], out['forecast'], out['backtest'])\nreporting.export_memo_pdf(out['forecast'], out['backtest'], out['planning'], out['quality'])\nprint('all deliverables written')",
    ]
    nb["cells"] = [nbf.v4.new_markdown_cell(cells[0])] + [nbf.v4.new_code_cell(c) for c in cells[1:]]
    nbf.write(nb, path)
    return path
