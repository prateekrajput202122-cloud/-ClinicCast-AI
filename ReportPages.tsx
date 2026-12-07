import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, FileArchive, FileCode2, FileImage, FileText, Play, Trash2 } from 'lucide-react';
import { LineChart } from '../components/Charts';
import { Badge, Button, Card, EmptyState, Note, NumberField, SectionHeader, Select, Stat, Table, Toggle } from '../components/ui';
import { DEFAULT_HOLIDAYS, MODEL_NAMES } from '../lib/constants';
import {
  downloadBacktestCSV, downloadForecastCSV, downloadFoldCSV, downloadMemoPDF, downloadModelComparisonCSV,
  downloadNotebook, downloadPlanningCSV, downloadPNG, downloadPythonFile, downloadPythonZip,
  downloadQualityCSV, downloadReconciliationCSV, downloadSavedScenariosCSV, downloadScenarioCSV,
  downloadWeeklyCSV,
} from '../lib/reports';
import { applyScenario } from '../lib/scenarios';
import { useApp } from '../lib/store';
import { fmtInt, fmtNum, fmtPct, isoDay } from '../lib/utils';

interface DownloadItem { id: string; label: string; detail: string; icon: React.ReactNode; run: () => unknown; group: string }

export function ReportsPage() {
  const { pipeline, quality, builder, settings, scenarioConfig, savedScenarios, notify } = useApp();
  const [done, setDone] = useState<Record<string, boolean>>({});
  const net = useMemo(() => builder ? builder({ hospital: -1, department: -1, diagnosis: -1, service: -1 }, 'opd') : null, [builder]);
  const netFc = useMemo(() => pipeline?.forecasts.filter(f => f.scenario_name === 'Baseline' && f.metric === 'opd' && f.hospital_id === 'ALL' && f.department === 'All Departments' && f.diagnosis_group === 'All Diagnoses').sort((a, b) => a.forecast_week.localeCompare(b.forecast_week)) ?? [], [pipeline]);
  const bt = useMemo(() => pipeline?.backtests.find(b => b.eligible && b.folds.length > 12) ?? pipeline?.backtests[0], [pipeline]);
  const scenario = useMemo(() => pipeline ? applyScenario(pipeline.forecasts, scenarioConfig, settings) : null, [pipeline, scenarioConfig, settings]);

  const items: DownloadItem[] = [
    { id: 'forecast', group: 'CSV data', label: 'Forecast CSV', detail: '13 weeks × all eligible segments, required 13 columns', icon: <FileText size={15} />, run: () => pipeline && downloadForecastCSV(pipeline.forecasts) },
    { id: 'weekly', group: 'CSV data', label: 'Cleaned weekly data CSV', detail: 'Continuous Monday–Sunday OPD weekly series', icon: <FileText size={15} />, run: () => net && downloadWeeklyCSV(net) },
    { id: 'quality', group: 'CSV data', label: 'Data quality CSV', detail: 'Summary, issue register and column missingness', icon: <FileText size={15} />, run: () => quality && downloadQualityCSV(quality) },
    { id: 'backtest', group: 'CSV data', label: 'Backtesting results CSV', detail: 'MAPE, WAPE, MAE, RMSE, bias, stability, exclusions', icon: <FileText size={15} />, run: () => pipeline && downloadBacktestCSV(pipeline) },
    { id: 'folds', group: 'CSV data', label: 'Backtesting folds CSV', detail: 'Every rolling-origin holdout observation', icon: <FileText size={15} />, run: () => pipeline && downloadFoldCSV(pipeline) },
    { id: 'comparison', group: 'CSV data', label: 'Model comparison CSV', detail: 'Selected model per segment with naive benchmark', icon: <FileText size={15} />, run: () => pipeline && downloadModelComparisonCSV(pipeline) },
    { id: 'reconciliation', group: 'CSV data', label: 'Reconciliation CSV', detail: 'Before / after values across the hierarchy', icon: <FileText size={15} />, run: () => pipeline && downloadReconciliationCSV(pipeline) },
    { id: 'scenario', group: 'CSV data', label: 'Scenario CSV', detail: 'Active what-if scenario weekly impacts', icon: <FileText size={15} />, run: () => scenario && downloadScenarioCSV(scenario.impacts, scenarioConfig.name) },
    { id: 'scenarios-all', group: 'CSV data', label: 'Saved scenario comparison CSV', detail: 'All saved scenarios side by side', icon: <FileText size={15} />, run: () => downloadSavedScenariosCSV(savedScenarios) },
    { id: 'planning', group: 'CSV data', label: 'Resource planning CSV', detail: 'Weekly beds, staffing, lab, calls and actions', icon: <FileText size={15} />, run: () => pipeline && downloadPlanningCSV(pipeline, settings) },
    { id: 'notebook', group: 'Code & documents', label: 'Executable Jupyter notebook', detail: 'Complete pipeline: cleaning → models → exports', icon: <FileCode2 size={15} />, run: () => downloadNotebook() },
    { id: 'pdf', group: 'Code & documents', label: 'Two-page planning memo PDF', detail: 'Executive summary, risks and capacity recommendations', icon: <FileText size={15} />, run: () => pipeline && quality && downloadMemoPDF(pipeline, quality, settings) },
    { id: 'png-forecast', group: 'Code & documents', label: 'Forecast chart PNG', detail: 'History, 13-week forecast and intervals', icon: <FileImage size={15} />, run: () => downloadPNG('report-forecast-chart', 'cliniccast_forecast_chart.png') },
    { id: 'png-backtest', group: 'Code & documents', label: 'Backtesting chart PNG', detail: 'Actual vs forecast holdout weeks', icon: <FileImage size={15} />, run: () => downloadPNG('report-backtest-chart', 'cliniccast_backtesting_chart.png') },
    { id: 'zip', group: 'Code & documents', label: 'Complete Python project ZIP', detail: 'Streamlit app, modular source, requirements, README, tests, notebook', icon: <FileArchive size={15} />, run: () => downloadPythonZip() },
  ];

  const groups = [...new Set(items.map(i => i.group))];
  const trigger = async (item: DownloadItem) => {
    try { await item.run(); setDone(d => ({ ...d, [item.id]: true })); notify(`${item.label} generated from live calculated outputs.`); }
    catch (e) { notify(`Could not generate ${item.label}: ${String(e)}`); }
  };

  if (!pipeline || !quality || !net) return <><SectionHeader title="Reports & Deliverables" /><EmptyState title="No outputs yet" description="Run the pipeline to generate all downloadable deliverables." /></>;

  const hist = net.values.slice(-52), histWeeks = net.weeks.slice(-52);
  const labels = [...histWeeks.map(w => isoDay(w).slice(5)), ...netFc.map(r => r.forecast_week.slice(5))];
  const pad = (a: number[]) => [...Array(hist.length).fill(NaN), ...a];

  return (
    <>
      <SectionHeader eyebrow="Deliverables" title="Reports & Downloads" description="Every file is generated at click time from the live in-memory pipeline outputs. No pre-baked numbers, no sample placeholders."
        actions={<Button variant="primary" icon={<Download size={14} />} onClick={async () => { for (const i of items) { try { await i.run(); } catch { /* continue */ } } setDone(Object.fromEntries(items.map(i => [i.id, true]))); notify('All deliverables generated.'); }}>Generate all deliverables</Button>} />

      {groups.map(group => (
        <div key={group} className="mb-4">
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[#8a9bb0]">{group}</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {items.filter(i => i.group === group).map(item => (
              <button key={item.id} onClick={() => trigger(item)} className="flex items-start gap-3 rounded-xl border border-[#e3eaf3] bg-white p-4 text-left shadow-[0_1px_3px_rgba(15,42,74,0.04)] transition-colors hover:border-[#1d4ed8] hover:bg-[#f8fbff]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eaf1ff] text-[#1d4ed8]">{item.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold text-[#0f2a4a]">{item.label}{done[item.id] && <CheckCircle2 size={13} className="text-[#0d9488]" />}</span>
                  <span className="mt-1 block text-[10.5px] leading-relaxed text-[#7b8ca3]">{item.detail}</span>
                </span>
                <Download size={14} className="mt-1 shrink-0 text-[#8a9bb0]" />
              </button>
            ))}
          </div>
        </div>
      ))}

      <Card className="mt-2" title="Individual Python source files" subtitle="Fetch the exact modular source shipped in the project ZIP">
        <div className="flex flex-wrap gap-2">
          {['streamlit_app.py', 'cliniccast/data_generator.py', 'cliniccast/preprocessing.py', 'cliniccast/diagnosis.py', 'cliniccast/aggregation.py', 'cliniccast/analysis.py', 'cliniccast/models.py', 'cliniccast/backtesting.py', 'cliniccast/forecasting.py', 'cliniccast/reconciliation.py', 'cliniccast/scenarios.py', 'cliniccast/planning.py', 'cliniccast/reporting.py', 'requirements.txt', 'README.md', 'tests/test_core.py'].map(f => (
            <Button key={f} size="sm" onClick={async () => { await downloadPythonFile(f); notify(`${f} downloaded.`); }}>{f.split('/').pop()}</Button>
          ))}
        </div>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Forecast chart (PNG source)" subtitle="This exact chart is exported as cliniccast_forecast_chart.png">
          <LineChart id="report-forecast-chart" labels={labels} height={280}
            series={[{ name: 'History', values: [...hist, ...Array(netFc.length).fill(null)], color: '#1d4ed8' },
              { name: 'Forecast', values: [...Array(hist.length).fill(null), ...netFc.map(r => r.forecast_value)], color: '#0d9488', dashed: true }]}
            bands={[{ name: '95%', lower: pad(netFc.map(r => r.lower_95)), upper: pad(netFc.map(r => r.upper_95)), color: '#0d9488' }]}
            dividers={[{ index: hist.length - 1, label: 'forecast' }]} />
        </Card>
        <Card title="Backtesting chart (PNG source)" subtitle="Actual vs forecast from a real rolling-origin holdout">
          {bt && <LineChart id="report-backtest-chart" labels={bt.folds.map(f => isoDay(f.week).slice(5))} height={280}
            series={[{ name: 'Actual', values: bt.folds.map(f => f.actual), color: '#0f2a4a' },
              { name: 'Forecast', values: bt.folds.map(f => f.forecast), color: '#1d4ed8', dashed: true }]} />}
        </Card>
      </div>

      <div className="mt-4"><Note tone="info">The notebook and Python ZIP contain the Streamlit implementation of the same pipeline (statsmodels SARIMAX/ETS, Prophet, LightGBM/XGBoost, ReportLab). The deployed browser engine computes equivalent mathematics locally with documented approximations.</Note></div>
    </>
  );
}

export function DocumentationPage() {
  const { settings, pipeline } = useApp();
  return (
    <>
      <SectionHeader eyebrow="Methodology" title="Documentation" description="Complete methodology, formulas, module map, privacy posture and explicit limitations." />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="1. Data generation & management">
          <ul className="space-y-2 text-[11.5px] leading-relaxed text-[#5c6f88]">
            <li>• Reproducible mulberry32 PRNG with seed {settings.seed}; up to 500,000 records across 204 Monday-start weeks (2023-01-02 → 2026-11-29).</li>
            <li>• Four hospitals: Pune Central, Pune East, Pune West, Pune North Community Hospitals.</li>
            <li>• Trend, annual Fourier seasonality, monsoon dengue surges, festival effects, weekday mix and noise.</li>
            <li>• Injected data defects: missing diagnoses/billing/DOB/age/discharge, exact duplicates, invalid dates/ages, negative billing, inconsistent hospital names, free-text abbreviations and typos.</li>
            <li>• CSV/Excel upload with fuzzy automatic column detection and manual mapping; columnar typed arrays and chunked processing for large files.</li>
          </ul>
        </Card>
        <Card title="2. Cleaning rules">
          <ul className="space-y-2 text-[11.5px] leading-relaxed text-[#5c6f88]">
            <li>• Raw arrays are preserved byte-for-byte; cleaned data is a separate derived dataset with a 13-bit flag register.</li>
            <li>• Age derived from date of birth when the recorded age is missing or invalid; never invented.</li>
            <li>• Negative billing is flagged and masked to missing. Invalid dates are flagged, not silently deleted. Missing discharge dates remain visible.</li>
            <li>• Exact duplicates are flagged by a composite business key, not removed.</li>
            <li>• IQR / robust MAD outliers are flagged and retained. Genuine dengue surges are detected and preserved.</li>
          </ul>
        </Card>
        <Card title="3. Diagnosis normalisation">
          <ul className="space-y-2 text-[11.5px] leading-relaxed text-[#5c6f88]">
            <li>• Lowercase, whitespace/punctuation cleaning, abbreviation expansion (dg, fvr, URTI, HTN, DM, GE, PUO…).</li>
            <li>• Safe spelling normalisation: single-edit-distance replacement only when a unique vocabulary candidate exists.</li>
            <li>• Sublinear TF-IDF vectors over unigrams + bigrams with cosine similarity to eight category keyword corpora, plus exact-keyword boosts and confidence from top-two margin.</li>
            <li>• Categories: Dengue, Fever, Respiratory Infections, Gastrointestinal Disorders, Diabetes, Hypertension, Other, Unknown.</li>
            <li>• <strong>Not clinically validated.</strong> Original text and confidence are preserved.</li>
          </ul>
        </Card>
        <Card title="4. Aggregation, EDA & decomposition">
          <ul className="space-y-2 text-[11.5px] leading-relaxed text-[#5c6f88]">
            <li>• Continuous Monday–Sunday weekly series for OPD, admissions, lab tests and billing with hospital / department / diagnosis / service filters.</li>
            <li>• Missing weeks are marked observed=false and linearly interpolated only for model input; genuine zero demand stays observed=true with value 0.</li>
            <li>• STL-style additive decomposition: centred moving average + LOESS trend, zero-mean week-of-year seasonal indices, residuals.</li>
            <li>• Configurable Indian holidays: Diwali, Holi, Dussehra, Ganesh Chaturthi, Independence Day, Republic Day.</li>
          </ul>
        </Card>
        <Card title="5. Models & backtesting">
          <ul className="space-y-2 text-[11.5px] leading-relaxed text-[#5c6f88]">
            <li>• Seasonal Naive (52-week lag), SARIMA (seasonal differencing + AR/seasonal-AR ridge fit + AIC + Ljung-Box), ETS (grid-searched Holt-Winters), Prophet-style Fourier/holiday ridge, ML gradient-boosted trees with Random Forest fallback.</li>
            <li>• ML features: lags 1/2/4/8/13/26/52 where available, rolling mean/std, month/week harmonics, holiday, hospital, service. All features use t−1 or earlier; forecasts are recursive.</li>
            <li>• Expanding-window rolling-origin backtesting, {settings.origins} origins, 13-week horizon. MAPE excludes zero actuals (exclusions reported), WAPE, MAE, RMSE, bias (%) = Σ(F−A)/Σ(A)×100, stability = SD of fold WAPE.</li>
            <li>• Selection score = WAPE + 0.15×|bias| + 0.25×stability. Targets are reported as measured, including misses.</li>
          </ul>
        </Card>
        <Card title="6. Intervals, reconciliation & planning">
          <ul className="space-y-2 text-[11.5px] leading-relaxed text-[#5c6f88]">
            <li>• 80% / 95% intervals from rolling-origin residual quantiles with sqrt(1+h/8) horizon inflation; count forecasts clipped at zero.</li>
            <li>• Reliability = coverage, WAPE, bias, volume, interval width, stability, outliers, missing weeks and recent trend shift.</li>
            <li>• Bottom-up, proportional and MinT-style reconciliation enforce exact coherence across Network → Hospital → Department → Service.</li>
            <li>• Beds = Admissions × LOS ÷ (7 × occupancy). Staffing, lab capacity and follow-up calls use configurable workload standards and aggregated data only.</li>
            <li>• Scenario multipliers are explicit assumptions, never causal claims.</li>
          </ul>
        </Card>
      </div>

      <Card className="mt-4" title="Module architecture" subtitle="Browser engine (TypeScript) and downloadable Python project (Streamlit)">
        <Table maxHeight={330} columns={[{ key: 'browser', label: 'Browser module' }, { key: 'python', label: 'Python module' }, { key: 'role', label: 'Responsibility' }]} rows={[
          { browser: 'lib/synthetic.ts', python: 'cliniccast/data_generator.py', role: 'Reproducible synthetic network generation' },
          { browser: 'lib/cleaning.ts', python: 'cliniccast/preprocessing.py', role: 'Quality flags, age derivation, outlier detection' },
          { browser: 'lib/diagnosis.ts', python: 'cliniccast/diagnosis.py', role: 'Normalisation and TF-IDF classification' },
          { browser: 'lib/aggregation.ts', python: 'cliniccast/aggregation.py', role: 'Continuous weekly aggregation' },
          { browser: 'lib/decomposition.ts', python: 'cliniccast/analysis.py', role: 'STL decomposition and EDA' },
          { browser: 'lib/models.ts', python: 'cliniccast/models.py', role: 'Five forecasting methods' },
          { browser: 'lib/backtest.ts', python: 'cliniccast/backtesting.py', role: 'Rolling-origin validation and selection' },
          { browser: 'lib/forecast.ts', python: 'cliniccast/forecasting.py', role: '13-week forecasts and intervals' },
          { browser: 'lib/reconciliation.ts', python: 'cliniccast/reconciliation.py', role: 'Hierarchical reconciliation' },
          { browser: 'lib/scenarios.ts', python: 'cliniccast/scenarios.py', role: 'What-if simulator' },
          { browser: 'lib/planning.ts', python: 'cliniccast/planning.py', role: 'Resource planning' },
          { browser: 'lib/reports.ts', python: 'cliniccast/reporting.py', role: 'CSV, PDF, PNG, notebook, ZIP exports' },
        ]} />
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Privacy & security">
          <div className="space-y-2 text-[11.5px] leading-relaxed text-[#5c6f88]">
            <p>• All computation is local to the browser. No patient records are transmitted to any external API.</p>
            <p>• Patient_ID is hashed into a numeric column and never displayed in charts, tables or downloads.</p>
            <p>• Every report uses aggregated weekly data. Deletion controls remove raw, cleaned, uploaded and derived state from memory.</p>
            <p>• No cookies, no analytics, no persistent storage of records.</p>
          </div>
        </Card>
        <Card title="Current run facts">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Seed" value={String(settings.seed)} />
            <Stat label="Horizon" value={`${settings.horizon} weeks`} />
            <Stat label="Backtest origins" value={String(settings.origins)} />
            <Stat label="Segments" value={String(pipeline?.segments.length ?? 0)} />
            <Stat label="Forecast rows" value={fmtInt(pipeline?.forecasts.length ?? 0)} />
            <Stat label="Holdout weeks" value={fmtInt(pipeline?.targetStatus.totalFolds ?? 0)} />
            <Stat label="Holiday entries" value={String(settings.holidays.length)} />
            <Stat label="Beat naive" value={fmtPct(pipeline?.targetStatus.beatNaivePct ?? 0)} />
          </div>
          <div className="mt-3"><Note tone="warn">Forecasting supports operational planning; it is not medical advice, clinical decision support or a validated epidemiological model.</Note></div>
        </Card>
      </div>
    </>
  );
}

export function SettingsPage() {
  const { settings, setSettings, runPipelineNow, loading, deleteData, notify } = useApp();
  return (
    <>
      <SectionHeader eyebrow="Configuration" title="Settings" description="Reproducibility, validation, model availability, holiday calendar, planning standards and data deletion."
        actions={<Button variant="primary" icon={<Play size={14} />} disabled={loading.active} onClick={runPipelineNow}>Apply & re-run pipeline</Button>} />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Reproducibility & validation">
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField label="Random seed" value={settings.seed} onChange={v => setSettings({ seed: v })} hint="Re-generate demo data to apply" />
            <NumberField label="Demo records" value={settings.records} min={1000} max={500000} step={1000} onChange={v => setSettings({ records: Math.min(500000, Math.max(1000, v)) })} />
            <NumberField label="Forecast horizon" value={settings.horizon} min={1} max={13} onChange={v => setSettings({ horizon: Math.min(13, Math.max(1, v)) })} hint="Programme specification: 13 weeks" />
            <NumberField label="Rolling origins" value={settings.origins} min={2} max={6} onChange={v => setSettings({ origins: Math.min(6, Math.max(2, v)) })} />
            <NumberField label="Min observed weeks" value={settings.minObservedWeeks} min={8} max={104} onChange={v => setSettings({ minObservedWeeks: v })} />
            <Select label="Reconciliation method" value={settings.reconcileMethod} options={[{ value: 'Bottom-up', label: 'Bottom-up' }, { value: 'Proportional', label: 'Proportional' }, { value: 'MinT-style', label: 'MinT-style' }]} onChange={v => setSettings({ reconcileMethod: v as typeof settings.reconcileMethod })} />
          </div>
        </Card>

        <Card title="Model availability" subtitle="Disabled models are excluded from backtesting and selection">
          <div className="space-y-2">{MODEL_NAMES.map(m => (
            <Toggle key={m} label={m} checked={settings.enabledModels[m]} onChange={v => setSettings({ enabledModels: { ...settings.enabledModels, [m]: v } })} description={m === 'Seasonal Naive' ? 'Recommended as the benchmark; keep enabled' : undefined} />
          ))}</div>
          <div className="mt-3"><Note tone="warn">At least one model must remain enabled. Re-run the pipeline after changing model availability.</Note></div>
        </Card>

        <Card title="Planning standards">
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField label="Average length of stay" value={settings.avgStay} step={0.1} suffix="days" onChange={v => setSettings({ avgStay: v })} />
            <NumberField label="Target occupancy" value={settings.occupancy} step={0.01} min={0.1} max={1} onChange={v => setSettings({ occupancy: Math.min(1, Math.max(0.1, v)) })} />
            <NumberField label="Existing beds" value={settings.existingBeds} onChange={v => setSettings({ existingBeds: v })} />
            <NumberField label="Doctor visits / FTE week" value={settings.doctorThroughput} onChange={v => setSettings({ doctorThroughput: Math.max(1, v) })} />
            <NumberField label="Nurse hours / admission" value={settings.nurseHoursPerAdmission} onChange={v => setSettings({ nurseHoursPerAdmission: v })} />
            <NumberField label="Nurse hours / FTE week" value={settings.nurseHoursWeek} onChange={v => setSettings({ nurseHoursWeek: Math.max(1, v) })} />
            <NumberField label="Tests / technician week" value={settings.testsPerTechWeek} onChange={v => setSettings({ testsPerTechWeek: Math.max(1, v) })} />
            <NumberField label="Support throughput" value={settings.supportThroughput} onChange={v => setSettings({ supportThroughput: Math.max(1, v) })} />
            <NumberField label="Follow-up coverage %" value={settings.followUpPct} min={0} max={100} onChange={v => setSettings({ followUpPct: v })} />
            <NumberField label="Calls / staff week" value={settings.callsPerStaffWeek} onChange={v => setSettings({ callsPerStaffWeek: Math.max(1, v) })} />
            <NumberField label="Lab weekly capacity" value={settings.labCapacity} onChange={v => setSettings({ labCapacity: v })} />
          </div>
        </Card>

        <Card title="Holiday calendar" subtitle={`${settings.holidays.length} configured dates`}
          right={<Button size="sm" onClick={() => { setSettings({ holidays: DEFAULT_HOLIDAYS }); notify('Holiday calendar restored to defaults.'); }}>Restore defaults</Button>}>
          <Table maxHeight={300} columns={[{ key: 'name', label: 'Holiday' }, { key: 'date', label: 'Date' }, { key: 'demand', label: 'Demand %', align: 'right' }, { key: 'capacity', label: 'Capacity %', align: 'right' }]}
            rows={settings.holidays.map(h => ({ name: h.name, date: h.date, demand: fmtNum(h.demandEffect * 100, 0), capacity: fmtNum(h.capacityEffect * 100, 0) }))} />
          <p className="mt-2 text-[10.5px] text-[#8a9bb0]">Editable in full on the Decomposition page.</p>
        </Card>
      </div>

      <Card className="mt-4" title="Data lifecycle" subtitle="Privacy controls">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="danger" icon={<Trash2 size={14} />} onClick={deleteData}>Delete all local data</Button>
          <Badge tone="teal">No external API calls</Badge>
          <Badge tone="gray">No persistent storage</Badge>
          <Badge tone="gray">Aggregate reporting only</Badge>
        </div>
        <div className="mt-3"><Note tone="info">Deleting data clears raw records, cleaned records, uploads, forecasts, scenarios and cached weekly series from memory. Reload demo data or upload a file to start again.</Note></div>
      </Card>
    </>
  );
}
