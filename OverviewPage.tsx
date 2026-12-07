import { useMemo } from 'react';
import { Activity, AlertTriangle, BedDouble, Building2, Database, Download, FlaskConical, Play, Target, Users } from 'lucide-react';
import { BarChart, DonutChart, LineChart, Sparkline } from '../components/Charts';
import { Badge, Button, Card, EmptyState, KPI, Note, SectionHeader, Stat } from '../components/ui';
import { DEPARTMENTS, DIAGNOSIS_GROUPS, HOSPITALS, METRICS } from '../lib/constants';
import { dimensionBreakdown, hospitalMetricComparison, monthlySeries } from '../lib/aggregation';
import { buildPlanning, planningAlerts } from '../lib/planning';
import { useApp } from '../lib/store';
import { fmtCompact, fmtInt, fmtINR, fmtNum, fmtPct, isoDay, mean } from '../lib/utils';

export default function OverviewPage() {
  const { clean, quality, builder, pipeline, settings, loadDemo, runPipelineNow, setView, loading } = useApp();

  const net = useMemo(() => {
    if (!builder) return null;
    return {
      opd: builder({ hospital: -1, department: -1, diagnosis: -1, service: -1 }, 'opd'),
      admissions: builder({ hospital: -1, department: -1, diagnosis: -1, service: -1 }, 'admissions'),
      lab: builder({ hospital: -1, department: -1, diagnosis: -1, service: -1 }, 'lab'),
      billing: builder({ hospital: -1, department: -1, diagnosis: -1, service: -1 }, 'billing'),
    };
  }, [builder]);

  const forecastNet = useMemo(() => {
    if (!pipeline) return null;
    const rows = pipeline.forecasts.filter(f => f.scenario_name === 'Baseline' && f.hospital_id === 'ALL' && f.department === 'All Departments' && f.diagnosis_group === 'All Diagnoses');
    const by = (m: string) => rows.filter(r => r.metric === m).sort((a, b) => a.forecast_week.localeCompare(b.forecast_week));
    return { opd: by('opd'), admissions: by('admissions'), lab: by('lab'), billing: by('billing') };
  }, [pipeline]);

  const plan = useMemo(() => pipeline ? buildPlanning(pipeline.forecasts.filter(f => f.scenario_name === 'Baseline'), settings) : [], [pipeline, settings]);
  const alerts = useMemo(() => planningAlerts(plan, settings), [plan, settings]);
  const dx = useMemo(() => clean ? dimensionBreakdown(clean, 'diagnosis') : null, [clean]);
  const dept = useMemo(() => clean ? dimensionBreakdown(clean, 'department') : null, [clean]);
  const hosp = useMemo(() => builder ? hospitalMetricComparison(builder, 'opd') : null, [builder]);

  if (!clean || !quality || !net) {
    return (
      <>
        <SectionHeader eyebrow="Network control tower" title="Overview" description="Pune community hospital network demand intelligence." />
        <EmptyState title="No dataset loaded" description="Load the reproducible 500,000-record synthetic network dataset, generate a smaller sample, or upload your own CSV/Excel file. All computation runs locally in your browser."
          action={<Button variant="primary" icon={<Database size={14} />} disabled={loading.active} onClick={() => loadDemo()}>Load 500,000-record demo</Button>} />
      </>
    );
  }

  const eligible = pipeline?.targetStatus.eligibleSegments ?? 0;
  const wapes = pipeline?.selections.filter(s => s.eligible).map(s => s.wape).filter(Number.isFinite) ?? [];
  const projectedOpd = forecastNet?.opd.reduce((a, r) => a + r.forecast_value, 0) ?? 0;
  const projectedAdm = forecastNet?.admissions.reduce((a, r) => a + r.forecast_value, 0) ?? 0;
  const projectedLab = forecastNet?.lab.reduce((a, r) => a + r.forecast_value, 0) ?? 0;
  const projectedBill = forecastNet?.billing.reduce((a, r) => a + r.forecast_value, 0) ?? 0;
  const modelsUsed = new Set(pipeline?.selections.map(s => s.selected) ?? []).size;
  const warnCount = alerts.filter(a => a.severity === 'warn').length;

  const histWeeks = net.opd.weeks.slice(-65);
  const histVals = net.opd.values.slice(-65);
  const labels = [...histWeeks.map(w => isoDay(w).slice(5)), ...(forecastNet?.opd.map(r => r.forecast_week.slice(5)) ?? [])];
  const histPadded = [...histVals, ...Array(forecastNet?.opd.length ?? 0).fill(null)];
  const fcPadded = [...Array(histVals.length).fill(null), ...(forecastNet?.opd.map(r => r.forecast_value) ?? [])];
  const l80 = [...Array(histVals.length).fill(NaN), ...(forecastNet?.opd.map(r => r.lower_80) ?? [])];
  const u80 = [...Array(histVals.length).fill(NaN), ...(forecastNet?.opd.map(r => r.upper_80) ?? [])];
  const l95 = [...Array(histVals.length).fill(NaN), ...(forecastNet?.opd.map(r => r.lower_95) ?? [])];
  const u95 = [...Array(histVals.length).fill(NaN), ...(forecastNet?.opd.map(r => r.upper_95) ?? [])];

  return (
    <>
      <SectionHeader eyebrow="Network control tower" title="Overview"
        description={`${quality.total.toLocaleString('en-IN')} anonymised encounters · ${HOSPITALS.length} hospitals · continuous Monday–Sunday weekly series · 13-week planning horizon.`}
        actions={<>
          <Button icon={<Play size={14} />} disabled={loading.active} onClick={runPipelineNow}>Re-run pipeline</Button>
          <Button variant="primary" icon={<Download size={14} />} onClick={() => setView('reports')}>Reports</Button>
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <KPI label="Records analysed" value={fmtInt(quality.total)} sub={`${fmtPct(quality.completeness)} valid after cleaning`} icon={<Database size={16} />} tone="blue" />
        <KPI label="Hospitals" value={String(HOSPITALS.length)} sub="Pune community network" icon={<Building2 size={16} />} tone="teal" />
        <KPI label="13-week OPD" value={fmtCompact(projectedOpd)} sub={`${fmtCompact(projectedAdm)} admissions`} icon={<Activity size={16} />} tone="violet" spark={<Sparkline values={histVals.slice(-26)} color="#7c3aed" />} />
        <KPI label="Mean WAPE" value={wapes.length ? fmtPct(mean(wapes)) : '—'} sub={`${eligible} eligible segments`} icon={<Target size={16} />} tone="amber" />
        <KPI label="Selected models" value={String(modelsUsed)} sub={`${pipeline?.segments.length ?? 0} forecast segments`} icon={<FlaskConical size={16} />} tone="blue" />
        <KPI label="Capacity alerts" value={String(warnCount)} sub={`${plan.length} weekly plans`} icon={<AlertTriangle size={16} />} tone={warnCount ? 'red' : 'teal'} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Network OPD demand — history and 13-week forecast" subtitle="Shaded bands: 80% and 95% prediction intervals from rolling-origin residual calibration"
          right={<Badge tone="teal">13 future weeks</Badge>}>
          <LineChart id="overview-forecast" labels={labels} height={330}
            series={[{ name: 'Historical OPD', values: histPadded, color: '#1d4ed8', width: 2 }, { name: 'Forecast', values: fcPadded, color: '#0d9488', width: 2.4, dashed: true }]}
            bands={[{ name: '95%', lower: l95, upper: u95, color: '#0d9488' }, { name: '80%', lower: l80, upper: u80, color: '#1d4ed8' }]}
            dividers={[{ index: histVals.length - 1, label: 'forecast start' }]} />
        </Card>
        <Card title="Diagnosis mix" subtitle="TF-IDF / keyword classification of free-text diagnoses">
          {dx && <DonutChart id="overview-diagnosis" labels={dx.labels} values={dx.values} colors={DIAGNOSIS_GROUPS.map(g => g.color)} height={330} />}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card title="Hospital OPD volume" subtitle="Observed history by facility">
          {hosp && <BarChart id="overview-hospitals" categories={hosp.labels} series={[{ name: 'OPD visits', values: hosp.values, color: '#1d4ed8' }]} height={270} />}
        </Card>
        <Card title="Department demand" subtitle="Usable encounter records">
          {dept && <BarChart id="overview-departments" categories={dept.labels} horizontal series={[{ name: 'Records', values: dept.values, color: '#0d9488' }]} height={270} />}
        </Card>
        <Card title="Projected 13-week demand" subtitle="Baseline, all four hospitals">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="OPD visits" value={fmtInt(projectedOpd)} />
            <Stat label="Admissions" value={fmtInt(projectedAdm)} />
            <Stat label="Lab tests" value={fmtInt(projectedLab)} />
            <Stat label="Billing" value={fmtINR(projectedBill)} />
            <Stat label="Peak beds" value={fmtInt(plan.length ? Math.max(...plan.map(r => r.requiredBeds)) : 0)} tone="text-[#c2701d]" />
            <Stat label="Follow-up calls" value={fmtInt(plan.reduce((a, r) => a + r.followUpCalls, 0))} />
          </div>
          <div className="mt-3 space-y-2">{alerts.slice(0, 3).map((a, i) => (
            <div key={i} className="flex gap-2 rounded-lg bg-[#fafcff] px-3 py-2 text-[11px] text-[#5c6f88]">
              {a.severity === 'warn' ? <AlertTriangle size={13} className="mt-0.5 shrink-0 text-[#c2701d]" /> : <BedDouble size={13} className="mt-0.5 shrink-0 text-[#0d9488]" />}
              <span><strong className="text-[#0f2a4a]">{a.label}:</strong> {a.detail}</span>
            </div>
          ))}</div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Monthly billing trajectory" subtitle="Aggregated from cleaned weekly billing">
          {(() => { const m = monthlySeries(net.billing); return <BarChart id="overview-billing" categories={m.labels.map(x => x.slice(2))} series={[{ name: 'Billing (INR)', values: m.values, color: '#e07a3f' }]} height={250} formatY={fmtINR} />; })()}
        </Card>
        <Card title="Model performance at a glance" subtitle="Actual backtesting results; targets are reported even when missed">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Beat naive" value={fmtPct(pipeline?.targetStatus.beatNaivePct ?? 0)} tone={(pipeline?.targetStatus.targetMet ?? false) ? 'text-[#0d9488]' : 'text-[#b45309]'} />
            <Stat label="MAPE < 15%" value={`${pipeline?.targetStatus.mapeBelow15 ?? 0}/${eligible}`} />
            <Stat label="Holdout weeks" value={fmtInt(pipeline?.targetStatus.totalFolds ?? 0)} />
            <Stat label="Mean bias" value={fmtPct(pipeline?.targetStatus.meanBias ?? NaN)} />
          </div>
          <div className="mt-3"><Note tone={(pipeline?.targetStatus.targetMet ?? false) ? 'success' : 'warn'}>
            {(pipeline?.targetStatus.targetMet ?? false)
              ? 'The 70% seasonal-naive beating target is met on eligible segments.'
              : 'The 70% seasonal-naive beating target is NOT met on this dataset. Results are shown unchanged — no accuracy is fabricated.'}
          </Note></div>
          <div className="mt-3 flex flex-wrap gap-1.5">{METRICS.map(m => <Badge key={m.key} tone="gray">{m.label}: {fmtCompact(net[m.key].total)}</Badge>)}</div>
        </Card>
      </div>

      <div className="mt-4"><Note tone="info">
        <strong>Privacy:</strong> patient identifiers are hashed and never displayed; every chart and download uses aggregated weekly data only. Uploaded records remain in browser memory and are never sent to an external API. Diagnosis categories are computational groupings, not clinical validation.
      </Note></div>
    </>
  );
}
