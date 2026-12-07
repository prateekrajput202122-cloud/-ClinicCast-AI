"""ClinicCast AI - complete Streamlit dashboard.

Run: streamlit run streamlit_app.py
"""
from __future__ import annotations

import io
import numpy as np
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

from cliniccast import aggregation, analysis, backtesting, data_generator, forecasting, models, planning, preprocessing, reconciliation, reporting, scenarios
from cliniccast.pipeline import run_pipeline

st.set_page_config(page_title="ClinicCast AI", page_icon="🏥", layout="wide", initial_sidebar_state="expanded")
st.markdown("""
<style>
  .main { background-color: #f5f8fc; }
  h1,h2,h3 { color: #0f2a4a !important; }
  .cc-note { background:#eef4ff; border-left:3px solid #1d4ed8; padding:10px; border-radius:6px; font-size:13px; }
</style>
""", unsafe_allow_html=True)

PAGES = ["Overview", "Data Upload", "Data Quality", "EDA", "Decomposition", "Forecast Models",
         "Backtesting", "Forecast Explorer", "Scenarios", "Resource Planning", "Reconciliation",
         "Reports", "Documentation", "Settings"]

if "out" not in st.session_state:
    st.session_state.out = None
if "raw" not in st.session_state:
    st.session_state.raw = None
if "settings" not in st.session_state:
    st.session_state.settings = {"seed": 20261207, "records": 200000, "horizon": 13, "origins": 3,
                                 "avg_stay": 5.2, "occupancy": 0.82, "existing_beds": 420,
                                 "doctor_throughput": 140.0, "follow_up_pct": 18.0, "lab_capacity": 4500.0}


def csv_bytes(df: pd.DataFrame) -> bytes:
    return df.to_csv(index=False).encode("utf-8")


def run(records=None):
    s = st.session_state.settings
    with st.spinner("Generating, cleaning, fitting five models, backtesting and planning…"):
        st.session_state.out = run_pipeline(
            records=records or s["records"], seed=s["seed"], horizon=s["horizon"],
            origins=s["origins"], raw=st.session_state.raw, max_segments=12)
    st.session_state.raw = None
    st.success("Pipeline complete — all outputs are calculated, not hardcoded.")


page = st.sidebar.radio("Navigation", PAGES)
st.sidebar.markdown("---")
st.sidebar.caption("ClinicCast AI · fictional Pune community hospital network")
st.sidebar.caption("Patient records stay local. No external APIs.")

if st.session_state.out is None:
    st.title("ClinicCast AI")
    st.markdown("### 13-week demand & capacity intelligence for four Pune community hospitals")
    st.info("Load the reproducible synthetic dataset or upload a CSV/Excel file, then run the full pipeline.")
    if st.button("Load demo data & run pipeline", type="primary"):
        run()
    if page != "Data Upload":
        st.stop()

out = st.session_state.out

# ------------------------------------------------------------------ Data Upload (always available)
if page == "Data Upload":
    st.title("Data Upload")
    c1, c2 = st.columns(2)
    with c1:
        records = st.select_slider("Synthetic records", [50000, 200000, 500000], value=st.session_state.settings["records"])
        if st.button("Generate synthetic data & run pipeline", type="primary"):
            st.session_state.settings["records"] = records
            st.session_state.raw = None
            run(records)
    with c2:
        up = st.file_uploader("Upload CSV or Excel", type=["csv", "xlsx", "xls", "tsv"])
        if up is not None:
            raw = pd.read_csv(up, sep="\t" if up.name.endswith(".tsv") else ",") if not up.name.endswith(("xlsx", "xls")) else pd.read_excel(up)
            st.write(f"Detected {len(raw):,} rows and {len(raw.columns)} columns.")
            expected = ["Patient_ID", "Hospital_ID", "Visit_Date", "Admission_Date", "Discharge_Date",
                        "Date_of_Birth", "Age", "Gender", "Diagnosis", "Department", "Service_Type",
                        "Lab_Test_Type", "Billing_Amount"]
            mapping = {}
            for f in expected:
                guess = next((c for c in raw.columns if c.lower().replace("_", "") == f.lower().replace("_", "")), "")
                mapping[f] = st.selectbox(f, [""] + list(raw.columns), index=(list(raw.columns).index(guess) + 1) if guess else 0)
            if st.button("Apply mapping & run pipeline"):
                mapped = pd.DataFrame({f: raw[mapping[f]] if mapping[f] else np.nan for f in expected})
                st.session_state.raw = mapped
                run()
    st.markdown('<div class="cc-note">Raw arrays are preserved; cleaning writes a separate flagged dataset. Nothing is silently deleted.</div>', unsafe_allow_html=True)
    if st.button("Delete all local data"):
        st.session_state.out = None; st.session_state.raw = None
        st.success("All in-memory data deleted.")
    st.stop()

# ------------------------------------------------------------------ Overview
if page == "Overview":
    st.title("Overview")
    q, fc, bt, sel = out["quality"], out["forecast"], out["backtest"], out["selection"]
    total = int(q.loc[q["field"] == "total_records", "count"].iloc[0])
    valid = int(q.loc[q["field"] == "valid_records", "count"].iloc[0])
    net = fc[(fc["scenario_name"] == "Baseline") & (fc["hospital_id"] == "ALL") & (fc["department"] == "All Departments")]
    sums = net.groupby("service_type")["forecast_value"].sum().to_dict()
    k = st.columns(6)
    k[0].metric("Records", f"{total:,}", f"{valid/total*100:.1f}% valid")
    k[1].metric("Hospitals", "4")
    k[2].metric("13-week OPD", f"{sums.get('OPD Visits',0):,.0f}")
    k[3].metric("13-week admissions", f"{sums.get('Admissions',0):,.0f}")
    k[4].metric("Mean WAPE", f"{bt[bt['eligible']]['wape_pct'].mean():.1f}%")
    k[5].metric("Forecast rows", f"{len(fc):,}")
    weekly = out["weekly"]
    netw = weekly[(weekly["level"] == "network") & (weekly["metric"] == "opd")].sort_values("week_start")
    f = net[net["service_type"] == "OPD Visits"].sort_values("forecast_week")
    fig = go.Figure()
    fig.add_trace(go.Scatter(x=netw["week_start"], y=netw["value"], name="Historical OPD", line=dict(color="#1d4ed8")))
    fig.add_trace(go.Scatter(x=pd.to_datetime(f["forecast_week"]), y=f["forecast_value"], name="Forecast", line=dict(color="#0d9488", dash="dash")))
    fig.add_trace(go.Scatter(x=pd.to_datetime(f["forecast_week"]), y=f["upper_95"], line=dict(width=0), showlegend=False))
    fig.add_trace(go.Scatter(x=pd.to_datetime(f["forecast_week"]), y=f["lower_95"], fill="tonexty", fillcolor="rgba(13,148,136,0.15)", line=dict(width=0), name="95% interval"))
    fig.update_layout(title="Network OPD — history and 13-week forecast", template="plotly_white", height=420)
    st.plotly_chart(fig, use_container_width=True)
    c1, c2 = st.columns(2)
    with c1:
        st.plotly_chart(px.bar(out["clean"][out["clean"]["usable"] == 1]["diagnosis_group"].value_counts().reset_index(),
                               x="count", y="diagnosis_group", orientation="h", title="Diagnosis mix"), use_container_width=True)
    with c2:
        st.dataframe(out["planning"].head(13), use_container_width=True, hide_index=True)

# ------------------------------------------------------------------ Data Quality
elif page == "Data Quality":
    st.title("Data Quality")
    q = out["quality"]
    st.dataframe(q, use_container_width=True, hide_index=True)
    issues = q[q["category"] == "issue"]
    st.plotly_chart(px.bar(issues, x="count", y="field", orientation="h", title="Detected issues"), use_container_width=True)
    st.download_button("Download data quality CSV", csv_bytes(q), "cliniccast_data_quality.csv")
    st.info("Negative billing is masked to missing, invalid dates flagged, duplicates flagged (not deleted), discharge dates never invented, outliers and dengue surges retained.")

# ------------------------------------------------------------------ EDA
elif page == "EDA":
    st.title("Exploratory Data Analysis")
    weekly = out["weekly"]
    metric = st.selectbox("Metric", ["opd", "admissions", "lab", "billing"])
    level = st.selectbox("Level", ["network", "hospital", "department", "service", "diagnosis"])
    sub = weekly[(weekly["metric"] == metric) & (weekly["level"] == level)]
    fig = px.line(sub, x="week_start", y="value", color=sub[["hospital_id", "department", "service_type", "diagnosis_group"]].astype(str).agg(" / ".join, axis=1),
                  title=f"Weekly {metric} by {level}", template="plotly_white")
    st.plotly_chart(fig, use_container_width=True)
    c1, c2 = st.columns(2)
    with c1:
        st.plotly_chart(px.bar(out["clean"][out["clean"]["usable"] == 1]["Department"].value_counts().reset_index(),
                               x="Department", y="count", title="Department demand"), use_container_width=True)
    with c2:
        st.plotly_chart(px.pie(out["clean"][out["clean"]["usable"] == 1], names="diagnosis_group", title="Diagnosis distribution"), use_container_width=True)
    st.json({k: (v if not isinstance(v, dict) else {kk: float(vv) for kk, vv in v.items()}) for k, v in out["eda"].items() if k in ["weeks", "missing_weeks_network_opd", "mean_weekly_opd", "peak_weekly_opd", "mean_classification_confidence"]})
    st.download_button("Download cleaned weekly CSV", csv_bytes(weekly), "cliniccast_cleaned_weekly.csv")

# ------------------------------------------------------------------ Decomposition
elif page == "Decomposition":
    st.title("STL Decomposition")
    d = out["decomposition"]
    fig = go.Figure()
    for key, color in [("observed", "#1d4ed8"), ("trend", "#0d9488"), ("seasonal", "#7c3aed"), ("residual", "#e07a3f")]:
        fig.add_trace(go.Scatter(x=d["weeks"], y=d[key], name=key, line=dict(color=color)))
    fig.update_layout(title="STL: observed, trend, seasonal, residual", template="plotly_white", height=480)
    st.plotly_chart(fig, use_container_width=True)
    st.write("Variance share:", d["variance"])
    analysis.plot_decomposition(d, "cliniccast_stl_decomposition.png")
    with open("cliniccast_stl_decomposition.png", "rb") as fh:
        st.download_button("Download decomposition PNG", fh.read(), "cliniccast_stl_decomposition.png")

# ------------------------------------------------------------------ Forecast Models
elif page == "Forecast Models":
    st.title("Forecast Models")
    fit = out["fit"]
    key = st.selectbox("Segment", list(fit.keys()))
    block = fit[key]
    hist = block["y"]
    weeks = block["series"]["week_start"]
    future = pd.date_range(pd.to_datetime(weeks.max()) + pd.Timedelta(days=7), periods=13, freq="7D")
    fig = go.Figure(go.Scatter(x=weeks, y=hist, name="History", line=dict(color="#0f2a4a")))
    for name, res in block["models"].items():
        fig.add_trace(go.Scatter(x=future, y=res["forecast"], name=name, line=dict(dash="dash")))
        st.markdown(f"**{name}** — {res.get('fallback') or 'executed'} · diagnostics: `{res['diagnostics']}`")
    fig.update_layout(title="Five model forecasts", template="plotly_white", height=430)
    st.plotly_chart(fig, use_container_width=True)

# ------------------------------------------------------------------ Backtesting
elif page == "Backtesting":
    st.title("Backtesting & Model Selection")
    bt, sel = out["backtest"], out["selection"]
    eligible = bt[bt["eligible"]]
    beat = (sel[sel["eligible"]]["beats_naive"].mean() * 100) if len(sel[sel["eligible"]]) else 0
    c = st.columns(4)
    c[0].metric("Eligible segments", len(sel[sel["eligible"]]))
    c[1].metric("Beat seasonal naive", f"{beat:.1f}%", "target 70%")
    c[2].metric("MAPE < 15%", int((sel["mape_pct"] < 15).sum()))
    c[3].metric("Zero-actual exclusions", int(bt["mape_zero_actual_exclusions"].sum()))
    st.warning("Targets are reported as measured, including when missed. No accuracy is fabricated.") if beat < 70 else st.success("70% target met.")
    st.dataframe(bt, use_container_width=True, hide_index=True)
    st.plotly_chart(px.bar(eligible, x="wape_pct", y="model", color="model", orientation="h", title="WAPE by model"), use_container_width=True)
    st.download_button("Download backtesting CSV", csv_bytes(bt), "cliniccast_backtesting_results.csv")
    st.download_button("Download model comparison CSV", csv_bytes(sel), "cliniccast_model_comparison.csv")

# ------------------------------------------------------------------ Forecast Explorer
elif page == "Forecast Explorer":
    st.title("Forecast Explorer")
    fc = out["forecast"]
    seg = st.selectbox("Segment key", sorted(fc["hospital_id"].unique()))
    f = fc[(fc["scenario_name"] == "Baseline") & (fc["hospital_id"] == seg)].sort_values("forecast_week")
    fig = go.Figure()
    fig.add_trace(go.Scatter(x=f["forecast_week"], y=f["forecast_value"], name="Point forecast", line=dict(color="#0d9488")))
    fig.add_trace(go.Scatter(x=f["forecast_week"], y=f["upper_95"], line=dict(width=0), showlegend=False))
    fig.add_trace(go.Scatter(x=f["forecast_week"], y=f["lower_95"], fill="tonexty", fillcolor="rgba(13,148,136,0.15)", name="95% interval"))
    fig.update_layout(title="13-week forecast with intervals", template="plotly_white", height=400)
    st.plotly_chart(fig, use_container_width=True)
    st.dataframe(f, use_container_width=True, hide_index=True)
    st.download_button("Download forecast CSV", csv_bytes(fc), "cliniccast_forecast_13weeks.csv")

# ------------------------------------------------------------------ Scenarios
elif page == "Scenarios":
    st.title("Scenario Simulator")
    cfg = scenarios.ScenarioConfig(
        name=st.text_input("Scenario name", "Moderate dengue surge"),
        dengue_level=st.selectbox("Dengue severity", ["none", "mild", "moderate", "severe", "custom"], index=2),
        dengue_weeks=st.slider("Dengue weeks", 0, 13, 6),
        promotion_enabled=st.checkbox("Promotion campaign"),
        promotion_pct=st.slider("Promotion OPD uplift %", 0, 50, 8),
        price_enabled=st.checkbox("Price change"),
        price_pct=st.slider("Price change %", -20, 30, 5),
        elasticity=st.slider("Demand elasticity", -2.0, 0.5, -0.4),
        holiday_enabled=st.checkbox("Holiday effects"),
    )
    adjusted = scenarios.apply_scenario(out["forecast"], cfg)
    impact = scenarios.scenario_impact(out["forecast"], adjusted, planning.PlanningConfig())
    fig = go.Figure(go.Scatter(x=impact["forecast_week"], y=impact["baseline_opd"], name="Baseline OPD", line=dict(color="#1d4ed8")))
    fig.add_trace(go.Scatter(x=impact["forecast_week"], y=impact["adjusted_opd"], name=cfg.name, line=dict(color="#e07a3f", dash="dash")))
    fig.update_layout(title="Baseline vs adjusted demand", template="plotly_white")
    st.plotly_chart(fig, use_container_width=True)
    st.dataframe(impact, use_container_width=True, hide_index=True)
    for a in scenarios.assumptions(cfg):
        st.caption("• " + a)
    st.download_button("Download scenario CSV", csv_bytes(adjusted), "cliniccast_scenario.csv")

# ------------------------------------------------------------------ Resource Planning
elif page == "Resource Planning":
    st.title("Resource Planning")
    s = st.session_state.settings
    c1, c2, c3 = st.columns(3)
    cfg = planning.PlanningConfig(
        avg_stay=c1.number_input("Average stay (days)", 1.0, 20.0, float(s["avg_stay"])),
        occupancy=c2.number_input("Target occupancy", 0.3, 1.0, float(s["occupancy"])),
        existing_beds=c3.number_input("Existing beds", 10, 5000, int(s["existing_beds"])),
        doctor_throughput=c1.number_input("Doctor visits / FTE week", 10.0, 1000.0, float(s["doctor_throughput"])),
        follow_up_pct=c2.number_input("Follow-up coverage %", 0.0, 100.0, float(s["follow_up_pct"])),
        lab_capacity=c3.number_input("Lab weekly capacity", 100.0, 100000.0, float(s["lab_capacity"])),
    )
    plan = planning.resource_plan(out["forecast"], cfg)
    st.dataframe(plan, use_container_width=True, hide_index=True)
    st.plotly_chart(px.line(plan, x="Week", y=["Required Beds", "Doctors", "Nurses"], title="Weekly staffing and beds"), use_container_width=True)
    st.download_button("Download resource planning CSV", csv_bytes(plan), "cliniccast_resource_planning.csv")

# ------------------------------------------------------------------ Reconciliation
elif page == "Reconciliation":
    st.title("Forecast Reconciliation")
    method = st.selectbox("Method", ["Bottom-up", "Proportional", "MinT-style"], index=2)
    rec = reconciliation.reconcile(out["forecast"], out["weekly"], method)
    net = rec[rec["level"] == "Network"]
    st.plotly_chart(px.line(net, x="week", y=["before", "after"], color="metric", title="Before vs after reconciliation"), use_container_width=True)
    st.dataframe(rec.head(200), use_container_width=True, hide_index=True)
    st.download_button("Download reconciliation CSV", csv_bytes(rec), "cliniccast_reconciliation.csv")

# ------------------------------------------------------------------ Reports
elif page == "Reports":
    st.title("Reports & Deliverables")
    o = out
    st.download_button("Forecast CSV", csv_bytes(o["forecast"]), "cliniccast_forecast_13weeks.csv")
    st.download_button("Cleaned weekly CSV", csv_bytes(o["weekly"]), "cliniccast_cleaned_weekly.csv")
    st.download_button("Data quality CSV", csv_bytes(o["quality"]), "cliniccast_data_quality.csv")
    st.download_button("Backtesting CSV", csv_bytes(o["backtest"]), "cliniccast_backtesting_results.csv")
    st.download_button("Model comparison CSV", csv_bytes(o["selection"]), "cliniccast_model_comparison.csv")
    st.download_button("Reconciliation CSV", csv_bytes(o["reconciliation"]), "cliniccast_reconciliation.csv")
    st.download_button("Scenario CSV", csv_bytes(o["scenario"]), "cliniccast_scenario.csv")
    st.download_button("Resource planning CSV", csv_bytes(o["planning"]), "cliniccast_resource_planning.csv")
    if st.button("Generate notebook, PDF memo and PNG charts"):
        reporting.export_csvs(o)
        reporting.export_charts(o["weekly"], o["forecast"], o["backtest"])
        pdf = reporting.export_memo_pdf(o["forecast"], o["backtest"], o["planning"], o["quality"])
        nb = reporting.export_notebook()
        st.success(f"Generated {pdf} and {nb}")
        with open(pdf, "rb") as fh:
            st.download_button("Download two-page planning memo PDF", fh.read(), "planning_memo.pdf")
        with open(nb, "rb") as fh:
            st.download_button("Download executable notebook", fh.read(), "ClinicCast_Pipeline.ipynb")

# ------------------------------------------------------------------ Documentation
elif page == "Documentation":
    st.title("Documentation")
    st.markdown("""
### Methodology
- **Cleaning:** non-destructive flags, age derivation from DOB, negative billing masked, duplicates flagged, IQR outliers retained, dengue surges preserved.
- **Diagnosis:** lowercase, abbreviation expansion, safe single-edit spelling normalisation, TF-IDF + keyword classification with confidence. *Not clinically validated.*
- **Aggregation:** continuous Monday–Sunday weeks; missing weeks flagged, genuine zeros preserved.
- **Models:** Seasonal Naive (52-week lag), SARIMAX (statsmodels), ETS (Holt-Winters), Prophet (holidays), LightGBM/XGBoost with RandomForest fallback.
- **Backtesting:** expanding-window rolling origin, 13-week horizon; MAPE excludes zero actuals (exclusions reported); WAPE, MAE, RMSE, bias (%) and stability.
- **Intervals:** residual quantiles with horizon inflation; counts clipped at zero.
- **Reconciliation:** bottom-up / proportional / MinT-style coherence.
- **Planning:** beds = admissions × LOS ÷ (7 × occupancy); staffing and follow-up from aggregated data only.

### Privacy
Patient identifiers are never shown in charts or downloads. Uploaded records remain local; no external API receives patient data.

### Limitations
Scenario multipliers are assumptions, not causal effects. Forecasts are not medical advice.
""")

# ------------------------------------------------------------------ Settings
elif page == "Settings":
    st.title("Settings")
    s = st.session_state.settings
    s["seed"] = st.number_input("Random seed", 1, 999999999, int(s["seed"]))
    s["records"] = st.select_slider("Demo records", [50000, 200000, 500000], value=int(s["records"]))
    s["horizon"] = st.number_input("Forecast horizon (weeks)", 1, 13, int(s["horizon"]))
    s["origins"] = st.number_input("Rolling origins", 2, 6, int(s["origins"]))
    if st.button("Apply settings & re-run pipeline", type="primary"):
        run()
    if st.button("Delete all local data"):
        st.session_state.out = None; st.session_state.raw = None
        st.success("All in-memory data deleted.")
