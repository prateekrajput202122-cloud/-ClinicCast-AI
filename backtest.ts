import { fillMissing } from './aggregation';
import { runAllModels, type ModelContext } from './models';
import type { BacktestFold, BacktestResult, Metric, ModelName, WeeklySeries } from './types';
import { isoDay, mean, std } from './utils';

export function backtestSegment(
  series: WeeklySeries,
  ctx: ModelContext,
  origins: number,
  horizon: number,
  segmentKey: string,
  segmentLabel: string,
): BacktestResult[] {
  const y = fillMissing(series).values;
  const n = y.length;
  const minTrain = n >= 80 ? 52 : 30;
  const byModel = new Map<ModelName, BacktestFold[]>();
  const foldWapes = new Map<ModelName, number[]>();
  let usedOrigins = 0;

  for (let k = 0; k < origins; k++) {
    const o = n - horizon * (k + 1);
    if (o < minTrain || o + horizon > n) continue;
    usedOrigins++;
    const train = y.slice(0, o);
    const trainCtx: ModelContext = {
      ...ctx,
      weeks: ctx.weeks.slice(0, o),
      futureWeeks: ctx.weeks.slice(o, o + horizon),
      fast: true,
    };
    const models = runAllModels(train, horizon, trainCtx);
    for (const m of models) {
      const folds = byModel.get(m.name) ?? [];
      let absErr = 0, absActual = 0;
      for (let i = 0; i < horizon; i++) {
        const wi = o + i;
        if (!series.observed[wi]) continue; // missing weeks are never treated as zero demand
        const actual = y[wi];
        const forecast = m.forecast[i];
        if (!Number.isFinite(actual) || !Number.isFinite(forecast)) continue;
        const error = forecast - actual;
        folds.push({ origin: o, week: ctx.weeks[wi] ?? 0, actual, forecast, error });
        absErr += Math.abs(error);
        absActual += Math.abs(actual);
      }
      byModel.set(m.name, folds);
      const arr = foldWapes.get(m.name) ?? [];
      arr.push(absActual > 0 ? (absErr / absActual) * 100 : 0);
      foldWapes.set(m.name, arr);
    }
  }

  const results: BacktestResult[] = [];
  for (const [modelName, folds] of byModel) {
    const nonzero = folds.filter(f => f.actual !== 0);
    const exclusions = folds.length - nonzero.length;
    const absErrors = folds.map(f => Math.abs(f.error));
    const sumAbsActual = folds.reduce((a, f) => a + Math.abs(f.actual), 0);
    const sumActual = folds.reduce((a, f) => a + f.actual, 0);
    const sumForecast = folds.reduce((a, f) => a + f.forecast, 0);
    const mape = nonzero.length ? mean(nonzero.map(f => Math.abs(f.error) / Math.abs(f.actual))) * 100 : NaN;
    const wape = sumAbsActual > 0 ? (folds.reduce((a, f) => a + Math.abs(f.error), 0) / sumAbsActual) * 100 : NaN;
    const mae = mean(absErrors);
    const rmse = Math.sqrt(mean(folds.map(f => f.error ** 2)));
    const bias = sumActual !== 0 ? ((sumForecast - sumActual) / sumActual) * 100 : NaN;
    const stability = std(foldWapes.get(modelName) ?? []);
    const eligible = usedOrigins >= 2 && folds.length >= Math.ceil(horizon * 0.7) && sumAbsActual > 0;
    const score = Number.isFinite(wape)
      ? wape + 0.15 * Math.abs(Number.isFinite(bias) ? bias : 0) + 0.25 * stability
      : Number.POSITIVE_INFINITY;
    results.push({
      segmentKey, segmentLabel, metric: series.metric, modelName, folds,
      mape, wape, mae, rmse, bias, stability, mapeExclusions: exclusions, score, eligible,
      reason: eligible ? '' : `Insufficient rolling origins (${usedOrigins}) or observed holdout weeks (${folds.length}).`,
    });
  }
  return results;
}

export function backtestRows(results: BacktestResult[]): Record<string, unknown>[] {
  return results.map(r => ({
    segment_key: r.segmentKey, segment: r.segmentLabel, metric: r.metric, model: r.modelName,
    origins_used: new Set(r.folds.map(f => f.origin)).size,
    holdout_weeks: r.folds.length, mape_pct: Number.isFinite(r.mape) ? +r.mape.toFixed(3) : '',
    wape_pct: Number.isFinite(r.wape) ? +r.wape.toFixed(3) : '',
    mae: +r.mae.toFixed(3), rmse: +r.rmse.toFixed(3),
    bias_pct: Number.isFinite(r.bias) ? +r.bias.toFixed(3) : '',
    stability_sd: +r.stability.toFixed(3),
    mape_zero_actual_exclusions: r.mapeExclusions,
    selection_score: Number.isFinite(r.score) ? +r.score.toFixed(3) : '',
    eligible: r.eligible ? 'yes' : 'no', reason: r.reason,
  }));
}

export function foldRows(results: BacktestResult[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const r of results) for (const f of r.folds) {
    out.push({
      segment: r.segmentLabel, metric: r.metric, model: r.modelName,
      origin_week: isoDay(f.origin), forecast_week: isoDay(f.week),
      actual: +f.actual.toFixed(2), forecast: +f.forecast.toFixed(2), error: +f.error.toFixed(2),
    });
  }
  return out;
}

export type { Metric };
