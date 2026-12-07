import type { WeeklySeries } from './types';
import { fillMissing } from './aggregation';
import { mean } from './utils';

function loess(y: number[], span = 0.35): number[] {
  const n = y.length;
  const out = new Array<number>(n).fill(0);
  const bw = Math.max(4, Math.floor(span * n));
  for (let i = 0; i < n; i++) {
    const dists: { d: number; j: number }[] = [];
    for (let j = 0; j < n; j++) dists.push({ d: Math.abs(i - j), j });
    dists.sort((a, b) => a.d - b.d);
    const h = Math.max(1, dists[Math.min(n - 1, bw)].d);
    let sW = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const { d, j } of dists.slice(0, bw)) {
      const u = d / h;
      if (u >= 1) continue;
      const w = (1 - u ** 3) ** 3;
      sW += w; sx += w * j; sy += w * y[j]; sxx += w * j * j; sxy += w * j * y[j];
    }
    const denom = sW * sxx - sx * sx;
    const b = Math.abs(denom) < 1e-9 ? 0 : (sW * sxy - sx * sy) / denom;
    const a = sW ? (sy - b * sx) / sW : y[i];
    out[i] = a + b * i;
  }
  return out;
}

export interface Decomposition {
  weeks: number[];
  observed: number[];
  trend: number[];
  seasonal: number[];
  residual: number[];
  seasonalIndices: number[];
  variance: { trend: number; seasonal: number; residual: number };
  period: number;
}

/** STL-style additive decomposition: centred moving average trend, LOESS refinement,
 *  week-of-year seasonal indices (zero-mean), and residuals. */
export function decompose(series: WeeklySeries, period = 52): Decomposition {
  const { values } = fillMissing(series);
  const n = values.length;
  const p = n >= period * 2 ? period : n >= 26 ? 13 : 0;
  let trend: number[];
  if (p >= 13 && n > p + 2) {
    const half = Math.floor(p / 2);
    const raw = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - half), hi = Math.min(n - 1, i + half);
      let s = 0; for (let j = lo; j <= hi; j++) s += values[j];
      raw[i] = s / (hi - lo + 1);
    }
    trend = loess(raw, 0.3);
  } else {
    trend = loess(values, 0.5);
  }
  const detrended = values.map((v, i) => v - trend[i]);
  const seasonal = new Array<number>(n).fill(0);
  const seasonalIndices = new Array<number>(p || 1).fill(0);
  if (p > 0) {
    const buckets: number[][] = Array.from({ length: p }, () => []);
    for (let i = 0; i < n; i++) if (series.observed[i]) buckets[i % p].push(detrended[i]);
    for (let k = 0; k < p; k++) seasonalIndices[k] = buckets[k].length ? mean(buckets[k]) : 0;
    const adj = mean(seasonalIndices);
    for (let k = 0; k < p; k++) seasonalIndices[k] -= adj;
    for (let i = 0; i < n; i++) seasonal[i] = seasonalIndices[i % p];
  }
  const residual = values.map((v, i) => v - trend[i] - seasonal[i]);
  const varOf = (a: number[]) => { const m = mean(a); return mean(a.map(v => (v - m) ** 2)); };
  const tv = varOf(trend), sv = varOf(seasonal), rv = varOf(residual), tot = tv + sv + rv || 1;
  return {
    weeks: series.weeks, observed: values, trend, seasonal, residual, seasonalIndices,
    variance: { trend: (tv / tot) * 100, seasonal: (sv / tot) * 100, residual: (rv / tot) * 100 },
    period: p,
  };
}
