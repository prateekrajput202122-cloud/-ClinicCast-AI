import { DEPARTMENTS, DIAGNOSIS_GROUPS, HOSPITALS, LAB_TESTS, SERVICES } from './constants';
import type { CleanData, Filters, Holiday, Metric, WeeklySeries } from './types';
import { isoDay, iqrBounds, mondayOf, monthKey, NA_DAY, parseDay, quantile, weekIndex } from './utils';

export const ALL_FILTERS: Filters = { hospital: -1, department: -1, diagnosis: -1, service: -1 };

export function holidayWeekMap(holidays: Holiday[]): Map<number, string[]> {
  const m = new Map<number, string[]>();
  for (const h of holidays) {
    const d = parseDay(h.date);
    if (d === NA_DAY) continue;
    const w = mondayOf(d);
    const arr = m.get(w) ?? [];
    arr.push(h.name);
    m.set(w, arr);
  }
  return m;
}

export function dataWeekBounds(clean: CleanData): { start: number; end: number; weeks: number[] } {
  let min = Number.MAX_SAFE_INTEGER, max = Number.MIN_SAFE_INTEGER;
  for (let i = 0; i < clean.n; i++) {
    if (!clean.usable[i] || clean.visitDay[i] === NA_DAY) continue;
    const w = mondayOf(clean.visitDay[i]);
    if (w < min) min = w;
    if (w > max) max = w;
  }
  if (min > max) { min = mondayOf(parseDay('2023-01-02')); max = min + 51 * 7; }
  const weeks: number[] = [];
  for (let w = min; w <= max; w += 7) weeks.push(w);
  return { start: min, end: max, weeks };
}

export interface SeriesBuilder {
  (filters: Filters, metric: Metric, label?: string): WeeklySeries;
  bounds: { start: number; end: number; weeks: number[] };
  cacheSize: number;
}

export function createSeriesBuilder(clean: CleanData, holidays: Holiday[], surgeWeeks: number[] = []): SeriesBuilder {
  const bounds = dataWeekBounds(clean);
  const weeks = bounds.weeks;
  const weekPos = new Map<number, number>();
  weeks.forEach((w, i) => weekPos.set(w, i));
  const hMap = holidayWeekMap(holidays);
  const surgeSet = new Set(surgeWeeks);
  const cache = new Map<string, WeeklySeries>();

  const fn = ((filters: Filters, metric: Metric, label = 'Series'): WeeklySeries => {
    const key = `${filters.hospital}|${filters.department}|${filters.diagnosis}|${filters.service}|${metric}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const values = new Array<number>(weeks.length).fill(0);
    const presence = new Uint8Array(weeks.length);
    for (let i = 0; i < clean.n; i++) {
      if (!clean.usable[i] || clean.visitDay[i] === NA_DAY) continue;
      if (filters.hospital >= 0 && clean.hospital[i] !== filters.hospital) continue;
      if (filters.department >= 0 && clean.department[i] !== filters.department) continue;
      if (filters.diagnosis >= 0 && clean.diagnosisGroup[i] !== filters.diagnosis) continue;
      if (filters.service >= 0 && clean.service[i] !== filters.service) continue;
      const w = weekPos.get(mondayOf(clean.visitDay[i]));
      if (w === undefined) continue;
      presence[w] = 1;
      switch (metric) {
        case 'opd': if (clean.service[i] === 0) values[w] += 1; break;
        case 'admissions': if (clean.service[i] === 2 || clean.admissionDay[i] !== NA_DAY) values[w] += 1; break;
        case 'lab': if (clean.labTest[i] >= 0) values[w] += 1; break;
        case 'billing': { const b = clean.billing[i]; if (Number.isFinite(b) && b >= 0) values[w] += b; break; }
      }
    }
    const observed = Array.from(presence, v => v === 1);
    const observedValues = values.filter((_, i) => observed[i]);
    const b = iqrBounds(observedValues.length ? observedValues : [0], 2.5);
    const outlier = values.map((v, i) => !surgeSet.has(weeks[i]) && observed[i] && (v < b.lo || v > b.hi));
    const series: WeeklySeries = {
      weeks, values, observed, outlier,
      holidays: weeks.map(w => (hMap.get(w) ?? []).join(', ')),
      metric, label, total: values.reduce((a, c) => a + c, 0),
    };
    cache.set(key, series);
    return series;
  }) as SeriesBuilder;
  Object.defineProperty(fn, 'bounds', { value: bounds, enumerable: true });
  Object.defineProperty(fn, 'cacheSize', { get: () => cache.size, enumerable: true });
  return fn;
}

export function fillMissing(series: WeeklySeries): { values: number[]; imputed: number[] } {
  const v = [...series.values];
  const imputed: number[] = [];
  for (let i = 0; i < v.length; i++) {
    if (series.observed[i]) continue;
    let left = i - 1, right = i + 1;
    while (left >= 0 && !series.observed[left]) left--;
    while (right < v.length && !series.observed[right]) right++;
    const lv = left >= 0 ? v[left] : (right < v.length ? v[right] : 0);
    const rv = right < v.length ? v[right] : lv;
    const span = right - left;
    v[i] = span > 0 ? lv + ((rv - lv) * (i - left)) / span : lv;
    imputed.push(i);
  }
  return { values: v, imputed };
}

export function futureWeeks(series: WeeklySeries, horizon: number): number[] {
  const last = series.weeks[series.weeks.length - 1] ?? mondayOf(parseDay('2026-11-23'));
  return Array.from({ length: horizon }, (_, i) => last + 7 * (i + 1));
}

export function monthlySeries(series: WeeklySeries): { labels: string[]; values: number[] } {
  const map = new Map<string, number>();
  for (let i = 0; i < series.weeks.length; i++) {
    if (!series.observed[i]) continue;
    const k = monthKey(series.weeks[i]);
    map.set(k, (map.get(k) ?? 0) + series.values[i]);
  }
  const labels = [...map.keys()].sort();
  return { labels, values: labels.map(k => map.get(k) ?? 0) };
}

export function dimensionBreakdown(clean: CleanData, dim: 'hospital' | 'department' | 'diagnosis' | 'service' | 'lab' | 'gender'): { labels: string[]; values: number[] } {
  const sizes: Record<string, number> = { hospital: HOSPITALS.length, department: DEPARTMENTS.length, diagnosis: DIAGNOSIS_GROUPS.length, service: SERVICES.length, lab: LAB_TESTS.length, gender: 4 };
  const labels: Record<string, string[]> = {
    hospital: HOSPITALS.map(h => h.short), department: DEPARTMENTS,
    diagnosis: DIAGNOSIS_GROUPS.map(g => g.name), service: SERVICES, lab: LAB_TESTS, gender: ['Female', 'Male', 'Other', 'Unknown'],
  };
  const values = new Array<number>(sizes[dim]).fill(0);
  for (let i = 0; i < clean.n; i++) {
    if (!clean.usable[i]) continue;
    let k = -1;
    switch (dim) {
      case 'hospital': k = clean.hospital[i]; break;
      case 'department': k = clean.department[i]; break;
      case 'diagnosis': k = clean.diagnosisGroup[i]; break;
      case 'service': k = clean.service[i]; break;
      case 'lab': k = clean.labTest[i]; break;
      case 'gender': k = clean.gender[i]; break;
    }
    if (k >= 0 && k < values.length) values[k]++;
  }
  return { labels: labels[dim], values };
}

export function hospitalMetricComparison(builder: SeriesBuilder, metric: Metric): { labels: string[]; values: number[] } {
  return {
    labels: HOSPITALS.map(h => h.short),
    values: HOSPITALS.map((_, i) => builder({ ...ALL_FILTERS, hospital: i }, metric).total),
  };
}

export function dengueWeekly(builder: SeriesBuilder): WeeklySeries {
  return builder({ ...ALL_FILTERS, diagnosis: 0 }, 'opd', 'Dengue OPD');
}

export function opdVsAdmissions(builder: SeriesBuilder): { weeks: number[]; opd: number[]; admissions: number[] } {
  const o = builder(ALL_FILTERS, 'opd'), a = builder(ALL_FILTERS, 'admissions');
  return { weeks: o.weeks, opd: o.values, admissions: a.values };
}

export function weeklyTable(series: WeeklySeries): Record<string, unknown>[] {
  return series.weeks.map((w, i) => ({
    week_start: isoDay(w), week_end: isoDay(w + 6),
    value: Math.round(series.values[i] * 100) / 100,
    observed: series.observed[i] ? 'yes' : 'no',
    outlier: series.outlier[i] ? 'yes' : 'no',
    holidays: series.holidays[i] || '',
  }));
}

export function seriesStats(series: WeeklySeries): { mean: number; median: number; min: number; max: number; q95: number; cv: number; observed: number; missing: number; trendPct: number } {
  const v = series.values.filter((_, i) => series.observed[i]);
  if (!v.length) return { mean: 0, median: 0, min: 0, max: 0, q95: 0, cv: 0, observed: 0, missing: series.weeks.length, trendPct: 0 };
  const m = v.reduce((a, c) => a + c, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, c) => a + (c - m) ** 2, 0) / v.length);
  const last = v.slice(-13), prev = v.slice(-26, -13);
  const lm = last.length ? last.reduce((a, c) => a + c, 0) / last.length : m;
  const pm = prev.length ? prev.reduce((a, c) => a + c, 0) / prev.length : m;
  return {
    mean: m, median: quantile(v, 0.5), min: Math.min(...v), max: Math.max(...v), q95: quantile(v, 0.95),
    cv: m ? (sd / m) * 100 : 0, observed: v.length, missing: series.weeks.length - v.length,
    trendPct: pm ? ((lm - pm) / pm) * 100 : 0,
  };
}
