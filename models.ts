import { MODEL_NAMES } from './constants';
import { holidayWeekMap } from './aggregation';
import type { Holiday, ModelName, ModelResult } from './types';
import { clampMin0, dateFromDay, mean, mondayOf, mulberry32, quantile, ridgeFit, std } from './utils';

export interface ModelContext {
  weeks: number[];
  futureWeeks: number[];
  holidays: Holiday[];
  hospital: number;
  service: number;
  enabled: ModelName[];
  fast?: boolean;
}

function holidayFlags(weeks: number[], holidays: Holiday[]): number[] {
  const m = holidayWeekMap(holidays);
  return weeks.map(w => (m.has(mondayOf(w)) ? 1 : 0));
}

function ljungBox(res: number[], lags = 8): number {
  const n = res.length;
  if (n < lags + 2) return 0;
  const m = mean(res);
  const d = res.map(v => v - m);
  const denom = d.reduce((a, c) => a + c * c, 0) || 1;
  let q = 0;
  for (let k = 1; k <= lags; k++) {
    let num = 0;
    for (let t = k; t < n; t++) num += d[t] * d[t - k];
    const rk = num / denom;
    q += (rk * rk) / (n - k);
  }
  return n * (n + 2) * q;
}

function dampedTrend(y: number[], h: number): number[] {
  const n = y.length;
  const tail = y.slice(-Math.min(13, n));
  const base = mean(tail);
  const slope = n >= 26 ? (mean(y.slice(-13)) - mean(y.slice(-26, -13))) / 13 : 0;
  const phi = 0.9;
  return Array.from({ length: h }, (_, i) => {
    let damp = 0; for (let k = 1; k <= i + 1; k++) damp += phi ** k;
    return clampMin0(base + slope * damp);
  });
}

// ---------------------------------------------------------------- 1. Seasonal Naive
export function seasonalNaive(y: number[], h: number): ModelResult {
  const n = y.length, S = 52;
  let forecast: number[];
  let fallback: string | undefined;
  if (n >= S) {
    forecast = Array.from({ length: h }, (_, i) => y[n - S + (i % S)] ?? mean(y.slice(-8)));
  } else {
    fallback = `Only ${n} weeks of history: 52-week lag unavailable, trailing 8-week mean used.`;
    forecast = Array.from({ length: h }, () => mean(y.slice(-Math.min(8, n))));
  }
  const residuals = n > S ? y.slice(S).map((v, i) => v - y[i]) : y.slice(1).map((v, i) => v - y[i]);
  const fitted = y.map((v, i) => (i >= S ? y[i - S] : v));
  return {
    name: 'Seasonal Naive', fitted, forecast, residuals,
    diagnostics: { lag: S, history_weeks: n, residual_sd: std(residuals), fallback: fallback ?? 'none' },
    fallback,
  };
}

// ---------------------------------------------------------------- 2. SARIMA (OLS seasonal ARIMA approximation)
export function sarima(y: number[], h: number, S = 52): ModelResult {
  const n = y.length;
  if (n < 60) {
    const f = dampedTrend(y, h);
    return {
      name: 'SARIMA', fitted: y.slice(), forecast: f, residuals: y.slice(1).map((v, i) => v - y[i]),
      diagnostics: { aic: 0, order: 'fallback', differencing: 0, residual_sd: std(y) },
      fallback: `Insufficient history (${n} weeks < 60): damped trend fallback used.`, 
    };
  }
  const D = n >= S + 12 ? 1 : 0;
  const d = D ? y.slice(S).map((v, i) => v - y[i]) : [...y];
  const candidates: { p: number; P: number; lags: number[] }[] = [
    { p: 1, P: 0, lags: [1] }, { p: 2, P: 0, lags: [1, 2] },
  ];
  if (D && d.length > S + 4) {
    candidates.push({ p: 1, P: 1, lags: [1, S] });
    if (d.length > 2 * S + 4) candidates.push({ p: 2, P: 1, lags: [1, 2, S, 2 * S] });
  }
  let best: { beta: number[]; lags: number[]; aic: number; sse: number; residuals: number[]; p: number; P: number; m: number } | null = null;
  for (const c of candidates) {
    const maxLag = Math.max(...c.lags);
    if (d.length <= maxLag + 12) continue;
    const X: number[][] = [], target: number[] = [];
    for (let t = maxLag; t < d.length; t++) {
      X.push([1, ...c.lags.map(l => d[t - l])]);
      target.push(d[t]);
    }
    const beta = ridgeFit(X, target, 1e-3);
    const pred = X.map(row => row.reduce((a, v, k) => a + v * beta[k], 0));
    const residuals = target.map((v, i) => v - pred[i]);
    const sse = residuals.reduce((a, c) => a + c * c, 0);
    const m = target.length, k = beta.length;
    const aic = m * Math.log(Math.max(1e-9, sse / m)) + 2 * k;
    if (!best || aic < best.aic) best = { beta, lags: c.lags, aic, sse, residuals, p: c.p, P: c.P, m };
  }
  if (!best) {
    const f = dampedTrend(y, h);
    return { name: 'SARIMA', fitted: y.slice(), forecast: f, residuals: [std(y)], diagnostics: { aic: 0 }, fallback: 'No valid SARIMA order; damped trend fallback.' };
  }
  const b = best;
  const work = [...d];
  const forecast: number[] = [];
  for (let i = 0; i < h; i++) {
    const row = [1, ...b.lags.map(l => work[work.length - l] ?? 0)];
    const next = row.reduce((a, v, k) => a + v * b.beta[k], 0);
    work.push(next);
    forecast.push(clampMin0(D ? next + (y[n + i - S] ?? y[n - 1]) : next));
  }
  const fitted = y.map((v, i) => (i < n - b.m ? v : v - (b.residuals[i - (n - b.m)] ?? 0)));
  return {
    name: 'SARIMA', fitted, forecast, residuals: b.residuals,
    diagnostics: {
      aic: Math.round(b.aic * 100) / 100, order: `(${b.p},${D ? 1 : 0},0)x(${b.P},${D},0)[${S}]`,
      differencing: D, residual_sd: std(b.residuals), residual_mean: mean(b.residuals),
      ljung_box_Q8: Math.round(ljungBox(b.residuals) * 100) / 100,
      training_rows: b.m,
    },
  };
}

// ---------------------------------------------------------------- 3. ETS (Holt-Winters)
export function ets(y: number[], h: number, fast = false): ModelResult {
  const n = y.length;
  const S = n >= 104 ? 52 : n >= 26 ? 13 : 0;
  const initLen = S || Math.min(13, n);
  const l0 = mean(y.slice(0, initLen));
  const t0 = S && n >= 2 * S ? (mean(y.slice(S, 2 * S)) - l0) / S : (y[n - 1] - y[0]) / Math.max(1, n - 1);
  const alphas = fast ? [0.2, 0.6] : [0.1, 0.3, 0.6, 0.9];
  const betas = fast ? [0, 0.1] : [0, 0.05, 0.2];
  const gammas = fast ? [0.1, 0.4] : [0.05, 0.2, 0.5];
  const phis = fast ? [1] : [0.95, 1];
  let best: { sse: number; alpha: number; beta: number; gamma: number; phi: number; level: number; trend: number; season: number[]; residuals: number[]; fitted: number[] } | null = null;
  for (const alpha of alphas) for (const beta of betas) for (const gamma of gammas) for (const phi of phis) {
    let level = l0, trend = t0;
    const season = S ? y.slice(0, S).map(v => v - l0) : [];
    const fitted = new Array<number>(n).fill(0);
    const residuals = new Array<number>(n).fill(0);
    let sse = 0;
    for (let t = 0; t < n; t++) {
      const st = S ? season[t % S] : 0;
      const f = level + phi * trend + st;
      fitted[t] = f;
      const err = y[t] - f;
      residuals[t] = err;
      if (t >= S) sse += err * err;
      const prev = level;
      level = alpha * (y[t] - st) + (1 - alpha) * (level + phi * trend);
      trend = beta * (level - prev) + (1 - beta) * phi * trend;
      if (S) season[t % S] = gamma * (y[t] - level) + (1 - gamma) * st;
    }
    const score = sse / Math.max(1, n - S);
    if (!best || score < best.sse) best = { sse: score, alpha, beta, gamma, phi, level, trend, season: [...season], residuals, fitted };
  }
  const b = best!;
  const forecast: number[] = [];
  let damp = 0;
  for (let i = 0; i < h; i++) {
    damp += b.phi ** (i + 1);
    const st = S ? b.season[(n + i) % S] : 0;
    forecast.push(clampMin0(b.level + damp * b.trend + st));
  }
  return {
    name: 'ETS', fitted: b.fitted, forecast, residuals: b.residuals.slice(S),
    diagnostics: {
      alpha: b.alpha, beta: b.beta, gamma: b.gamma, damping: b.phi,
      season_length: S, rmse: Math.sqrt(b.sse), residual_sd: std(b.residuals.slice(S)),
    },
  };
}

// ---------------------------------------------------------------- 4. Prophet-style Fourier regression
export function prophet(y: number[], h: number, ctx: ModelContext): ModelResult {
  const n = y.length;
  const allWeeks = [...ctx.weeks, ...ctx.futureWeeks];
  const hf = holidayFlags(allWeeks, ctx.holidays);
  const cps = [0.3, 0.6, 0.85];
  const design = (t: number): number[] => {
    const x = [1, t / Math.max(1, n)];
    for (const c of cps) x.push(Math.max(0, t / Math.max(1, n) - c));
    for (let k = 1; k <= 3; k++) {
      x.push(Math.sin((2 * Math.PI * k * t) / 52), Math.cos((2 * Math.PI * k * t) / 52));
    }
    x.push(hf[t] ?? 0);
    return x;
  };
  const X = Array.from({ length: n }, (_, t) => design(t));
  const beta = ridgeFit(X, y, 0.05);
  const fitted = X.map(row => row.reduce((a, v, k) => a + v * beta[k], 0));
  const residuals = y.map((v, i) => v - fitted[i]);
  const forecast = Array.from({ length: h }, (_, i) => {
    const row = design(n + i);
    return clampMin0(row.reduce((a, v, k) => a + v * beta[k], 0));
  });
  const m = mean(y);
  const ssTot = y.reduce((a, v) => a + (v - m) ** 2, 0) || 1;
  const ssRes = residuals.reduce((a, v) => a + v * v, 0);
  return {
    name: 'Prophet', fitted, forecast, residuals,
    diagnostics: {
      changepoints: cps.join(', '), fourier_terms: 3, holiday_weeks: hf.slice(0, n).reduce((a, v) => a + v, 0),
      r_squared: Math.max(0, 1 - ssRes / ssTot), trend_slope: beta[1], holiday_coefficient: beta[beta.length - 1],
      residual_sd: std(residuals),
    },
  };
}

// ---------------------------------------------------------------- 5. Machine Learning (GBDT / RF fallback)
interface TreeNode { value: number; gain: number; count: number; feature?: number; threshold?: number; left?: TreeNode; right?: TreeNode }

function buildTree(X: number[][], target: number[], idx: number[], depth: number, minLeaf: number, rnd: () => number, gains: number[], fast = false): TreeNode {
  const vals = idx.map(i => target[i]);
  const node: TreeNode = { value: mean(vals), gain: 0, count: idx.length };
  if (depth <= 0 || idx.length < minLeaf * 2) return node;
  const p = X[0]?.length ?? 0;
  const parentVar = std(vals) ** 2;
  let bestGain = -Infinity, bestF = -1, bestT = 0, bestLeft: number[] = [], bestRight: number[] = [];
  const features = Array.from({ length: p }, (_, i) => i).sort(() => rnd() - 0.5).slice(0, Math.max(3, Math.floor(p * (fast ? 0.6 : 0.8))));
  for (const f of features) {
    const uniq = [...new Set(idx.map(i => X[i][f]))].sort((a, b) => a - b);
    const maxCand = fast ? 6 : 10;
    const cand = uniq.length > maxCand ? Array.from({ length: maxCand }, (_, k) => uniq[Math.floor(((k + 1) / (maxCand + 1)) * uniq.length)]) : uniq.slice(0, -1);
    for (const t of cand) {
      const left: number[] = [], right: number[] = [];
      for (const i of idx) (X[i][f] <= t ? left : right).push(i);
      if (left.length < minLeaf || right.length < minLeaf) continue;
      const lv = mean(left.map(i => target[i])), rv = mean(right.map(i => target[i]));
      const gain = parentVar - (left.length / idx.length) * std(left.map(i => target[i])) ** 2 - (right.length / idx.length) * std(right.map(i => target[i])) ** 2;
      if (gain > bestGain && Number.isFinite(lv + rv)) { bestGain = gain; bestF = f; bestT = t; bestLeft = left; bestRight = right; }
    }
  }
  if (bestF < 0 || bestGain <= 0) return node;
  gains[bestF] += bestGain;
  node.gain = bestGain; node.feature = bestF; node.threshold = bestT;
  node.left = buildTree(X, target, bestLeft, depth - 1, minLeaf, rnd, gains, fast);
  node.right = buildTree(X, target, bestRight, depth - 1, minLeaf, rnd, gains, fast);
  return node;
}
function predictTree(node: TreeNode, x: number[]): number {
  if (node.feature === undefined || !node.left || !node.right) return node.value;
  return predictTree(x[node.feature] <= (node.threshold ?? 0) ? node.left : node.right, x);
}
interface GBModel { kind: 'gbdt' | 'rf'; base: number; trees: TreeNode[]; lr: number; names: string[]; gains: number[] }

function mlFeatures(work: number[], t: number, allWeeks: number[], hf: number[], lags: number[], hospital: number, service: number): number[] | null {
  const f: number[] = [];
  for (const l of lags) { if (t - l < 0) return null; f.push(work[t - l]); }
  for (const w of [4, 13]) {
    if (t - w < 0) return null;
    const s = work.slice(t - w, t);
    f.push(mean(s), std(s));
  }
  const day = allWeeks[t] ?? allWeeks[allWeeks.length - 1] + 7 * (t - allWeeks.length + 1);
  const d = dateFromDay(day);
  const month = d.getUTCMonth() + 1;
  const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1) / 86400000;
  const woy = Math.round((mondayOf(day) - jan1) / 7);
  f.push(Math.sin((2 * Math.PI * month) / 12), Math.cos((2 * Math.PI * month) / 12));
  f.push(Math.sin((2 * Math.PI * woy) / 52), Math.cos((2 * Math.PI * woy) / 52));
  f.push(hf[t] ?? 0, hospital < 0 ? 0 : hospital / 3, service < 0 ? 0 : service / 3);
  return f;
}

function trainGBDT(X: number[][], y: number[], names: string[], trees = 70, lr = 0.09, fast = false): GBModel {
  const rnd = mulberry32(20261207);
  const base = mean(y);
  const pred = new Array<number>(y.length).fill(base);
  const model: GBModel = { kind: 'gbdt', base, trees: [], lr, names, gains: new Array(names.length).fill(0) };
  const all = Array.from({ length: y.length }, (_, i) => i);
  for (let m = 0; m < trees; m++) {
    const residual = y.map((v, i) => v - pred[i]);
    const sample = all.filter(() => rnd() < 0.85);
    const use = sample.length > 20 ? sample : all;
    const tree = buildTree(X, residual, use, 2, 5, rnd, model.gains, fast);
    model.trees.push(tree);
    for (let i = 0; i < y.length; i++) pred[i] += lr * predictTree(tree, X[i]);
  }
  return model;
}
function trainRF(X: number[][], y: number[], names: string[]): GBModel {
  const rnd = mulberry32(77123);
  const gains = new Array(names.length).fill(0);
  const trees: TreeNode[] = [];
  for (let b = 0; b < 24; b++) {
    const idx = Array.from({ length: y.length }, () => Math.floor(rnd() * y.length));
    trees.push(buildTree(X, y, idx, 3, 3, rnd, gains, true));
  }
  return { kind: 'rf', base: 0, trees, lr: 1, names, gains };
}
function predictModel(model: GBModel, x: number[]): number {
  if (model.kind === 'rf') return mean(model.trees.map(t => predictTree(t, x)));
  return model.base + model.trees.reduce((a, t) => a + model.lr * predictTree(t, x), 0);
}

export function machineLearning(y: number[], h: number, ctx: ModelContext): ModelResult {
  const n = y.length;
  const allWeeks = [...ctx.weeks, ...ctx.futureWeeks];
  const hf = holidayFlags(allWeeks, ctx.holidays);
  const LAGS = [1, 2, 4, 8, 13, 26, 52].filter(l => n > l + 24);
  if (LAGS.length < 2) LAGS.push(1, 2);
  const maxLag = Math.max(...LAGS, 13);
  const names = [
    ...LAGS.map(l => `lag_${l}`), 'roll4_mean', 'roll4_std', 'roll13_mean', 'roll13_std',
    'month_sin', 'month_cos', 'week_sin', 'week_cos', 'holiday', 'hospital', 'service',
  ];
  const X: number[][] = [], target: number[] = [], positions: number[] = [];
  for (let t = maxLag; t < n; t++) {
    const f = mlFeatures(y, t, allWeeks, hf, LAGS, ctx.hospital, ctx.service);
    if (!f) continue;
    X.push(f); target.push(y[t]); positions.push(t);
  }
  let fallback: string | undefined;
  let model: GBModel;
  if (X.length < 30) {
    fallback = `Only ${X.length} training rows: Random Forest fallback used instead of gradient boosting.`;
    model = trainRF(X.length ? X : [[0]], target.length ? target : [0], names);
  } else {
    try { model = trainGBDT(X, target, names, ctx.fast ? 25 : 60, 0.09, !!ctx.fast); }
    catch { fallback = 'Gradient boosting failed; Random Forest fallback used.'; model = trainRF(X, target, names); }
  }
  // Chronological residual calibration: fit on the first 70% of rows, score the rest.
  const split = Math.max(20, Math.floor(X.length * 0.7));
  const calModel = X.length >= 40 ? (model.kind === 'gbdt' ? trainGBDT(X.slice(0, split), target.slice(0, split), names, ctx.fast ? 18 : 35, 0.09, true) : trainRF(X.slice(0, split), target.slice(0, split), names)) : model;
  const residuals: number[] = [];
  for (let i = split; i < X.length; i++) residuals.push(target[i] - predictModel(calModel, X[i]));
  if (residuals.length < 8) for (let i = 0; i < X.length; i++) residuals.push(target[i] - predictModel(model, X[i]));
  const fitted = y.map((v, i) => { const p = positions.indexOf(i); return p >= 0 ? predictModel(model, X[p]) : v; });
  const work = [...y];
  const forecast: number[] = [];
  for (let i = 0; i < h; i++) {
    const t = n + i;
    const f = mlFeatures(work, t, allWeeks, hf, LAGS, ctx.hospital, ctx.service);
    const v = f ? predictModel(model, f) : mean(work.slice(-8));
    const p = clampMin0(v);
    forecast.push(p); work.push(p);
  }
  const totalGain = model.gains.reduce((a, c) => a + c, 0) || 1;
  return {
    name: 'Machine Learning', fitted, forecast, residuals,
    diagnostics: {
      algorithm: model.kind === 'gbdt' ? 'Gradient Boosted Trees (70 trees, depth 2)' : 'Random Forest (24 trees, depth 4)',
      training_rows: X.length, features: names.length, lags: LAGS.join(','),
      calibration_rows: residuals.length, residual_sd: std(residuals),
      leakage_check: 'features use only t-1 and earlier values; recursive forecast appends predictions',
    },
    fallback,
    featureImportance: names.map((name, i) => ({ name, value: (model.gains[i] / totalGain) * 100 })).sort((a, b) => b.value - a.value).slice(0, 8),
  };
}

export function runAllModels(y: number[], h: number, ctx: ModelContext): ModelResult[] {
  const out: ModelResult[] = [];
  for (const name of MODEL_NAMES) {
    if (!ctx.enabled.includes(name)) continue;
    try {
      switch (name) {
        case 'Seasonal Naive': out.push(seasonalNaive(y, h)); break;
        case 'SARIMA': out.push(sarima(y, h)); break;
        case 'ETS': out.push(ets(y, h, ctx.fast)); break;
        case 'Prophet': out.push(prophet(y, h, ctx)); break;
        case 'Machine Learning': out.push(machineLearning(y, h, ctx)); break;
      }
    } catch (err) {
      const f = dampedTrend(y, h);
      out.push({
        name, fitted: y.slice(), forecast: f, residuals: [std(y)],
        diagnostics: { error: String(err) }, fallback: `Model failed (${String(err)}); damped trend fallback used.`,
      });
    }
  }
  return out;
}

export interface Intervals { lower80: number[]; upper80: number[]; lower95: number[]; upper95: number[]; width: number }

export function predictionIntervals(forecast: number[], residuals: number[]): Intervals {
  const r = residuals.filter(Number.isFinite);
  const scale = r.length >= 8 ? 1 : 0;
  const q10 = scale ? quantile(r, 0.10) : -0.10 * mean(forecast);
  const q90 = scale ? quantile(r, 0.90) : 0.10 * mean(forecast);
  const q025 = scale ? quantile(r, 0.025) : -0.20 * mean(forecast);
  const q975 = scale ? quantile(r, 0.975) : 0.20 * mean(forecast);
  const l80: number[] = [], u80: number[] = [], l95: number[] = [], u95: number[] = [];
  for (let i = 0; i < forecast.length; i++) {
    const infl = Math.sqrt(1 + (i + 1) / 8);
    const f = forecast[i];
    const a = clampMin0(f + q10 * infl), b = Math.max(a, f + q90 * infl);
    const c = clampMin0(f + q025 * infl), d = Math.max(c, f + q975 * infl);
    l80.push(a); u80.push(b); l95.push(Math.min(c, a)); u95.push(Math.max(d, b));
  }
  const width = mean(u95.map((v, i) => (l95[i] + v > 0 ? (v - l95[i]) / Math.max(1e-9, forecast[i]) : 0)));
  return { lower80: l80, upper80: u80, lower95: l95, upper95: u95, width };
}
