import { useMemo, useState } from 'react';
import { Download, Save, Trash2 } from 'lucide-react';
import { BarChart, LineChart } from '../components/Charts';
import { Badge, Button, Card, EmptyState, Note, NumberField, SectionHeader, Select, Stat, Table, Toggle } from '../components/ui';
import { buildPlanning, planningAlerts } from '../lib/planning';
import { reconcile, reconciliationCSV, type ReconcileMethod } from '../lib/reconciliation';
import { applyScenario, scenarioAssumptions, scenarioCSV, DENGUE_LEVELS } from '../lib/scenarios';
import { downloadPlanningCSV, downloadReconciliationCSV, downloadScenarioCSV, downloadSavedScenariosCSV } from '../lib/reports';
import { useApp } from '../lib/store';
import { fmtCompact, fmtInt, fmtINR, fmtNum, fmtPct, mean } from '../lib/utils';

function NoPipeline({ view }: { view: string }) {
  const { setView, loadDemo, loading } = useApp();
  return <EmptyState title={`${view} requires a forecast pipeline`} description="Load data and run the pipeline first."
    action={<Button variant="primary" disabled={loading.active} onClick={() => { setView('upload'); loadDemo(); }}>Load demo & run pipeline</Button>} />;
}

export function ScenariosPage() {
  const { pipeline, settings, scenarioConfig, setScenarioConfig, savedScenarios, saveScenario, removeScenario, notify } = useApp();
  const out = useMemo(() => pipeline ? applyScenario(pipeline.forecasts, scenarioConfig, settings) : null, [pipeline, scenarioConfig, settings]);
  const [compare, setCompare] = useState(false);

  if (!pipeline || !out) return <><SectionHeader title="Scenario Simulator" /><NoPipeline view="Scenario simulator" /></>;
  const weeks = out.impacts.map(i => i.week);
  const totalOpd = out.impacts.reduce((a, i) => a + (i.adjustedOpd - i.baselineOpd), 0);
  const totalAdm = out.impacts.reduce((a, i) => a + (i.adjustedAdmissions - i.baselineAdmissions), 0);
  const totalLab = out.impacts.reduce((a, i) => a + (i.adjustedLab - i.baselineLab), 0);
  const totalBill = out.impacts.reduce((a, i) => a + (i.adjustedBilling - i.baselineBilling), 0);
  const peakBeds = Math.max(...out.impacts.map(i => i.additionalBeds), 0);

  return (
    <>
      <SectionHeader eyebrow="What-if planning" title="Scenario Simulator" description="Apply explicit planning assumptions to the baseline 13-week forecast. Multipliers are not causal estimates and no clinical or epidemiological validation is claimed."
        actions={<>
          <Button icon={<Save size={14} />} onClick={saveScenario}>Save scenario</Button>
          <Button variant="primary" icon={<Download size={14} />} onClick={() => { downloadScenarioCSV(out.impacts, scenarioConfig.name); notify('Scenario CSV downloaded.'); }}>Export scenario CSV</Button>
        </>} />

      <div className="grid gap-4 xl:grid-cols-4">
        <Card title="Scenario identity" subtitle="Name and combination mode">
          <label className="block"><span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wide text-[#8a9bb0]">Scenario name</span>
            <input value={scenarioConfig.name} onChange={e => setScenarioConfig({ name: e.target.value })} className="w-full rounded-lg border border-[#d8e2ef] px-3 py-2 text-[12px] text-[#0f2a4a]" /></label>
          <div className="mt-3"><Toggle label="Combine all active families" checked={scenarioConfig.combined} onChange={v => setScenarioConfig({ combined: v })} description="Off = apply only the first active scenario family" /></div>
        </Card>

        <Card title="Dengue outbreak" subtitle="Monsoon surge pressure on demand">
          <Select label="Severity" value={scenarioConfig.dengueLevel}
            options={[{ value: 'none', label: 'No outbreak' }, { value: 'mild', label: `Mild (+${DENGUE_LEVELS.mild}%)` }, { value: 'moderate', label: `Moderate (+${DENGUE_LEVELS.moderate}%)` }, { value: 'severe', label: `Severe (+${DENGUE_LEVELS.severe}%)` }, { value: 'custom', label: 'Custom' }]}
            onChange={v => setScenarioConfig({ dengueLevel: v as typeof scenarioConfig.dengueLevel })} />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <NumberField label="Custom uplift" value={scenarioConfig.dengueCustomPct} suffix="%" onChange={v => setScenarioConfig({ dengueCustomPct: v })} />
            <NumberField label="Weeks affected" value={scenarioConfig.dengueWeeks} min={0} max={13} onChange={v => setScenarioConfig({ dengueWeeks: v })} />
          </div>
        </Card>

        <Card title="Promotion & pricing" subtitle="OPD uplift and demand elasticity">
          <Toggle label="Promotion campaign" checked={scenarioConfig.promotionEnabled} onChange={v => setScenarioConfig({ promotionEnabled: v })} />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <NumberField label="Duration" value={scenarioConfig.promotionWeeks} min={0} max={13} suffix="wk" onChange={v => setScenarioConfig({ promotionWeeks: v })} />
            <NumberField label="OPD uplift" value={scenarioConfig.promotionPct} suffix="%" onChange={v => setScenarioConfig({ promotionPct: v })} />
          </div>
          <div className="mt-2"><Toggle label="Price change" checked={scenarioConfig.priceEnabled} onChange={v => setScenarioConfig({ priceEnabled: v })} /></div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <NumberField label="Price change" value={scenarioConfig.pricePct} suffix="%" onChange={v => setScenarioConfig({ pricePct: v })} />
            <NumberField label="Elasticity" value={scenarioConfig.elasticity} step={0.1} onChange={v => setScenarioConfig({ elasticity: v })} />
          </div>
        </Card>

        <Card title="Holiday capacity" subtitle="Demand and capacity shifts on configured holiday weeks">
          <Toggle label="Apply holiday effects" checked={scenarioConfig.holidayEnabled} onChange={v => setScenarioConfig({ holidayEnabled: v })} />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <NumberField label="Demand" value={scenarioConfig.holidayDemandPct} suffix="%" onChange={v => setScenarioConfig({ holidayDemandPct: v })} />
            <NumberField label="Capacity" value={scenarioConfig.holidayCapacityPct} suffix="%" onChange={v => setScenarioConfig({ holidayCapacityPct: v })} />
          </div>
          <p className="mt-3 text-[10.5px] leading-relaxed text-[#8a9bb0]">Capacity changes affect staffing gaps and recommendations, not the demand forecast itself.</p>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Baseline versus adjusted OPD demand" subtitle="13 future weeks · scenario multipliers applied to model forecasts">
          <LineChart id="scenario-chart" labels={weeks.map(w => w.slice(5))} height={310}
            series={[{ name: 'Baseline OPD', values: out.impacts.map(i => i.baselineOpd), color: '#1d4ed8', width: 2 },
              { name: `${scenarioConfig.name} OPD`, values: out.impacts.map(i => i.adjustedOpd), color: '#e07a3f', width: 2.4, dashed: true }]} />
        </Card>
        <Card title="Incremental impact" subtitle="Adjusted minus baseline over 13 weeks">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Additional OPD" value={fmtInt(totalOpd)} tone={totalOpd >= 0 ? 'text-[#0d9488]' : 'text-[#b91c1c]'} />
            <Stat label="Additional admissions" value={fmtInt(totalAdm)} />
            <Stat label="Additional lab tests" value={fmtInt(totalLab)} />
            <Stat label="Billing impact" value={fmtINR(totalBill)} />
            <Stat label="Peak extra beds" value={fmtNum(peakBeds, 1)} tone="text-[#c2701d]" />
            <Stat label="Peak extra doctors" value={fmtNum(Math.max(...out.impacts.map(i => i.additionalDoctors), 0), 1)} />
          </div>
          <div className="mt-3"><Note tone="warn">Assumptions, not causal effects. Scenario outputs inherit all forecast uncertainty.</Note></div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Assumption register" subtitle="Every multiplier used in this scenario">
          <ul className="space-y-2">{out.assumptions.map((a, i) => <li key={i} className="flex gap-2 rounded-lg bg-[#fafcff] px-3 py-2 text-[11px] leading-relaxed text-[#5c6f88]"><span className="font-semibold text-[#1d4ed8]">{i + 1}.</span>{a}</li>)}</ul>
        </Card>
        <Card title="Saved scenario comparison" subtitle={`${savedScenarios.length} saved`}
          right={<Button size="sm" icon={<Download size={13} />} disabled={!savedScenarios.length} onClick={() => { downloadSavedScenariosCSV(savedScenarios); notify('Scenario comparison CSV downloaded.'); }}>Export comparison</Button>}>
          <Table maxHeight={260} columns={[
            { key: 'name', label: 'Scenario' },
            { key: 'opd', label: 'Delta OPD', align: 'right', render: r => fmtInt(Number(r.opd)) },
            { key: 'beds', label: 'Peak beds', align: 'right', render: r => fmtNum(Number(r.beds), 1) },
            { key: 'billing', label: 'Delta billing', align: 'right', render: r => fmtINR(Number(r.billing)) },
            { key: 'id', label: '', render: r => <button onClick={() => removeScenario(String(r.id))} className="text-[#b91c1c]"><Trash2 size={13} /></button> },
          ]} rows={savedScenarios.map(s => ({ id: s.id, name: s.name, opd: s.impacts.reduce((a, i) => a + i.adjustedOpd - i.baselineOpd, 0), beds: Math.max(...s.impacts.map(i => i.additionalBeds), 0), billing: s.impacts.reduce((a, i) => a + i.adjustedBilling - i.baselineBilling, 0) }))} empty="No scenarios saved yet." />
          <div className="mt-3"><Toggle label="Show weekly comparison chart" checked={compare} onChange={setCompare} /></div>
          {compare && savedScenarios.length > 0 && (
            <div className="mt-3"><BarChart categories={weeks.map(w => w.slice(5))} series={savedScenarios.map((s, i) => ({ name: s.name, values: s.impacts.map(x => x.adjustedOpd), color: ['#1d4ed8', '#0d9488', '#7c3aed', '#e07a3f'][i % 4] }))} height={240} /></div>
          )}
        </Card>
      </div>

      <Card className="mt-4" title="Weekly scenario impact" subtitle="Downloadable scenario CSV contains these exact rows">
        <Table maxHeight={340} columns={[
          { key: 'forecast_week', label: 'Week' }, { key: 'baseline_opd', label: 'Base OPD', align: 'right', render: r => fmtInt(Number(r.baseline_opd)) },
          { key: 'adjusted_opd', label: 'Adj OPD', align: 'right', render: r => fmtInt(Number(r.adjusted_opd)) },
          { key: 'adjusted_admissions', label: 'Adj Adm', align: 'right', render: r => fmtInt(Number(r.adjusted_admissions)) },
          { key: 'adjusted_lab_tests', label: 'Adj Lab', align: 'right', render: r => fmtInt(Number(r.adjusted_lab_tests)) },
          { key: 'adjusted_billing_inr', label: 'Adj Billing', align: 'right', render: r => fmtINR(Number(r.adjusted_billing_inr)) },
          { key: 'additional_beds', label: 'Extra beds', align: 'right', render: r => fmtNum(Number(r.additional_beds), 1) },
        ]} rows={scenarioCSV(out.impacts, scenarioConfig.name)} />
      </Card>
    </>
  );
}

export function ResourcePlanningPage() {
  const { pipeline, settings, setSettings, notify } = useApp();
  const plan = useMemo(() => pipeline ? buildPlanning(pipeline.forecasts.filter(f => f.scenario_name === 'Baseline'), settings) : [], [pipeline, settings]);
  const alerts = useMemo(() => planningAlerts(plan, settings), [plan, settings]);
  if (!pipeline) return <><SectionHeader title="Resource Planning" /><NoPipeline view="Resource planning" /></>;

  const weeks = plan.map(r => r.week.slice(5));
  return (
    <>
      <SectionHeader eyebrow="Capacity operations" title="Resource Planning" description="Beds, doctors, nurses, technicians, support staff, laboratory capacity and follow-up calls derived from aggregated forecasts with configurable workload standards."
        actions={<Button variant="primary" icon={<Download size={14} />} onClick={() => { downloadPlanningCSV(pipeline, settings); notify('Resource planning CSV downloaded.'); }}>Planning CSV</Button>} />

      <Card title="Workload standards" subtitle="Changing any value immediately recomputes the weekly plan and all downloads">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
          <NumberField label="Average stay" value={settings.avgStay} step={0.1} suffix="days" onChange={v => setSettings({ avgStay: v })} />
          <NumberField label="Target occupancy" value={settings.occupancy} step={0.01} min={0.1} max={1} suffix="ratio" onChange={v => setSettings({ occupancy: Math.min(1, Math.max(0.1, v)) })} />
          <NumberField label="Existing beds" value={settings.existingBeds} onChange={v => setSettings({ existingBeds: v })} />
          <NumberField label="Doctor throughput" value={settings.doctorThroughput} suffix="visits/wk" onChange={v => setSettings({ doctorThroughput: Math.max(1, v) })} />
          <NumberField label="Nurse hours / admission" value={settings.nurseHoursPerAdmission} onChange={v => setSettings({ nurseHoursPerAdmission: v })} />
          <NumberField label="Nurse hours / week" value={settings.nurseHoursWeek} onChange={v => setSettings({ nurseHoursWeek: Math.max(1, v) })} />
          <NumberField label="Tests / technician wk" value={settings.testsPerTechWeek} onChange={v => setSettings({ testsPerTechWeek: Math.max(1, v) })} />
          <NumberField label="Support throughput" value={settings.supportThroughput} onChange={v => setSettings({ supportThroughput: Math.max(1, v) })} />
          <NumberField label="Follow-up coverage" value={settings.followUpPct} min={0} max={100} suffix="%" onChange={v => setSettings({ followUpPct: v })} />
          <NumberField label="Calls / staff week" value={settings.callsPerStaffWeek} onChange={v => setSettings({ callsPerStaffWeek: Math.max(1, v) })} />
          <NumberField label="Lab weekly capacity" value={settings.labCapacity} onChange={v => setSettings({ labCapacity: v })} />
          <div className="rounded-lg border border-[#e8eef6] bg-[#fafcff] px-3 py-2 text-[11px] leading-relaxed text-[#5c6f88]">
            <strong className="text-[#0f2a4a]">Beds formula</strong><br />Admissions × LOS ÷ (7 × occupancy)
          </div>
        </div>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Required beds versus available capacity" subtitle="Weekly requirement from the admissions forecast">
          <LineChart id="planning-beds" labels={weeks} height={300}
            series={[{ name: 'Required beds', values: plan.map(r => r.requiredBeds), color: '#1d4ed8', width: 2.2, area: true },
              { name: 'Existing beds', values: plan.map(() => settings.existingBeds), color: '#dc2626', dashed: true }]} />
        </Card>
        <Card title="Capacity alerts" subtitle="Derived from current workload standards">
          <div className="space-y-2">{alerts.map((a, i) => (
            <div key={i} className="rounded-lg border border-[#e8eef6] bg-[#fafcff] px-3 py-2.5">
              <div className="flex items-center justify-between"><span className="text-[11.5px] font-semibold text-[#0f2a4a]">{a.label}</span><Badge tone={a.severity === 'warn' ? 'red' : 'teal'}>{a.severity === 'warn' ? 'Attention' : 'OK'}</Badge></div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#5c6f88]">{a.detail}</p>
            </div>
          ))}</div>
          <div className="mt-3"><Note tone="info">Follow-up eligibility uses aggregated OPD + admission counts only. No patient-level contact list is created.</Note></div>
        </Card>
      </div>

      <Card className="mt-4" title="Weekly planning table" subtitle="Week | OPD | Admissions | Required Beds | Doctors | Nurses | Lab Tests | Follow-up Calls | Capacity Gap | Recommended Action">
        <Table maxHeight={430} columns={[
          { key: 'Week', label: 'Week' },
          { key: 'OPD', label: 'OPD', align: 'right', render: r => fmtInt(Number(r.OPD)) },
          { key: 'Admissions', label: 'Admissions', align: 'right', render: r => fmtInt(Number(r.Admissions)) },
          { key: 'Required_Beds', label: 'Req. beds', align: 'right', render: r => fmtNum(Number(r.Required_Beds), 1) },
          { key: 'Doctors', label: 'Doctors', align: 'right', render: r => fmtNum(Number(r.Doctors), 1) },
          { key: 'Nurses', label: 'Nurses', align: 'right', render: r => fmtNum(Number(r.Nurses), 1) },
          { key: 'Lab_Tests', label: 'Lab tests', align: 'right', render: r => fmtInt(Number(r.Lab_Tests)) },
          { key: 'Follow_up_Calls', label: 'Follow-up', align: 'right', render: r => fmtInt(Number(r.Follow_up_Calls)) },
          { key: 'Capacity_Gap', label: 'Gap', align: 'right', render: r => <span className={Number(r.Capacity_Gap) > 0 ? 'text-[#b91c1c]' : 'text-[#0d9488]'}>{fmtNum(Number(r.Capacity_Gap), 1)}</span> },
          { key: 'Recommended_Action', label: 'Recommended action' },
        ]} rows={plan.map((r, i) => ({ ...r, Week: r.week, OPD: r.opd, Admissions: r.admissions, Required_Beds: r.requiredBeds, Doctors: r.doctors, Nurses: r.nurses, Lab_Tests: r.labTests, Follow_up_Calls: r.followUpCalls, Capacity_Gap: r.capacityGap, Recommended_Action: r.recommendedAction, _i: i }))} />
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Staffing requirement by week" subtitle="Doctors, nurses and technicians (FTE)">
          <BarChart id="planning-staff" categories={weeks} series={[
            { name: 'Doctors', values: plan.map(r => r.doctors), color: '#1d4ed8' },
            { name: 'Nurses', values: plan.map(r => r.nurses), color: '#0d9488' },
            { name: 'Technicians', values: plan.map(r => r.technicians), color: '#7c3aed' },
          ]} height={270} />
        </Card>
        <Card title="Laboratory demand vs capacity" subtitle="Weekly test forecast and configured capacity">
          <LineChart id="planning-lab" labels={weeks} height={270}
            series={[{ name: 'Lab tests', values: plan.map(r => r.labTests), color: '#7c3aed', area: true },
              { name: 'Capacity', values: plan.map(() => settings.labCapacity), color: '#dc2626', dashed: true }]} />
        </Card>
      </div>
    </>
  );
}

export function ReconciliationPage() {
  const { pipeline, settings, setSettings, notify } = useApp();
  const method = settings.reconcileMethod as ReconcileMethod;
  const meanWape = useMemo(() => {
    if (!pipeline) return 25;
    const v = pipeline.selections.filter(s => s.eligible).map(s => s.wape).filter(Number.isFinite);
    return v.length ? mean(v) : 25;
  }, [pipeline]);
  const result = useMemo(() => pipeline ? reconcile(pipeline.forecasts, method, meanWape) : null, [pipeline, method, meanWape]);
  const [metric, setMetric] = useState('opd');

  if (!pipeline || !result) return <><SectionHeader title="Forecast Reconciliation" /><NoPipeline view="Reconciliation" /></>;
  const netRows = result.rows.filter(r => r.level === 'Network' && r.metric === metric).sort((a, b) => a.week.localeCompare(b.week));
  const leafRows = result.rows.filter(r => r.level === 'Leaf' && r.metric === metric);
  const leafSum = new Map<string, number>();
  for (const r of leafRows) leafSum.set(r.week, (leafSum.get(r.week) ?? 0) + r.after);
  const weeks = netRows.map(r => r.week);

  return (
    <>
      <SectionHeader eyebrow="Hierarchical coherence" title="Forecast Reconciliation" description="Network → Hospital → Department → Service. Independent level forecasts are reconciled so lower-level forecasts sum exactly to higher-level totals."
        actions={<>
          <Select value={method} options={[{ value: 'Bottom-up', label: 'Bottom-up' }, { value: 'Proportional', label: 'Proportional (top-down)' }, { value: 'MinT-style', label: 'MinT-style shrinkage' }]} onChange={v => setSettings({ reconcileMethod: v as ReconcileMethod })} />
          <Button variant="primary" icon={<Download size={14} />} onClick={() => { downloadReconciliationCSV(pipeline); notify('Reconciliation CSV downloaded.'); }}>Reconciliation CSV</Button>
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Method" value={method} />
        <Stat label="Max before discrepancy" value={fmtPct(result.beforeMaxGap)} tone="text-[#b45309]" />
        <Stat label="Max after discrepancy" value={fmtPct(result.afterMaxGap)} tone="text-[#0d9488]" />
        <Stat label="Coherent" value={result.coherent ? 'YES' : 'NO'} tone={result.coherent ? 'text-[#0d9488]' : 'text-[#b91c1c]'} />
      </div>

      <div className="mt-4"><Note tone={result.coherent ? 'success' : 'warn'}>
        After reconciliation, the sum of leaf (hospital × department × service) forecasts equals the network total for every metric and week (max discrepancy {fmtPct(result.afterMaxGap)}). Before reconciliation, independently fitted aggregate models differed by up to {fmtPct(result.beforeMaxGap)}.
      </Note></div>

      <Card className="mt-4" title="Before and after reconciliation — network" subtitle={`${metric.toUpperCase()} · independent aggregate forecast vs coherent sum of leaves`}
        right={<Select value={metric} options={[{ value: 'opd', label: 'OPD' }, { value: 'admissions', label: 'Admissions' }, { value: 'lab', label: 'Lab' }, { value: 'billing', label: 'Billing' }]} onChange={setMetric} />}>
        <LineChart id="reconciliation-chart" labels={weeks.map(w => w.slice(5))} height={310}
          series={[{ name: 'Before (independent)', values: netRows.map(r => r.before), color: '#1d4ed8', width: 2 },
            { name: 'After (reconciled)', values: netRows.map(r => r.after), color: '#0d9488', width: 2.4, dashed: true },
            { name: 'Sum of leaves', values: weeks.map(w => leafSum.get(w) ?? 0), color: '#7c3aed', width: 1.6 }]} />
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Reconciliation detail" subtitle={`${result.rows.length} rows across network, hospital, department, service and leaf levels`}>
          <Table maxHeight={420} columns={[
            { key: 'metric', label: 'Metric' }, { key: 'level', label: 'Level' }, { key: 'key', label: 'Segment key' },
            { key: 'week', label: 'Week' },
            { key: 'before', label: 'Before', align: 'right', render: r => fmtNum(Number(r.before), 1) },
            { key: 'after', label: 'After', align: 'right', render: r => fmtNum(Number(r.after), 1) },
            { key: 'adjustment', label: 'Adjustment', align: 'right', render: r => <span className={Number(r.adjustment) > 0 ? 'text-[#0d9488]' : 'text-[#b45309]'}>{fmtNum(Number(r.adjustment), 1)}</span> },
          ]} rows={reconciliationCSV(result.rows).slice(0, 160).map(r => ({ ...r, level: r.hierarchy_level, key: r.segment_key, before: r.before_reconciliation, after: r.after_reconciliation }))} />
        </Card>
        <Card title="Method notes" subtitle="How coherence is achieved">
          <div className="space-y-3 text-[11.5px] leading-relaxed text-[#5c6f88]">
            <p><strong className="text-[#0f2a4a]">Bottom-up:</strong> higher levels are computed as exact sums of reconciled leaf forecasts. Guarantees coherence but ignores independent aggregate model information.</p>
            <p><strong className="text-[#0f2a4a]">Proportional:</strong> leaf forecasts are scaled by the ratio of the independent network forecast to the leaf sum, preserving historical shares.</p>
            <p><strong className="text-[#0f2a4a]">MinT-style:</strong> variance-weighted shrinkage between bottom-up and proportional solutions using mean backtest WAPE, followed by exact coherence normalisation.</p>
            <p>Hospital totals are sums of their leaves; department and service totals are allocated from the coherent network total using independent level shares.</p>
          </div>
          <div className="mt-3"><Note tone="info">Reconciliation is applied to the baseline scenario. Scenario multipliers are applied afterwards and preserve relative coherence.</Note></div>
        </Card>
      </div>
    </>
  );
}
