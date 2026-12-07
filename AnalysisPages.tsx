import { useMemo, useState } from 'react';
import { CalendarDays, Download, Plus, Trash2 } from 'lucide-react';
import { BarChart, DonutChart, LineChart } from '../components/Charts';
import { Badge, Button, Card, EmptyState, Note, SectionHeader, Select, Stat, Table } from '../components/ui';
import { dengueWeekly, dimensionBreakdown, hospitalMetricComparison, monthlySeries, opdVsAdmissions, seriesStats, weeklyTable } from '../lib/aggregation';
import { decompose } from '../lib/decomposition';
import { DIAGNOSIS_GROUPS, HOSPITALS } from '../lib/constants';
import { downloadPNG, downloadWeeklyCSV } from '../lib/reports';
import { useApp } from '../lib/store';
import type { Metric } from '../lib/types';
import { fmtCompact, fmtInt, fmtINR, fmtNum, fmtPct, isoDay } from '../lib/utils';
import { METRIC_OPTIONS, useSeries } from './common';

function useGuard() {
  const { builder, clean, setView } = useApp();
  if (!builder || !clean) return { missing: true as const, builder: null, clean: null, setView };
  return { missing: false as const, builder, clean, setView };
}

function Missing({ setView }: { setView: (v: 'upload') => void }) {
  return <EmptyState title="No dataset loaded" description="Load demo data or upload a file to explore the weekly series." action={<Button variant="primary" onClick={() => setView('upload')}>Go to Data Upload</Button>} />;
}

export function EdaPage() {
  const g = useGuard();
  const [metric, setMetric] = useState<Metric>('opd');
  const [granularity, setGranularity] = useState('weekly');
  const series = useSeries(metric);
  const { filters, notify } = useApp();
  const stats = useMemo(() => series ? seriesStats(series) : null, [series]);
  const dx = useMemo(() => g.clean ? dimensionBreakdown(g.clean, 'diagnosis') : null, [g.clean]);
  const dept = useMemo(() => g.clean ? dimensionBreakdown(g.clean, 'department') : null, [g.clean]);
  const lab = useMemo(() => g.clean ? dimensionBreakdown(g.clean, 'lab') : null, [g.clean]);
  const hosp = useMemo(() => g.builder ? hospitalMetricComparison(g.builder, metric) : null, [g.builder, metric]);
  const oa = useMemo(() => g.builder ? opdVsAdmissions(g.builder) : null, [g.builder]);
  const dengue = useMemo(() => g.builder ? dengueWeekly(g.builder) : null, [g.builder]);
  const billing = useMemo(() => g.builder ? g.builder({ hospital: -1, department: -1, diagnosis: -1, service: -1 }, 'billing') : null, [g.builder]);
  const labSeries = useMemo(() => g.builder ? g.builder({ hospital: -1, department: -1, diagnosis: -1, service: -1 }, 'lab') : null, [g.builder]);

  if (g.missing || !series || !stats) return <><SectionHeader title="Exploratory Data Analysis" /><Missing setView={g.setView} /></>;
  const fmt = metric === 'billing' ? fmtINR : fmtCompact;
  const weeklyLabels = series.weeks.map(w => isoDay(w).slice(2));
  const monthly = monthlySeries(series);
  const holidayIdx = series.holidays.map((h, i) => h ? i : -1).filter(i => i >= 0).slice(-6);

  return (
    <>
      <SectionHeader eyebrow="Exploration" title="Exploratory Data Analysis" description="Continuous Monday–Sunday weekly aggregation with explicit missing-week flags, genuine zero demand, retained outliers and configurable Indian holiday markers."
        actions={<>
          <Select value={metric} options={METRIC_OPTIONS} onChange={v => setMetric(v as Metric)} />
          <Select value={granularity} options={[{ value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} onChange={setGranularity} />
          <Button icon={<Download size={14} />} onClick={() => { downloadWeeklyCSV(series); notify('Cleaned weekly CSV downloaded.'); }}>Weekly CSV</Button>
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Mean / week" value={fmt(stats.mean)} />
        <Stat label="Median" value={fmt(stats.median)} />
        <Stat label="Peak week" value={fmt(stats.max)} />
        <Stat label="95th pct" value={fmt(stats.q95)} />
        <Stat label="CV" value={fmtPct(stats.cv)} />
        <Stat label="Missing weeks" value={String(stats.missing)} tone={stats.missing ? 'text-[#b45309]' : undefined} />
      </div>

      <Card className="mt-4" title={`${METRIC_OPTIONS.find(m => m.value === metric)?.label} — ${granularity === 'weekly' ? 'weekly trend' : 'monthly totals'}`}
        subtitle={`Global filters: ${filters.hospital < 0 ? 'all hospitals' : HOSPITALS[filters.hospital].short} · ${filters.department < 0 ? 'all departments' : 'filtered'} · ${filters.diagnosis < 0 ? 'all diagnoses' : DIAGNOSIS_GROUPS[filters.diagnosis].name}`}
        right={<Badge tone="teal">{stats.observed} observed weeks</Badge>}>
        {granularity === 'weekly' ? (
          <LineChart id="eda-main" labels={weeklyLabels} height={330} formatY={fmt}
            series={[{ name: METRIC_OPTIONS.find(m => m.value === metric)?.label ?? 'Demand', values: series.values, color: '#1d4ed8', area: true }]}
            dividers={holidayIdx.map(i => ({ index: i, label: 'holiday' }))} />
        ) : (
          <BarChart id="eda-main" categories={monthly.labels} series={[{ name: 'Monthly total', values: monthly.values, color: '#1d4ed8' }]} height={330} formatY={fmt} />
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">{[...new Set(series.holidays.filter(Boolean))].slice(0, 8).map(h => <Badge key={h} tone="amber">{h}</Badge>)}</div>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Hospital comparison" subtitle={`Total ${metric} by facility`}>
          {hosp && <BarChart id="eda-hospital" categories={hosp.labels} series={[{ name: 'Total', values: hosp.values, color: '#0d9488' }]} height={270} formatY={fmt} />}
        </Card>
        <Card title="Diagnosis distribution" subtitle="Preserves original text; grouped by TF-IDF + keyword classifier">
          {dx && <DonutChart id="eda-diagnosis" labels={dx.labels} values={dx.values} colors={DIAGNOSIS_GROUPS.map(x => x.color)} height={270} />}
        </Card>
        <Card title="Department demand" subtitle="Usable records by department">
          {dept && <BarChart id="eda-department" categories={dept.labels} horizontal series={[{ name: 'Records', values: dept.values, color: '#7c3aed' }]} height={270} />}
        </Card>
        <Card title="OPD versus admissions" subtitle="Last 52 observed weeks">
          {oa && <LineChart id="eda-opd-adm" labels={oa.weeks.slice(-52).map(w => isoDay(w).slice(5))} height={270}
            series={[{ name: 'OPD', values: oa.opd.slice(-52), color: '#1d4ed8' }, { name: 'Admissions', values: oa.admissions.slice(-52), color: '#0d9488' }]} />}
        </Card>
        <Card title="Laboratory demand" subtitle="Weekly test counts and test-type mix">
          {labSeries && <LineChart id="eda-lab" labels={labSeries.weeks.slice(-52).map(w => isoDay(w).slice(5))} height={250}
            series={[{ name: 'Lab tests', values: labSeries.values.slice(-52), color: '#7c3aed', area: true }]} />}
          {lab && <div className="mt-2 flex flex-wrap gap-1.5">{lab.labels.map((l, i) => <Badge key={l} tone="gray">{l}: {fmtInt(lab.values[i])}</Badge>)}</div>}
        </Card>
        <Card title="Billing trajectory" subtitle="Cleaned billing sums (negative values masked, outliers retained)">
          {billing && <LineChart id="eda-billing" labels={billing.weeks.slice(-52).map(w => isoDay(w).slice(5))} height={250} formatY={fmtINR}
            series={[{ name: 'Billing', values: billing.values.slice(-52), color: '#e07a3f' }]} />}
        </Card>
      </div>

      <Card className="mt-4" title="Dengue surveillance trend" subtitle="Genuine monsoon surges are preserved as real demand, not treated as outliers">
        {dengue && <LineChart id="eda-dengue" labels={dengue.weeks.map(w => isoDay(w).slice(2))} height={280}
          series={[{ name: 'Dengue OPD', values: dengue.values, color: '#dc2626', area: true }]} />}
      </Card>

      <Card className="mt-4" title="Cleaned weekly data extract" subtitle="First 12 rows of the downloadable weekly table">
        <Table maxHeight={300} columns={[
          { key: 'week_start', label: 'Week start' }, { key: 'week_end', label: 'Week end' },
          { key: 'value', label: 'Value', align: 'right', render: r => fmtNum(Number(r.value), 2) },
          { key: 'observed', label: 'Observed', render: r => <Badge tone={r.observed === 'yes' ? 'teal' : 'amber'}>{String(r.observed)}</Badge> },
          { key: 'outlier', label: 'Outlier' }, { key: 'holidays', label: 'Holidays' },
        ]} rows={weeklyTable(series).slice(0, 12)} />
      </Card>
    </>
  );
}

export function DecompositionPage() {
  const g = useGuard();
  const [metric, setMetric] = useState<Metric>('opd');
  const series = useSeries(metric);
  const { settings, setSettings, notify } = useApp();
  const dec = useMemo(() => series ? decompose(series, 52) : null, [series]);

  if (g.missing || !series || !dec) return <><SectionHeader title="STL Decomposition" /><Missing setView={g.setView} /></>;
  const labels = dec.weeks.map(w => isoDay(w).slice(2));
  const fmt = metric === 'billing' ? fmtINR : fmtCompact;

  const updateHoliday = (i: number, patch: Partial<{ name: string; date: string; demandEffect: number; capacityEffect: number }>) => {
    const next = settings.holidays.map((h, k) => k === i ? { ...h, ...patch } : h);
    setSettings({ holidays: next });
  };

  return (
    <>
      <SectionHeader eyebrow="Signal analysis" title="STL Decomposition" description="Additive STL-style decomposition: centred moving-average trend with LOESS refinement, week-of-year seasonal indices and residuals. Holiday dates are configurable below."
        actions={<>
          <Select value={metric} options={METRIC_OPTIONS} onChange={v => setMetric(v as Metric)} />
          <Button icon={<Download size={14} />} onClick={async () => { await downloadPNG('decomp-main', 'cliniccast_stl_decomposition.png'); notify('Decomposition PNG downloaded.'); }}>Export PNG</Button>
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Seasonal period" value={`${dec.period || 'none'} weeks`} />
        <Stat label="Trend variance" value={fmtPct(dec.variance.trend)} />
        <Stat label="Seasonal variance" value={fmtPct(dec.variance.seasonal)} />
        <Stat label="Residual variance" value={fmtPct(dec.variance.residual)} />
      </div>

      <Card className="mt-4" title="Observed, trend and seasonal component" subtitle="Trend is LOESS-smoothed; seasonal indices are zero-mean by week of year">
        <LineChart id="decomp-main" labels={labels} height={330} formatY={fmt}
          series={[{ name: 'Observed', values: dec.observed, color: '#1d4ed8', width: 1.6 }, { name: 'Trend', values: dec.trend, color: '#0d9488', width: 2.4 }, { name: 'Seasonal', values: dec.seasonal, color: '#7c3aed', dashed: true, width: 1.4 }]} />
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Residual component" subtitle="What trend + seasonality do not explain">
          <LineChart id="decomp-residual" labels={labels} height={270} formatY={fmt}
            series={[{ name: 'Residual', values: dec.residual, color: '#e07a3f', width: 1.4 }]} />
        </Card>
        <Card title="Seasonal indices" subtitle="Average week-of-year effect (first 26 weeks shown)">
          <BarChart id="decomp-seasonal" categories={dec.seasonalIndices.slice(0, 26).map((_, i) => `W${i + 1}`)}
            series={[{ name: 'Seasonal effect', values: dec.seasonalIndices.slice(0, 26), color: '#7c3aed' }]} height={270} formatY={fmt} />
        </Card>
      </div>

      <Card className="mt-4" title="Configurable Indian holiday calendar" subtitle="Demand and capacity effects feed the Prophet-style holiday regressors and scenario simulator"
        right={<Button size="sm" icon={<Plus size={13} />} onClick={() => setSettings({ holidays: [...settings.holidays, { name: 'New Holiday', date: '2027-01-26', demandEffect: -0.1, capacityEffect: -0.1 }] })}>Add</Button>}>
        <div className="max-h-[360px] overflow-auto">
          <table className="w-full text-[11.5px]">
            <thead className="sticky top-0 bg-[#f6f9fd]"><tr>{['Holiday', 'Date', 'Demand %', 'Capacity %', ''].map(h => <th key={h} className="border-b border-[#e3eaf3] px-2 py-2 text-left font-semibold text-[#5c6f88]">{h}</th>)}</tr></thead>
            <tbody>{settings.holidays.map((h, i) => (
              <tr key={i} className="border-b border-[#f0f4f9]">
                <td className="px-2 py-1.5"><input value={h.name} onChange={e => updateHoliday(i, { name: e.target.value })} className="w-full rounded border border-[#e3eaf3] px-2 py-1 text-[#0f2a4a]" /></td>
                <td className="px-2 py-1.5"><input type="date" value={h.date} onChange={e => updateHoliday(i, { date: e.target.value })} className="rounded border border-[#e3eaf3] px-2 py-1 text-[#0f2a4a]" /></td>
                <td className="px-2 py-1.5"><input type="number" step={1} value={Math.round(h.demandEffect * 100)} onChange={e => updateHoliday(i, { demandEffect: Number(e.target.value) / 100 })} className="w-20 rounded border border-[#e3eaf3] px-2 py-1" /></td>
                <td className="px-2 py-1.5"><input type="number" step={1} value={Math.round(h.capacityEffect * 100)} onChange={e => updateHoliday(i, { capacityEffect: Number(e.target.value) / 100 })} className="w-20 rounded border border-[#e3eaf3] px-2 py-1" /></td>
                <td className="px-2 py-1.5"><button title="Remove" onClick={() => setSettings({ holidays: settings.holidays.filter((_, k) => k !== i) })} className="text-[#b91c1c]"><Trash2 size={14} /></button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="mt-3 flex items-center gap-2 text-[11px] text-[#8a9bb0]"><CalendarDays size={14} /> Holiday edits affect the next pipeline run and scenario assumptions immediately.</div>
      </Card>

      <div className="mt-4"><Note tone="info">Decomposition is descriptive, not a causal model. Outliers and dengue surges remain in the observed series; only missing weeks are linearly interpolated for model fitting and are reported as such in reliability classification.</Note></div>
    </>
  );
}
