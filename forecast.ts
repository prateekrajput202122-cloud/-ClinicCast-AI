import { ALL_FILTERS, createSeriesBuilder, fillMissing, futureWeeks, type SeriesBuilder } from './aggregation';
import { DEPARTMENTS, DIAGNOSIS_GROUPS, HOSPITALS, METRICS, MODEL_NAMES, SERVICES } from './constants';
import { backtestSegment } from './backtest';
import { predictionIntervals, runAllModels, type ModelContext } from './models';
import { reconcile } from './reconciliation';
import { applyScenario, DEFAULT_SCENARIO } from './scenarios';
import { buildPlanning } from './planning';
import type {
  BacktestResult, CleanData, ForecastRow, Metric, ModelName, ModelResult, ModelSelection,
  Pipeline, Reliability, ScenarioConfig, Segment, Settings, WeeklySeries,
} from './types';
import { clampMin0, isoDay, mean, tick } from './utils';

const METRIC_LIST: Metric[] = ['opd', 'admissions', 'lab', 'billing'];

export function isEligibleSeries(series: WeeklySeries, settings: Settings): boolean {
  const observed = series.observed.reduce((a, v) => a + (v ? 1 : 0), 0);
  const minVol = series.metric === 'billing' ? 100000 : 50;
  return observed >= settings.minObservedWeeks && series.total >= minVol && observed / series.weeks.length >= 0.6;
}

interface VolumeResult { volumes: Float64Array; observedWeeks: Uint16Array }

function leafVolumes(clean: CleanData, weeks: number[]): VolumeResult[] {
  const W = weeks.length, H = HOSPITALS.length, D = DEPARTMENTS.length, S = SERVICES.length;
  const pos = new Map<number, number>(); weeks.forEach((w, i) => pos.set(w, i));
  const results = METRIC_LIST.map(() => ({ volumes: new Float64Array(H * D * S), observedWeeks: new Uint16Array(H * D * S) }));
  const presence = new Uint8Array(H * D * S * W);
  for (let i = 0; i < clean.n; i++) {
    if (!clean.usable[i]) continue;
    const h = clean.hospital[i], d = clean.department[i], s = clean.service[i];
    if (h < 0 || d < 0 || s < 0) continue;
    const wi = pos.get(Math.floor((clean.visitDay[i] - weeks[0]) / 7) * 7 + weeks[0]);
    if (wi === undefined) continue;
    const idx = (h * D + d) * S + s;
    const pk = idx * W + wi;
    if (!presence[pk]) { presence[pk] = 1; for (const r of results) r.observedWeeks[idx]++; }
    if (s === 0) results[0].volumes[idx] += 1;
    if (s === 2 || clean.admissionDay[i] !== -2147483648) results[1].volumes[idx] += 1;
    if (clean.labTest[i] >= 0) results[2].volumes[idx] += 1;
    const b = clean.billing[i];
    if (Number.isFinite(b) && b >= 0) results[3].volumes[idx] += b;
  }
  return results;
}

function diagnosisVolumes(clean: CleanData, weeks: number[]): VolumeResult {
  const W = weeks.length, H = HOSPITALS.length, G = DIAGNOSIS_GROUPS.length;
  const pos = new Map<number, number>(); weeks.forEach((w, i) => pos.set(w, i));
  const volumes = new Float64Array(H * G), observedWeeks = new Uint16Array(H * G);
  const presence = new Uint8Array(H * G * W);
  for (let i = 0; i < clean.n; i++) {
    if (!clean.usable[i] || clean.service[i] !== 0) continue;
    const h = clean.hospital[i], g = clean.diagnosisGroup[i];
    if (h < 0 || g < 0) continue;
    const wi = pos.get(Math.floor((clean.visitDay[i] - weeks[0]) / 7) * 7 + weeks[0]);
    if (wi === undefined) continue;
    const idx = h * G + g, pk = idx * W + wi;
    if (!presence[pk]) { presence[pk] = 1; observedWeeks[idx]++; }
    volumes[idx] += 1;
  }
  return { volumes, observedWeeks };
}

function segKey(metric: Metric, level: string, h: number, d: number, s: number, dx: number): string {
  return `${metric}|${level}|${h < 0 ? 'ALL' : HOSPITALS[h].id}|${d < 0 ? 'ALL' : DEPARTMENTS[d]}|${s < 0 ? 'ALL' : SERVICES[s]}|${dx < 0 ? 'ALL' : DIAGNOSIS_GROUPS[dx].name}`;
}

export function buildSegments(
  clean: CleanData,
  builder: SeriesBuilder,
  settings: Settings,
): Segment[] {
  const segments: Segment[] = [];
  const bounds = builder.bounds;
  const lv = leafVolumes(clean, bounds.weeks);
  const dv = diagnosisVolumes(clean, bounds.weeks);
  const D = DEPARTMENTS.length, S = SERVICES.length;

  const push = (metric: Metric, level: Segment['level'], h: number, d: number, s: number, dx: number, label: string) => {
    const series = builder({ hospital: h, department: d, diagnosis: dx, service: s }, metric, label);
    if (!isEligibleSeries(series, settings)) return;
    segments.push({ key: segKey(metric, level, h, d, s, dx), label, hospital: h, department: d, service: s, diagnosis: dx, level, metric, series, volume: series.total });
  };

  for (const metric of METRIC_LIST) {
    const mLabel = METRICS.find(m => m.key === metric)!.label;
    push(metric, 'network', -1, -1, -1, -1, `Network · ${mLabel}`);
    for (let h = 0; h < HOSPITALS.length; h++) push(metric, 'hospital', h, -1, -1, -1, `${HOSPITALS[h].short} · ${mLabel}`);

    const depts = DEPARTMENTS.map((d, i) => ({ i, vol: builder({ ...ALL_FILTERS, department: i }, metric).total }))
      .sort((a, b) => b.vol - a.vol).slice(0, 3);
    for (const d of depts) push(metric, 'department', -1, d.i, -1, -1, `${DEPARTMENTS[d.i]} · ${mLabel}`);

    const svcs = SERVICES.map((s, i) => ({ i, vol: builder({ ...ALL_FILTERS, service: i }, metric).total }))
      .sort((a, b) => b.vol - a.vol).slice(0, 3);
    for (const s of svcs) push(metric, 'service', -1, -1, s.i, -1, `${SERVICES[s.i]} · ${mLabel}`);

    const mi = METRIC_LIST.indexOf(metric);
    const leafCandidates: { idx: number; vol: number }[] = [];
    for (let idx = 0; idx < lv[mi].volumes.length; idx++) {
      if (lv[mi].observedWeeks[idx] < settings.minObservedWeeks) continue;
      leafCandidates.push({ idx, vol: lv[mi].volumes[idx] });
    }
    leafCandidates.sort((a, b) => b.vol - a.vol);
    for (const c of leafCandidates.slice(0, 6)) {
      const s = c.idx % S, d = Math.floor(c.idx / S) % D, h = Math.floor(c.idx / (S * D));
      push(metric, 'leaf', h, d, s, -1, `${HOSPITALS[h].short} / ${DEPARTMENTS[d]} / ${SERVICES[s]} · ${mLabel}`);
    }
  }

  // Diagnosis-level segments (OPD only) keep dengue surveillance inside the forecast CSV.
  const dxCandidates: { idx: number; vol: number }[] = [];
  for (let idx = 0; idx < dv.volumes.length; idx++) {
    if (dv.observedWeeks[idx] < settings.minObservedWeeks) continue;
    dxCandidates.push({ idx, vol: dv.volumes[idx] });
  }
  dxCandidates.sort((a, b) => b.vol - a.vol);
  for (const c of dxCandidates.slice(0, 6)) {
    const g = c.idx % DIAGNOSIS_GROUPS.length, h = Math.floor(c.idx / DIAGNOSIS_GROUPS.length);
    push('opd', 'diagnosis', h, -1, -1, g, `${HOSPITALS[h].short} / ${DIAGNOSIS_GROUPS[g].name} · OPD Visits`);
  }
  return segments;
}

export interface ReliabilityResult { level: Reliability; reasons: string[] }

export function classifyReliability(
  series: WeeklySeries,
  best: BacktestResult | undefined,
  intervalWidth: number,
  volume: number,
  y: number[],
): ReliabilityResult {
  const observed = series.observed.reduce((a, v) => a + (v ? 1 : 0), 0);
  const coverage = observed / Math.max(1, series.weeks.length);
  const wape = best?.wape ?? NaN, bias = Math.abs(best?.bias ?? NaN), stability = best?.stability ?? NaN;
  const last13 = mean(y.slice(-13)), prev13 = mean(y.slice(-26, -13));
  const trendShift = prev13 > 0 ? Math.abs((last13 - prev13) / prev13) * 100 : 0;
  const reasons: string[] = [];
  let pts = 0;
  if (coverage >= 0.9) pts += 2; else if (coverage >= 0.7) pts += 1; else reasons.push(`Sparse history: only ${(coverage * 100).toFixed(0)}% of weeks observed.`);
  if (!Number.isFinite(wape)) { reasons.push('No eligible rolling-origin backtest for this segment.'); }
  else if (wape < 10) pts += 2; else if (wape < 20) pts += 1; else reasons.push(`High backtest WAPE (${wape.toFixed(1)}%).`);
  if (!Number.isFinite(bias)) reasons.push('Bias could not be estimated (zero actuals).');
  else if (bias < 5) pts += 2; else if (bias < 12) pts += 1; else reasons.push(`Forecast bias ${bias.toFixed(1)}% exceeds tolerance.`);
  if (volume >= 500) pts += 2; else if (volume >= 100) pts += 1; else reasons.push('Low demand volume makes percentage error unstable.');
  if (intervalWidth < 0.5) pts += 2; else if (intervalWidth < 1) pts += 1; else reasons.push('Wide 95% prediction intervals relative to demand.');
  if (!Number.isFinite(stability)) reasons.push('Model stability unknown (single origin).');
  else if (stability < 5) pts += 2; else if (stability < 12) pts += 1; else reasons.push('Unstable error across rolling origins.');
  if (series.outlier.some(Boolean)) reasons.push('Historical outliers / dengue surges increase uncertainty.');
  if (trendShift > 25) reasons.push(`Recent 13-week demand shifted ${trendShift.toFixed(0)}% vs prior period (possible changing operations).`);
  if (series.observed.some(v => !v)) reasons.push('Missing weekly observations were interpolated for model fitting.');
  const level: Reliability = pts >= 9 ? 'High' : pts >= 5 ? 'Medium' : 'Low';
  if (!reasons.length) reasons.push('Adequate coverage, low error, low bias and stable rolling-origin performance.');
  return { level, reasons };
}

export async function runPipeline(
  clean: CleanData,
  settings: Settings,
  builder: SeriesBuilder,
  scenarioConfig: ScenarioConfig = DEFAULT_SCENARIO,
  onProgress?: (pct: number, label: string) => void,
): Promise<Pipeline> {
  const segments = buildSegments(clean, builder, settings);
  const fw = futureWeeks(builder(ALL_FILTERS, 'opd'), settings.horizon);
  const enabled = MODEL_NAMES.filter(m => settings.enabledModels[m]);
  const backtests: BacktestResult[] = [];
  const forecasts: ForecastRow[] = [];
  const modelFits: Record<string, ModelResult[]> = {};
  const selections: ModelSelection[] = [];

  onProgress?.(4, `Prepared ${segments.length} eligible segments`);
  await tick();

  for (let si = 0; si < segments.length; si++) {
    const seg = segments[si];
    const y = fillMissing(seg.series).values;
    const ctx: ModelContext = {
      weeks: seg.series.weeks, futureWeeks: fw, holidays: settings.holidays,
      hospital: seg.hospital, service: seg.service, enabled,
    };
    const bt = backtestSegment(seg.series, ctx, settings.origins, settings.horizon, seg.key, seg.label);
    backtests.push(...bt);
    const fits = runAllModels(y, settings.horizon, { ...ctx, fast: false });
    modelFits[seg.key] = fits;

    const eligible = bt.filter(b => b.eligible).sort((a, b) => a.score - b.score);
    const best = eligible[0];
    const naive = bt.find(b => b.modelName === 'Seasonal Naive');
    const selected: ModelName = best?.modelName ?? 'Seasonal Naive';
    const fit = fits.find(f => f.name === selected) ?? fits[0];
    const foldResiduals = best ? best.folds.map(f => f.actual - f.forecast) : [];
    const residuals = foldResiduals.length >= 8 ? foldResiduals : fit.residuals;
    const intervals = predictionIntervals(fit.forecast, residuals);
    const rel = classifyReliability(seg.series, best, intervals.width, seg.volume, y);
    const observedRatio = seg.series.observed.reduce((a, v) => a + (v ? 1 : 0), 0) / seg.series.weeks.length;
    const histStart = Math.max(0, seg.series.weeks.length - 52);
    const metricLabel = METRICS.find(m => m.key === seg.metric)!.label;

    for (let i = 0; i < settings.horizon; i++) {
      const f = clampMin0(fit.forecast[i] ?? 0);
      forecasts.push({
        forecast_week: isoDay(fw[i]),
        hospital_id: seg.hospital < 0 ? 'ALL' : HOSPITALS[seg.hospital].id,
        service_type: metricLabel,
        department: seg.department < 0 ? 'All Departments' : DEPARTMENTS[seg.department],
        diagnosis_group: seg.diagnosis < 0 ? 'All Diagnoses' : DIAGNOSIS_GROUPS[seg.diagnosis].name,
        metric: seg.metric,
        forecast_value: Math.round(f * 100) / 100,
        lower_80: Math.round(intervals.lower80[i] * 100) / 100,
        upper_80: Math.round(intervals.upper80[i] * 100) / 100,
        lower_95: Math.round(intervals.lower95[i] * 100) / 100,
        upper_95: Math.round(intervals.upper95[i] * 100) / 100,
        model_name: selected,
        scenario_name: 'Baseline',
        segmentKey: seg.key,
        level: seg.level,
        forecast_reliability: rel.level,
        reliability_reasons: rel.reasons,
        history: y.slice(histStart),
        historyWeeks: seg.series.weeks.slice(histStart),
        intervalWidth: intervals.width,
        observedRatio,
      });
    }
    selections.push({
      segmentKey: seg.key, segmentLabel: seg.label, metric: seg.metric, selected,
      wape: best?.wape ?? NaN, mape: best?.mape ?? NaN, bias: best?.bias ?? NaN,
      naiveWape: naive?.wape ?? NaN,
      beatsNaive: Number.isFinite(best?.wape) && Number.isFinite(naive?.wape) ? best!.wape < naive!.wape : false,
      reliability: rel.level, reasons: rel.reasons, eligible: !!best,
    });
    if (si % 2 === 0 || si === segments.length - 1) {
      onProgress?.(5 + Math.round(((si + 1) / segments.length) * 88), `Backtesting & forecasting ${seg.label}`);
      await tick();
    }
  }

  const eligibleSegments = selections.filter(s => s.eligible);
  const beatNaive = eligibleSegments.filter(s => s.beatsNaive).length;
  const mapeBelow15 = eligibleSegments.filter(s => Number.isFinite(s.mape) && s.mape < 15).length;
  const wapes = eligibleSegments.map(s => s.wape).filter(Number.isFinite);
  const biases = eligibleSegments.map(s => s.bias).filter(Number.isFinite);
  const meanWape = wapes.length ? mean(wapes) : 25;
  const targetStatus = {
    eligibleSegments: eligibleSegments.length,
    beatNaive,
    beatNaivePct: eligibleSegments.length ? (beatNaive / eligibleSegments.length) * 100 : 0,
    targetMet: eligibleSegments.length ? beatNaive / eligibleSegments.length >= 0.7 : false,
    mapeBelow15,
    mapeTargetMet: eligibleSegments.length ? mapeBelow15 / eligibleSegments.length >= 0.7 : false,
    meanBias: biases.length ? mean(biases) : NaN,
    totalFolds: backtests.reduce((a, b) => a + b.folds.length, 0),
    exclusions: backtests.reduce((a, b) => a + b.mapeExclusions, 0),
  };

  onProgress?.(95, 'Reconciling hierarchy and building plans');
  const reconciliation = reconcile(forecasts, settings.reconcileMethod, meanWape).rows;
  const planning = buildPlanning(forecasts, settings);
  const scenarioImpacts = applyScenario(forecasts, scenarioConfig, settings).impacts;
  onProgress?.(100, 'Pipeline complete');
  await tick();

  return {
    ranAt: Date.now(), segments, backtests, forecasts, modelFits, selections,
    reconciliation, planning, scenarioImpacts, targetStatus, futureWeeks: fw,
  };
}

export function modelComparisonRows(selections: ModelSelection[], backtests: BacktestResult[]): Record<string, unknown>[] {
  return selections.map(s => {
    const all = backtests.filter(b => b.segmentKey === s.segmentKey);
    const bestOf = (field: 'wape' | 'mape' | 'bias') => {
      const vals = all.map(b => b[field]).filter(Number.isFinite) as number[];
      return vals.length ? Math.min(...vals.map(v => Math.abs(v))) : NaN;
    };
    return {
      segment: s.segmentLabel, metric: s.metric, selected_model: s.selected,
      eligible: s.eligible ? 'yes' : 'no', selected_wape_pct: Number.isFinite(s.wape) ? +s.wape.toFixed(3) : '',
      selected_mape_pct: Number.isFinite(s.mape) ? +s.mape.toFixed(3) : '',
      selected_bias_pct: Number.isFinite(s.bias) ? +s.bias.toFixed(3) : '',
      seasonal_naive_wape_pct: Number.isFinite(s.naiveWape) ? +s.naiveWape.toFixed(3) : '',
      beats_seasonal_naive: s.beatsNaive ? 'yes' : 'no',
      best_wape_any_model: Number.isFinite(bestOf('wape')) ? +bestOf('wape').toFixed(3) : '',
      reliability: s.reliability, reasons: s.reasons.join(' | '),
    };
  });
}

export function qualityWeeklyCSV(series: WeeklySeries): Record<string, unknown>[] {
  return series.weeks.map((w, i) => ({
    week_start: isoDay(w), week_end: isoDay(w + 6), metric: series.metric,
    value: Math.round(series.values[i] * 100) / 100,
    observed: series.observed[i] ? 'yes' : 'no',
    outlier: series.outlier[i] ? 'yes' : 'no',
    holidays: series.holidays[i] || '',
  }));
}

export function createBuilder(clean: CleanData, settings: Settings): SeriesBuilder {
  return createSeriesBuilder(clean, settings.holidays, []);
}
