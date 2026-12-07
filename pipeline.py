"""End-to-end orchestration of the ClinicCast AI pipeline."""
from __future__ import annotations

from . import aggregation, analysis, backtesting, data_generator, forecasting, models, planning, preprocessing, reconciliation, reporting, scenarios


def run_pipeline(records: int = 200000, seed: int = 20261207, horizon: int = 13,
                 origins: int = 3, raw=None, holidays=None, max_segments: int = 12,
                 write_files: bool = False, outdir: str = ".") -> dict:
    """Returns every calculated artefact as a DataFrame / dict."""
    holidays = data_generator.default_holidays() if holidays is None else holidays
    raw = data_generator.generate_synthetic(seed=seed, records=records, holidays=holidays) if raw is None else raw
    clean, quality = preprocessing.clean_data(raw)
    weekly = aggregation.weekly_aggregate(clean, holidays)
    eda = analysis.eda_summary(clean, weekly)
    decomp = analysis.stl_decompose(weekly, "opd")
    fit = models.fit_all_models(weekly, horizon=horizon, holidays=holidays, max_segments=max_segments)
    bt = backtesting.rolling_origin_backtest(weekly, horizon=horizon, origins=origins,
                                             holidays=holidays, max_segments=max_segments)
    selection = backtesting.select_models(bt)
    fc = forecasting.forecast_13_weeks(weekly, fit, selection, bt, horizon=horizon)
    recon = reconciliation.reconcile(fc, weekly, "MinT-style")
    cfg = scenarios.ScenarioConfig()
    adjusted = scenarios.apply_scenario(fc, cfg)
    impact = scenarios.scenario_impact(fc, adjusted, planning.PlanningConfig())
    plan = planning.resource_plan(fc)
    outputs = {"raw": raw, "clean": clean, "quality": quality, "weekly": weekly,
               "eda": eda, "decomposition": decomp, "fit": fit, "backtest": bt,
               "selection": selection, "forecast": fc, "reconciliation": recon,
               "scenario": adjusted, "scenario_impact": impact, "planning": plan}
    if write_files:
        reporting.export_csvs(outputs, outdir)
        reporting.export_charts(weekly, fc, bt, outdir)
        reporting.export_memo_pdf(fc, bt, plan, quality, f"{outdir}/planning_memo.pdf")
        reporting.export_notebook(f"{outdir}/ClinicCast_Pipeline.ipynb")
    return outputs
