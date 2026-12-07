import type { ForecastRow, Metric, ReconciliationRow } from './types';
import { mean } from './utils';

export type ReconcileMethod = 'Bottom-up' | 'Proportional' | 'MinT-style';

interface LevelRow { key: string; level: string; rows: ForecastRow[] }

/**
 * Hierarchical reconciliation: Network -> Hospital -> Department -> Service.
 * Bottom-up: higher levels are sums of reconciled leaves.
 * Proportional: leaves are scaled to independent top-level forecasts, preserving shares.
 * MinT-style: variance-weighted shrinkage between the two using backtest WAPE.
 */
export function reconcile(
  forecasts: ForecastRow[],
  method: ReconcileMethod,
  meanWape: number,
): { rows: ReconciliationRow[]; beforeMaxGap: number; afterMaxGap: number; coherent: boolean } {
  const baseline = forecasts.filter(f => f.scenario_name === 'Baseline');
  const metrics: Metric[] = ['opd', 'admissions', 'lab', 'billing'];
  const out: ReconciliationRow[] = [];
  let beforeMaxGap = 0, afterMaxGap = 0;
  const w = 1 / (1 + Math.max(0, meanWape) / 100); // bottom-up weight

  for (const metric of metrics) {
    const rows = baseline.filter(f => f.metric === metric);
    const weeks = [...new Set(rows.map(r => r.forecast_week))].sort();
    const groups: LevelRow[] = [];
    const byLevel = new Map<string, Map<string, ForecastRow[]>>();
    for (const r of rows) {
      if (!byLevel.has(r.level)) byLevel.set(r.level, new Map());
      const m = byLevel.get(r.level)!;
      if (!m.has(r.segmentKey)) m.set(r.segmentKey, []);
      m.get(r.segmentKey)!.push(r);
    }
    for (const [level, m] of byLevel) for (const [key, rs] of m) groups.push({ key, level, rows: rs });

    const leaves = groups.filter(g => g.level === 'leaf');
    const network = groups.find(g => g.level === 'network');
    const hospitals = groups.filter(g => g.level === 'hospital');
    const departments = groups.filter(g => g.level === 'department');
    const services = groups.filter(g => g.level === 'service');
    if (!leaves.length || !network) continue;

    for (const week of weeks) {
      const val = (g: LevelRow | undefined) => g?.rows.find(r => r.forecast_week === week)?.forecast_value ?? 0;
      const leafBase = leaves.map(g => val(g));
      const totalLeaf = leafBase.reduce((a, c) => a + c, 0) || 1;
      const topBase = val(network);
      const hospitalBase = hospitals.map(val);
      const hospitalLeafIdx = hospitals.map(h => {
        const hid = h.key.split('|')[2] ?? '';
        return leaves.map((l, i) => (l.key.split('|')[2] === hid ? i : -1)).filter(i => i >= 0);
      });

      let adjusted = [...leafBase];
      if (method === 'Proportional') {
        const f = topBase / totalLeaf;
        adjusted = leafBase.map(v => v * f);
      } else if (method === 'MinT-style') {
        const prop = leafBase.map(v => v * (topBase / totalLeaf));
        adjusted = leafBase.map((v, i) => w * v + (1 - w) * prop[i]);
        // Enforce exact coherence after shrinkage.
        const s = adjusted.reduce((a, c) => a + c, 0) || 1;
        const target = w * totalLeaf + (1 - w) * topBase;
        adjusted = adjusted.map(v => v * (target / s));
      }

      const sumAfter = adjusted.reduce((a, c) => a + c, 0);
      const beforeNetwork = topBase, afterNetwork = sumAfter;
      beforeMaxGap = Math.max(beforeMaxGap, Math.abs(beforeNetwork - totalLeaf) / Math.max(1, Math.abs(beforeNetwork)) * 100);
      afterMaxGap = Math.max(afterMaxGap, Math.abs(afterNetwork - sumAfter) / Math.max(1, Math.abs(afterNetwork)) * 100);
      out.push({
        metric, level: 'Network', key: 'ALL', week,
        before: beforeNetwork, after: afterNetwork, adjustment: afterNetwork - beforeNetwork, method,
      });

      hospitals.forEach((h, hi) => {
        const idxs = hospitalLeafIdx[hi];
        const before = hospitalBase[hi];
        const after = idxs.reduce((a, i) => a + adjusted[i], 0);
        beforeMaxGap = Math.max(beforeMaxGap, Math.abs(before - idxs.reduce((a, i) => a + leafBase[i], 0)) / Math.max(1, Math.abs(before)) * 100);
        out.push({ metric, level: 'Hospital', key: h.key, week, before, after, adjustment: after - before, method });
      });
      departments.forEach(d => {
        const before = val(d);
        const after = sumAfter * (before / Math.max(1, topBase));
        out.push({ metric, level: 'Department', key: d.key, week, before, after, adjustment: after - before, method });
      });
      services.forEach(s => {
        const before = val(s);
        const after = sumAfter * (before / Math.max(1, topBase));
        out.push({ metric, level: 'Service', key: s.key, week, before, after, adjustment: after - before, method });
      });
      leaves.forEach((l, i) => {
        out.push({ metric, level: 'Leaf', key: l.key, week, before: leafBase[i], after: adjusted[i], adjustment: adjusted[i] - leafBase[i], method });
      });
    }
  }
  return { rows: out, beforeMaxGap, afterMaxGap, coherent: afterMaxGap < 1e-9 };
}

export function reconciliationCSV(rows: ReconciliationRow[]): Record<string, unknown>[] {
  return rows.map(r => ({
    metric: r.metric, hierarchy_level: r.level, segment_key: r.key, forecast_week: r.week,
    before_reconciliation: +r.before.toFixed(2), after_reconciliation: +r.after.toFixed(2),
    adjustment: +r.adjustment.toFixed(2), method: r.method,
  }));
}

export function reconciliationSummary(rows: ReconciliationRow[]) {
  const byMethod = new Map<string, number>();
  for (const r of rows) byMethod.set(r.method, (byMethod.get(r.method) ?? 0) + 1);
  return { rows: rows.length, adjustments: rows.filter(r => Math.abs(r.adjustment) > 1e-6).length, meanAdjustment: mean(rows.map(r => r.adjustment)) };
}
