# ClinicCast AI

A complete, modular Python + Streamlit data-science project for a **fictional** network of four
community hospitals in Pune, India. It analyses up to 500,000 anonymised encounter records and
forecasts OPD visits, admissions, laboratory tests and billing for the next **13 weeks**, then
converts forecasts into bed, staffing, laboratory and follow-up-call plans.

> All calculations are real. No accuracy metric, forecast value or chart is hardcoded.

## Quick start

```bash
pip install -r requirements.txt
streamlit run streamlit_app.py
python -m unittest discover -s tests -v
```

Open the notebook `notebooks/ClinicCast_Pipeline.ipynb` for the full executable pipeline.

## Architecture

| Module | Responsibility |
|---|---|
| `cliniccast/core_math.py` | Dependency-free mathematical contract (tested) |
| `cliniccast/data_generator.py` | Reproducible synthetic network, 3+ years, up to 500k records |
| `cliniccast/preprocessing.py` | Non-destructive cleaning, flags, quality report |
| `cliniccast/diagnosis.py` | Normalisation + TF-IDF / keyword classification |
| `cliniccast/aggregation.py` | Continuous Monday–Sunday weekly series |
| `cliniccast/analysis.py` | STL decomposition, EDA, matplotlib charts |
| `cliniccast/models.py` | Seasonal Naive, SARIMAX, ETS, Prophet, LightGBM/XGBoost |
| `cliniccast/backtesting.py` | Expanding-window rolling-origin validation, selection |
| `cliniccast/forecasting.py` | 13-week forecasts, 80/95% intervals, reliability |
| `cliniccast/reconciliation.py` | Bottom-up / proportional / MinT-style coherence |
| `cliniccast/scenarios.py` | Dengue, promotion, pricing, holiday what-ifs |
| `cliniccast/planning.py` | Beds, staffing, lab capacity, follow-up calls |
| `cliniccast/reporting.py` | CSV, PNG, two-page ReportLab PDF, notebook |
| `cliniccast/pipeline.py` | End-to-end orchestration |
| `streamlit_app.py` | Full interactive dashboard |

## Data rules

* Raw data is preserved; cleaning produces a separate DataFrame with `flag_*` columns.
* Age is derived from date of birth when possible. Discharge dates are **never invented**.
* Negative billing is flagged and masked to missing. Invalid dates and duplicates are flagged, not deleted.
* IQR outliers and genuine monsoon dengue surges are retained.
* Missing weeks are `observed=False` and interpolated only for model fitting; genuine zero demand stays observed.

## Models and validation

1. **Seasonal Naive** — 52-week lag with a documented trailing-mean fallback.
2. **SARIMA** — `statsmodels` SARIMAX with seasonal differencing, AIC order comparison and Ljung-Box residual diagnostics.
3. **ETS** — `ExponentialSmoothing` additive trend/seasonality with damped fallback.
4. **Prophet** — trend, yearly seasonality and configurable Indian holiday regressors.
5. **Machine Learning** — LightGBM (or XGBoost, or `RandomForestRegressor` fallback) on leakage-safe lags 1/2/4/8/13/26/52, rolling statistics, calendar and holiday features.

Expanding-window rolling-origin backtesting uses a 13-week horizon. MAPE excludes zero actuals
(exclusions reported); WAPE, MAE, RMSE, bias (%) and fold stability are always computed. Model
selection uses `WAPE + 0.15*|bias| + 0.25*stability`. Targets are displayed as measured, including misses.

## Deliverables

`forecast_13weeks.csv`, `cleaned_weekly.csv`, `data_quality.csv`, `backtesting_results.csv`,
`model_comparison.csv`, `reconciliation.csv`, `scenario.csv`, `resource_planning.csv`,
`ClinicCast_Pipeline.ipynb`, `planning_memo.pdf`, forecast/backtesting PNG charts.

## Privacy and limitations

* Patient identifiers are never displayed in charts or downloads; all reporting is aggregated.
* Uploaded records stay local. No external API is called with patient data.
* Diagnosis grouping is computational, **not clinically validated**.
* Scenario multipliers are explicit planning assumptions, **not causal estimates**.
* Forecasts support operational planning; they are not medical advice.
