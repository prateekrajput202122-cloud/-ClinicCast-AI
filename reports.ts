import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import { backtestRows, foldRows } from './backtest';
import { modelComparisonRows } from './forecast';
import { planningCSV } from './planning';
import { reconciliationCSV } from './reconciliation';
import { scenarioCSV } from './scenarios';
import { buildPlanning } from './planning';
import type { ForecastRow, Pipeline, QualityReport, SavedScenario, ScenarioImpact, Settings, WeeklySeries } from './types';
import { downloadBlob, downloadCSV, downloadText, fmtInt, fmtINR, fmtNum, fmtPct, isoDay } from './utils';

export const FORECAST_COLUMNS = [
  'forecast_week', 'hospital_id', 'service_type', 'department', 'diagnosis_group',
  'forecast_value', 'lower_80', 'upper_80', 'lower_95', 'upper_95',
  'model_name', 'scenario_name', 'forecast_reliability',
];

export function forecastCSV(rows: ForecastRow[]): Record<string, unknown>[] {
  return rows.map(r => ({
    forecast_week: r.forecast_week, hospital_id: r.hospital_id, service_type: r.service_type,
    department: r.department, diagnosis_group: r.diagnosis_group,
    forecast_value: r.forecast_value, lower_80: r.lower_80, upper_80: r.upper_80,
    lower_95: r.lower_95, upper_95: r.upper_95, model_name: r.model_name,
    scenario_name: r.scenario_name, forecast_reliability: r.forecast_reliability,
  }));
}

export function downloadForecastCSV(rows: ForecastRow[]): void {
  downloadCSV(forecastCSV(rows), 'cliniccast_forecast_13weeks.csv', FORECAST_COLUMNS);
}

export function qualityCSV(q: QualityReport): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [
    { category: 'summary', field: 'total_records', count: q.total, pct_of_total: 100 },
    { category: 'summary', field: 'valid_records', count: q.valid, pct_of_total: +(q.valid / q.total * 100).toFixed(2) },
    { category: 'summary', field: 'records_with_missing_fields', count: q.missing, pct_of_total: +(q.missing / q.total * 100).toFixed(2) },
    { category: 'summary', field: 'duplicate_records', count: q.duplicate, pct_of_total: +(q.duplicate / q.total * 100).toFixed(2) },
    { category: 'summary', field: 'invalid_records', count: q.invalid, pct_of_total: +(q.invalid / q.total * 100).toFixed(2) },
    { category: 'summary', field: 'billing_outliers_retained', count: q.outlierCount, pct_of_total: +(q.outlierCount / q.total * 100).toFixed(2) },
  ];
  for (const i of q.issues) rows.push({ category: 'issue', field: i.label, count: i.count, pct_of_total: +(i.count / q.total * 100).toFixed(2) });
  for (const c of q.columns) rows.push({ category: 'column_missingness', field: c.field, count: c.missing, pct_of_total: +c.pct.toFixed(2) });
  for (const h of q.hospitals) rows.push({ category: 'hospital', field: h.name, count: h.records, pct_of_total: +(h.records / q.total * 100).toFixed(2) });
  return rows;
}

export function downloadQualityCSV(q: QualityReport): void { downloadCSV(qualityCSV(q), 'cliniccast_data_quality.csv'); }

export function downloadWeeklyCSV(series: WeeklySeries): void {
  downloadCSV(series.weeks.map((w, i) => ({
    week_start: isoDay(w), week_end: isoDay(w + 6), metric: series.metric,
    value: Math.round(series.values[i] * 100) / 100,
    observed: series.observed[i] ? 'yes' : 'no', outlier: series.outlier[i] ? 'yes' : 'no',
    holidays: series.holidays[i] || '',
  })), `cliniccast_cleaned_weekly_${series.metric}.csv`);
}

export function downloadBacktestCSV(p: Pipeline): void { downloadCSV(backtestRows(p.backtests), 'cliniccast_backtesting_results.csv'); }
export function downloadFoldCSV(p: Pipeline): void { downloadCSV(foldRows(p.backtests), 'cliniccast_backtesting_folds.csv'); }
export function downloadModelComparisonCSV(p: Pipeline): void { downloadCSV(modelComparisonRows(p.selections, p.backtests), 'cliniccast_model_comparison.csv'); }
export function downloadReconciliationCSV(p: Pipeline): void { downloadCSV(reconciliationCSV(p.reconciliation), 'cliniccast_reconciliation.csv'); }
export function downloadPlanningCSV(p: Pipeline, settings: Settings): void {
  // Recompute with current settings so downloads always match on-screen values.
  downloadCSV(planningCSV(buildPlanning(p.forecasts.filter(f => f.scenario_name === 'Baseline'), settings)), 'cliniccast_resource_planning.csv');
}
export function downloadScenarioCSV(impacts: ScenarioImpact[], name: string): void {
  downloadCSV(scenarioCSV(impacts, name), `cliniccast_scenario_${name.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}.csv`);
}
export function downloadSavedScenariosCSV(saved: SavedScenario[]): void {
  const rows = saved.flatMap(s => scenarioCSV(s.impacts, s.name));
  downloadCSV(rows, 'cliniccast_scenario_comparison.csv');
}

// ------------------------------------------------------------------ PNG charts
export async function downloadPNG(svgId: string, filename: string): Promise<void> {
  const el = document.getElementById(svgId) as unknown as SVGSVGElement | null;
  if (!el) throw new Error(`Chart #${svgId} not found`);
  const clone = el.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', '1600');
  clone.setAttribute('height', '640');
  const svgText = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600; canvas.height = 640;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1600, 640);
      ctx.drawImage(img, 0, 0, 1600, 640);
      canvas.toBlob(blob => {
        if (blob) downloadBlob(blob, filename);
        URL.revokeObjectURL(url);
        resolve();
      }, 'image/png');
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('SVG rasterisation failed')); };
    img.src = url;
  });
}

// ------------------------------------------------------------------ Notebook
const NOTEBOOK_CELLS: string[] = [
  '# ClinicCast AI - complete reproducible pipeline\n# Run top-to-bottom after: pip install -r requirements.txt',
  'import pandas as pd, numpy as np\nfrom cliniccast import data_generator, preprocessing, aggregation, analysis, models, backtesting, forecasting, reconciliation, scenarios, planning, reporting\nfrom cliniccast.pipeline import run_pipeline\nprint("ClinicCast AI modules loaded")',
  'raw = data_generator.generate_synthetic(seed=20261207, records=500000)\nraw.to_csv("raw_records.csv", index=False)\nprint(raw.shape)\nraw.head()',
  'clean, quality = preprocessing.clean_data(raw)\nquality.to_csv("data_quality.csv", index=False)\nprint(quality)',
  'weekly = aggregation.weekly_aggregate(clean)\nweekly.to_csv("cleaned_weekly.csv", index=False)\nweekly.tail()',
  'decomp = analysis.stl_decompose(weekly, metric="opd")\nanalysis.plot_decomposition(decomp)\nprint(decomp["variance"])',
  'eda = analysis.eda_summary(clean, weekly)\nfor k, v in eda.items(): print(k, v)',
  'fit = models.fit_all_models(weekly, horizon=13)\nfor name, result in fit.items(): print(name, result["forecast"][:3])',
  'bt = backtesting.rolling_origin_backtest(weekly, horizon=13, origins=3)\nbt.to_csv("backtesting_results.csv", index=False)\nbt.head()',
  'selection = backtesting.select_models(bt)\nprint(selection)',
  'fc = forecasting.forecast_13_weeks(weekly, fit, selection, bt)\nfc.to_csv("forecast_13weeks.csv", index=False)\nassert fc["forecast_week"].nunique() == 13\nfc.head()',
  'recon = reconciliation.reconcile(fc, weekly, method="MinT-style")\nrecon.to_csv("reconciliation.csv", index=False)\nrecon.head()',
  'scn = scenarios.apply_scenario(fc, scenarios.ScenarioConfig(dengue_level="moderate"))\nscn.to_csv("scenario.csv", index=False)\nscn.head()',
  'plan = planning.resource_plan(fc, planning.PlanningConfig())\nplan.to_csv("resource_planning.csv", index=False)\nplan',
  'reporting.export_charts(weekly, fc, bt)\nreporting.export_memo_pdf(fc, bt, plan, quality, "planning_memo.pdf")\nreporting.export_notebook()\nprint("All deliverables written")',
];

function buildNotebook(): unknown {
  return {
    nbformat: 4, nbformat_minor: 5,
    metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }, language_info: { name: 'python', version: '3.12' } },
    cells: NOTEBOOK_CELLS.map(src => ({
      cell_type: src.startsWith('# ClinicCast') ? 'markdown' : 'code',
      metadata: {}, source: src.split('\n').map((l, i) => l + (i < src.split('\n').length - 1 ? '\n' : '')),
      ...(src.startsWith('# ClinicCast') ? {} : { execution_count: null, outputs: [] }),
    })),
  };
}

export function downloadNotebook(): void {
  downloadText(JSON.stringify(buildNotebook(), null, 2), 'ClinicCast_Pipeline.ipynb', 'application/x-ipynb+json');
}

// ------------------------------------------------------------------ Python source ZIP
export async function downloadPythonZip(): Promise<void> {
  const manifest = await fetch('/python/manifest.json').then(r => r.json()) as { files: string[] };
  const zip = new JSZip();
  for (const path of manifest.files) {
    const res = await fetch(`/python/${path}`);
    if (!res.ok) continue;
    zip.file(path.replace(/^public\//, ''), await res.text());
  }
  zip.file('RUN.txt', 'pip install -r requirements.txt\nstreamlit run streamlit_app.py\npython -m unittest discover -s tests -v\n');
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(blob, 'ClinicCast_AI_Python_Project.zip');
}

export async function downloadPythonFile(path: string): Promise<void> {
  const res = await fetch(`/python/${path}`);
  if (!res.ok) throw new Error('Source file unavailable');
  downloadBlob(new Blob([await res.text()], { type: 'text/plain' }), path.split('/').pop() ?? 'source.py');
}

// ------------------------------------------------------------------ Two-page PDF memo
export function downloadMemoPDF(p: Pipeline, q: QualityReport, settings: Settings): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = 595, M = 42;
  const line = (y: number) => { doc.setDrawColor(220, 228, 238); doc.line(M, y, W - M, y); };
  const heading = (t: string, y: number) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(15, 42, 74); doc.text(t, M, y); return y + 16; };
  const body = (t: string, y: number, size = 9) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(size); doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(t, W - 2 * M) as string[];
    doc.text(lines, M, y);
    return y + lines.length * (size + 3) + 4;
  };

  const net = (metric: string) => p.forecasts.filter(f => f.scenario_name === 'Baseline' && f.metric === metric && f.hospital_id === 'ALL' && f.department === 'All Departments' && f.diagnosis_group === 'All Diagnoses');
  const total = (metric: string) => net(metric).reduce((a, r) => a + r.forecast_value, 0);
  const hist = p.segments.find(s => s.level === 'network' && s.metric === 'opd')?.series;
  const histMean = hist ? hist.values.filter((_, i) => hist.observed[i]).slice(-13).reduce((a, c) => a + c, 0) / 13 : 0;
  const eligible = p.targetStatus.eligibleSegments;
  const modelsUsed = [...new Set(p.selections.map(s => s.selected))];
  const lowRel = p.selections.filter(s => s.reliability === 'Low');

  // Page 1
  doc.setFillColor(15, 42, 74); doc.rect(0, 0, W, 76, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(19);
  doc.text('ClinicCast AI', M, 34);
  doc.setFontSize(9); doc.setFont('helvetica', 'normal');
  doc.text('Pune Community Hospital Network  |  13-Week Planning Memo  |  Page 1 of 2', M, 54);
  doc.setTextColor(51, 65, 85);
  let y = 100;
  y = heading('1. Executive summary', y);
  y = body(`This memo uses ${fmtInt(q.total)} anonymised encounter records (${fmtPct(q.completeness)} valid after cleaning) from four Pune community hospitals. The pipeline evaluated ${p.backtests.length} model/segment backtest runs across ${p.targetStatus.totalFolds.toLocaleString('en-IN')} rolling-origin holdout weeks and generated exactly 13 future weekly forecasts for ${p.segments.length} eligible segments. Projected 13-week network demand: ${fmtInt(total('opd'))} OPD visits, ${fmtInt(total('admissions'))} admissions, ${fmtInt(total('lab'))} laboratory tests and ${fmtINR(total('billing'))} billing.`, y);
  y = heading('2. Historical trends', y);
  y = body(`Weekly OPD averaged ${fmtInt(histMean)} visits over the last 13 observed weeks. Weekly series are Monday-Sunday and continuous; ${hist ? hist.observed.filter(v => !v).length : 0} missing weeks are flagged (not treated as zero demand). Genuine monsoon dengue surges (${q.surgeWeeks.length} surge weeks) are retained as real demand. Indian festival effects are modelled as regressors for Diwali, Holi, Dussehra, Ganesh Chaturthi, Independence Day and Republic Day.`, y);
  y = heading('3. Forecasts and model performance', y);
  y = body(`Selected models: ${modelsUsed.join(', ')}. ${p.targetStatus.beatNaive} of ${eligible} eligible segments (${fmtPct(p.targetStatus.beatNaivePct)}) beat the seasonal-naive baseline; the programme target is 70%. Holdout MAPE below 15% was achieved on ${p.targetStatus.mapeBelow15} of ${eligible} eligible segments. Mean signed forecast bias across selected models: ${fmtPct(p.targetStatus.meanBias)}. Zero-actual weeks excluded from MAPE: ${p.targetStatus.exclusions}. Targets are reported as measured, including when they are missed.`, y);
  y = heading('4. Risks and limitations', y);
  y = body(`Forecast reliability is ${p.selections.filter(s => s.reliability === 'High').length} High / ${p.selections.filter(s => s.reliability === 'Medium').length} Medium / ${lowRel.length} Low. Unreliable segments arise from sparse history, outbreak volatility, missing observations, wide prediction intervals or changing operations. Diagnosis grouping is keyword/TF-IDF based and is not clinically validated. All outputs are aggregate; no patient identifiers appear in any report.`, y);
  line(y + 4);
  doc.setFontSize(8); doc.setTextColor(120, 135, 155);
  doc.text(`Generated ${new Date().toISOString().slice(0, 19)} UTC | seed ${settings.seed} | horizon 13 weeks | local computation only`, M, y + 20);

  // Page 2
  doc.addPage();
  doc.setFillColor(15, 42, 74); doc.rect(0, 0, W, 76, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(19);
  doc.text('ClinicCast AI - Capacity Plan', M, 34);
  doc.setFontSize(9); doc.setFont('helvetica', 'normal');
  doc.text('Bed, staffing, laboratory and follow-up recommendations  |  Page 2 of 2', M, 54);
  doc.setTextColor(51, 65, 85);
  y = 100;
  const plan = buildPlanning(p.forecasts.filter(f => f.scenario_name === 'Baseline'), settings);
  const peakBeds = plan.length ? Math.max(...plan.map(r => r.requiredBeds)) : 0;
  const peakDocs = plan.length ? Math.max(...plan.map(r => r.doctors)) : 0;
  const peakNurses = plan.length ? Math.max(...plan.map(r => r.nurses)) : 0;
  const peakLab = plan.length ? Math.max(...plan.map(r => r.labTests)) : 0;
  const totalCalls = plan.reduce((a, r) => a + r.followUpCalls, 0);
  y = heading('5. Bed, staffing and laboratory recommendations', y);
  y = body(`Required beds = Admissions x average length of stay (${settings.avgStay} days) / (7 x target occupancy ${settings.occupancy}). Peak requirement is ${fmtNum(peakBeds, 0)} beds against ${fmtInt(settings.existingBeds)} existing beds (gap ${fmtNum(peakBeds - settings.existingBeds, 0)}). Peak doctor requirement ${fmtNum(peakDocs, 0)} FTE at ${settings.doctorThroughput} visits/FTE/week; peak nurse requirement ${fmtNum(peakNurses, 0)} FTE at ${settings.nurseHoursPerAdmission} nursing hours per admission; peak laboratory demand ${fmtInt(peakLab)} tests/week against ${fmtInt(settings.labCapacity)} capacity, requiring ${fmtNum(peakLab / settings.testsPerTechWeek, 0)} technician FTE.`, y);
  y = heading('6. Patient follow-up', y);
  y = body(`Eligible patients are derived only from aggregated OPD plus admission counts. At ${settings.followUpPct}% follow-up coverage, ${fmtInt(totalCalls)} calls are expected over 13 weeks, requiring ${fmtNum(totalCalls / settings.callsPerStaffWeek, 0)} staff FTE at ${settings.callsPerStaffWeek} calls/FTE/week. No patient-level contact list is produced.`, y);
  y = heading('7. Scenario results', y);
  const sc = p.scenarioImpacts;
  const scOpd = sc.reduce((a, r) => a + (r.adjustedOpd - r.baselineOpd), 0);
  const scBeds = sc.length ? Math.max(...sc.map(r => r.additionalBeds)) : 0;
  const scBill = sc.reduce((a, r) => a + (r.adjustedBilling - r.baselineBilling), 0);
  y = body(`The active planning scenario changes 13-week OPD by ${fmtInt(scOpd)} visits, billing by ${fmtINR(scBill)} and peak beds by ${fmtNum(scBeds, 1)}. Scenario multipliers are explicit planning assumptions, not causal estimates; no epidemiological or clinical validation is claimed.`, y);
  y = heading('8. Unreliable segments and actions', y);
  const lowList = lowRel.slice(0, 6).map(s => `${s.segmentLabel} (${s.reliability})`).join('; ') || 'None classified Low.';
  y = body(`Low-reliability segments: ${lowList}. Recommended actions: validate sparse segments with local operational data, maintain surge buffers during monsoon weeks, re-run backtesting after any change in service mix, and review holiday capacity assumptions before rota publication.`, y);
  y = heading('9. Weekly planning extract (first 4 weeks)', y);
  doc.setFont('courier', 'normal'); doc.setFontSize(8);
  for (const r of plan.slice(0, 4)) {
    doc.text(`${r.week}  OPD ${fmtInt(r.opd).padStart(7)}  ADM ${fmtInt(r.admissions).padStart(6)}  BEDS ${fmtNum(r.requiredBeds, 0).padStart(5)}  DOC ${fmtNum(r.doctors, 0).padStart(4)}  LAB ${fmtInt(r.labTests).padStart(7)}  CALLS ${fmtInt(r.followUpCalls).padStart(6)}`, M, y);
    y += 13;
  }
  line(y + 6);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(120, 135, 155);
  doc.text('Aggregate reporting only. Uploaded records stay in the browser and are never sent to external APIs.', M, y + 22);
  doc.save('ClinicCast_AI_Planning_Memo.pdf');
}
