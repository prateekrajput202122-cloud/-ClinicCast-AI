import { useMemo, useState } from 'react';
import { Download, Info, ShieldAlert } from 'lucide-react';
import { BarChart, LineChart } from '../components/Charts';
import { Badge, Button, Card, EmptyState, Note, SectionHeader, Select, Stat, Table } from '../components/ui';
import { MODEL_DESCRIPTIONS, MODEL_NAMES } from '../lib/constants';
import { modelComparisonRows } from '../lib/forecast';
import { downloadBacktestCSV, downloadFoldCSV, downloadForecastCSV, downloadModelComparisonCSV, downloadPNG } from '../lib/reports';
import { useApp } from '../lib/store';
import { fmtInt, fmtNum, fmtPct, isoDay } from '../lib/utils';

function NoPipeline() {
  const { setView, loadDemo, loading } = useApp();
  return <EmptyState title="Pipeline not run" description="Load a dataset and run the complete backtesting and forecasting pipeline to see real model results."
    action={<Button variant="primary" disabled={loading.active} onClick={() => { setView('upload'); loadDemo(); }}>Load demo & run pipeline</Button>} />;
}

export function ForecastModelsPage() {
  const { pipeline, notify } = useApp();
  const [metric, setMetric] = useState('opd');
  const seg = useMemo(() => pipeline?.segments.find(s => s.level === 'network' && s.metric === metric), [pipeline, metric]);
  const fits = pipeline && seg ? pipeline.modelFits[seg.key] ?? [] : [];
  const hist = seg?.series.values.slice(-52) ?? [];
  const histWeeks = seg?.series.weeks.slice(-52) ?? [];
  const fw = pipeline?.futureWeeks ?? [];
  const labels = [...histWeeks.map(w => isoDay(w).slice(5)), ...fw.map(w => isoDay(w).slice(5))];
  const colors: Record<string, string> = { 'Seasonal Naive': '#94a3b8', SARIMA: '#1d4ed8', ETS: '#0d9488', Prophet: '#7c3aed', 'Machine Learning': '#e07a3f' };

  if (!pipeline || !seg) return <><SectionHeader title="Forecast Models" /><NoPipeline /></>;
  return (
    <>
      <SectionHeader eyebrow="Model laboratory" title="Forecast Models" description="Five independently implemented methods. Every fit, diagnostic and fallback shown below is computed from the loaded weekly series — no hardcoded accuracy."
        actions={<Select value={metric} options={[{ value: 'opd', label: 'OPD Visits' }, { value: 'admissions', label: 'Admissions' }, { value: 'lab', label: 'Lab Tests' }, { value: 'billing', label: 'Billing' }]} onChange={setMetric} />} />

      <Card title="13-week model forecast comparison" subtitle={`Network ${metric} · historical 52 weeks plus all five model forecasts`}
        right={<Button size="sm" icon={<Download size={13} />} onClick={async () => { await downloadPNG('models-preview', 'cliniccast_model_forecasts.png'); notify('Model comparison PNG downloaded.'); }}>PNG</Button>}>
        <LineChart id="models-preview" labels={labels} height={340}
          series={[{ name: 'History', values: [...hist, ...Array(fw.length).fill(null)], color: '#0f2a4a', width: 2.2 },
            ...fits.map(f => ({ name: f.name, values: [...Array(hist.length).fill(null), ...f.forecast], color: colors[f.name], dashed: true, width: 1.8 }))]}
          dividers={[{ index: hist.length - 1, label: 'forecast start' }]} />
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {MODEL_NAMES.map(name => {
          const fit = fits.find(f => f.name === name);
          return (
            <Card key={name} title={name} subtitle={MODEL_DESCRIPTIONS[name].slice(0, 105) + '…'}
              right={<Badge tone={fit?.fallback ? 'amber' : 'teal'}>{fit?.fallback ? 'Fallback' : 'Executed'}</Badge>}>
              <p className="text-[11.5px] leading-relaxed text-[#5c6f88]">{MODEL_DESCRIPTIONS[name]}</p>
              {fit ? (
                <>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {Object.entries(fit.diagnostics).slice(0, 6).map(([k, v]) => (
                      <Stat key={k} label={k.replace(/_/g, ' ')} value={typeof v === 'number' ? fmtNum(v, 2) : String(v).slice(0, 22)} />
                    ))}
                  </div>
                  {fit.fallback && <div className="mt-3"><Note tone="warn">{fit.fallback}</Note></div>}
                  {fit.featureImportance && (
                    <div className="mt-3">
                      <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#8a9bb0]">Feature importance (split gain %)</p>
                      <BarChart categories={fit.featureImportance.map(f => f.name)} horizontal
                        series={[{ name: 'Gain %', values: fit.featureImportance.map(f => f.value), color: '#e07a3f' }]} height={210} formatY={v => `${fmtNum(v, 0)}%`} />
                    </div>
                  )}
                  <p className="mt-2 text-[10.5px] text-[#8a9bb0]">Residual SD {fmtNum(Math.sqrt(fit.residuals.reduce((a, r) => a + r * r, 0) / Math.max(1, fit.residuals.length)), 2)} · {fit.residuals.length} calibration residuals</p>
                </>
              ) : <div className="mt-3"><Note tone="warn">Model disabled in Settings.</Note></div>}
            </Card>
          );
        })}
      </div>

      <div className="mt-4"><Note tone="info"><strong>Implementation transparency:</strong> the browser engine fits real least-squares seasonal ARIMA, grid-searched Holt-Winters, Fourier/holiday ridge regression and gradient-boosted trees. The downloadable Python project uses statsmodels SARIMAX, statsmodels ETS, Prophet, LightGBM/XGBoost and scikit-learn with documented RandomForest fallbacks.</Note></div>
    </>
  );
}

export function BacktestingPage() {
  const { pipeline, notify } = useApp();
  const [segmentKey, setSegmentKey] = useState('');
  const options = useMemo(() => pipeline?.selections.map(s => ({ value: s.segmentKey, label: s.segmentLabel })) ?? [], [pipeline]);
  const key = segmentKey || options[0]?.value || '';
  const sel = pipeline?.selections.find(s => s.segmentKey === key);
  const bts = useMemo(() => pipeline?.backtests.filter(b => b.segmentKey === key) ?? [], [pipeline, key]);
  const chosen = bts.find(b => b.modelName === sel?.selected) ?? bts[0];
  const comparison = useMemo(() => pipeline ? modelComparisonRows(pipeline.selections, pipeline.backtests) : [], [pipeline]);

  if (!pipeline) return <><SectionHeader title="Backtesting" /><NoPipeline /></>;
  const t = pipeline.targetStatus;
  return (
    <>
      <SectionHeader eyebrow="Validation" title="Backtesting & Model Selection" description="Expanding-window rolling-origin validation with a 13-week horizon. Training data always precedes the origin; recursive forecast features never see future values."
        actions={<>
          <Button icon={<Download size={14} />} onClick={() => { downloadBacktestCSV(pipeline); notify('Backtesting CSV downloaded.'); }}>Results CSV</Button>
          <Button icon={<Download size={14} />} onClick={() => { downloadFoldCSV(pipeline); notify('Fold-level CSV downloaded.'); }}>Folds CSV</Button>
          <Button variant="primary" icon={<Download size={14} />} onClick={() => { downloadModelComparisonCSV(pipeline); notify('Model comparison CSV downloaded.'); }}>Comparison CSV</Button>
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Stat label="Eligible segments" value={String(t.eligibleSegments)} />
        <Stat label="Beat seasonal naive" value={fmtPct(t.beatNaivePct)} tone={t.targetMet ? 'text-[#0d9488]' : 'text-[#b45309]'} />
        <Stat label="Target ≥ 70%" value={t.targetMet ? 'MET' : 'MISSED'} tone={t.targetMet ? 'text-[#0d9488]' : 'text-[#b91c1c]'} />
        <Stat label="MAPE < 15%" value={`${t.mapeBelow15} / ${t.eligibleSegments}`} />
        <Stat label="Mean signed bias" value={fmtPct(t.meanBias)} />
        <Stat label="Holdout weeks" value={fmtInt(t.totalFolds)} />
      </div>

      <div className="mt-4"><Note tone={t.targetMet ? 'success' : 'warn'}>
        {t.targetMet ? 'The programme target of beating seasonal naive on at least 70% of eligible segments is met.' : `The 70% target is missed (${fmtPct(t.beatNaivePct)}). These are actual measured results and are displayed unchanged.`}
        {' '}MAPE excludes {t.exclusions} zero-actual observations; WAPE, MAE, RMSE, bias (%) and stability are reported for every eligible model/segment.
      </Note></div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Holdout actual vs forecast" subtitle={sel ? `${sel.segmentLabel} · ${sel.selected}` : 'Select a segment'}
          right={<Select value={key} options={options} onChange={setSegmentKey} className="w-[240px]" />}>
          {chosen && <LineChart id="backtest-fold-chart" labels={chosen.folds.map(f => isoDay(f.week).slice(5))} height={300}
            series={[{ name: 'Actual', values: chosen.folds.map(f => f.actual), color: '#0f2a4a', width: 2 }, { name: 'Forecast', values: chosen.folds.map(f => f.forecast), color: '#1d4ed8', dashed: true }]} />}
          <div className="mt-2 flex justify-end"><Button size="sm" icon={<Download size={13} />} onClick={async () => { await downloadPNG('backtest-fold-chart', 'cliniccast_backtesting_chart.png'); notify('Backtesting PNG downloaded.'); }}>Export chart PNG</Button></div>
        </Card>
        <Card title="Model error by method" subtitle="WAPE (%) on the selected segment; lower is better">
          <BarChart id="backtest-wape" categories={bts.map(b => b.modelName)} horizontal
            series={[{ name: 'WAPE %', values: bts.map(b => Number.isFinite(b.wape) ? b.wape : 0), color: '#0d9488' }]} height={300} formatY={v => `${fmtNum(v, 1)}%`} />
          <Table maxHeight={190} columns={[
            { key: 'modelName', label: 'Model' }, { key: 'wape', label: 'WAPE', align: 'right', render: r => fmtPct(Number(r.wape)) },
            { key: 'mape', label: 'MAPE', align: 'right', render: r => fmtPct(Number(r.mape)) },
            { key: 'bias', label: 'Bias', align: 'right', render: r => fmtPct(Number(r.bias)) },
            { key: 'score', label: 'Score', align: 'right', render: r => fmtNum(Number(r.score), 2) },
            { key: 'eligible', label: 'Eligible', render: r => <Badge tone={r.eligible ? 'teal' : 'gray'}>{r.eligible ? 'yes' : 'no'}</Badge> },
          ]} rows={bts.map(b => ({ ...b, eligible: b.eligible ? 'yes' : 'no' }))} />
        </Card>
      </div>

      <Card className="mt-4" title="Model selection by segment" subtitle="Selection score = WAPE + 0.15 × |bias| + 0.25 × fold-WAPE stability">
        <Table maxHeight={420} columns={[
          { key: 'segment', label: 'Segment' }, { key: 'metric', label: 'Metric' },
          { key: 'selected_model', label: 'Selected model' },
          { key: 'selected_wape_pct', label: 'WAPE', align: 'right', render: r => r.selected_wape_pct === '' ? '—' : fmtPct(Number(r.selected_wape_pct)) },
          { key: 'seasonal_naive_wape_pct', label: 'Naive WAPE', align: 'right', render: r => r.seasonal_naive_wape_pct === '' ? '—' : fmtPct(Number(r.seasonal_naive_wape_pct)) },
          { key: 'beats_seasonal_naive', label: 'Beats naive', render: r => <Badge tone={r.beats_seasonal_naive === 'yes' ? 'teal' : 'gray'}>{String(r.beats_seasonal_naive)}</Badge> },
          { key: 'reliability', label: 'Reliability', render: r => <Badge tone={r.reliability === 'High' ? 'teal' : r.reliability === 'Medium' ? 'amber' : 'red'}>{String(r.reliability)}</Badge> },
        ]} rows={comparison} />
      </Card>
    </>
  );
}

export function ForecastExplorerPage() {
  const { pipeline, notify } = useApp();
  const [key, setKey] = useState('');
  const options = useMemo(() => pipeline?.segments.map(s => ({ value: s.key, label: `${s.label}` })) ?? [], [pipeline]);
  const segKey = key || options.find(o => o.label.includes('Network · OPD'))?.value || options[0]?.value || '';
  const rows = useMemo(() => pipeline?.forecasts.filter(f => f.segmentKey === segKey && f.scenario_name === 'Baseline').sort((a, b) => a.forecast_week.localeCompare(b.forecast_week)) ?? [], [pipeline, segKey]);
  const sel = pipeline?.selections.find(s => s.segmentKey === segKey);
  const first = rows[0];
  const hist = first?.history ?? [];
  const histLabels = (first?.historyWeeks ?? []).map(w => isoDay(w).slice(5));
  const labels = [...histLabels, ...rows.map(r => r.forecast_week.slice(5))];
  const pad = (arr: number[]) => [...Array(hist.length).fill(NaN), ...arr];

  if (!pipeline) return <><SectionHeader title="Forecast Explorer" /><NoPipeline /></>;
  return (
    <>
      <SectionHeader eyebrow="13-week outlook" title="Forecast Explorer" description="Exactly 13 future Monday-start weeks for every eligible segment, with 80% and 95% prediction intervals calibrated from rolling-origin residuals."
        actions={<>
          <Select value={segKey} options={options} onChange={setKey} className="w-[300px]" />
          <Button variant="primary" icon={<Download size={14} />} onClick={() => { downloadForecastCSV(pipeline.forecasts); notify('Forecast CSV downloaded (13 weeks × all segments).'); }}>Forecast CSV</Button>
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Selected model" value={sel?.selected ?? '—'} />
        <Stat label="WAPE" value={fmtPct(sel?.wape ?? NaN)} />
        <Stat label="Bias" value={fmtPct(sel?.bias ?? NaN)} />
        <Stat label="Reliability" value={sel?.reliability ?? '—'} tone={sel?.reliability === 'High' ? 'text-[#0d9488]' : sel?.reliability === 'Low' ? 'text-[#b91c1c]' : 'text-[#b45309]'} />
        <Stat label="Future weeks" value={String(rows.length)} />
      </div>

      <Card className="mt-4" title="History, forecast and prediction intervals" subtitle={first ? `${first.hospital_id} · ${first.department} · ${first.service_type} · ${first.diagnosis_group}` : ''}
        right={<Button size="sm" icon={<Download size={13} />} onClick={async () => { await downloadPNG('forecast-explorer-chart', 'cliniccast_forecast_chart.png'); notify('Forecast PNG downloaded.'); }}>PNG</Button>}>
        <LineChart id="forecast-explorer-chart" labels={labels} height={360}
          series={[{ name: 'History', values: [...hist, ...Array(rows.length).fill(null)], color: '#1d4ed8', width: 2 },
            { name: 'Point forecast', values: [...Array(hist.length).fill(null), ...rows.map(r => r.forecast_value)], color: '#0d9488', width: 2.4, dashed: true }]}
          bands={[{ name: '95%', lower: pad(rows.map(r => r.lower_95)), upper: pad(rows.map(r => r.upper_95)), color: '#0d9488' },
            { name: '80%', lower: pad(rows.map(r => r.lower_80)), upper: pad(rows.map(r => r.upper_80)), color: '#1d4ed8' }]}
          dividers={[{ index: hist.length - 1, label: 'forecast start' }]} />
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="13-week forecast table" subtitle="Count forecasts are clipped at zero; billing is non-negative">
          <Table maxHeight={400} columns={[
            { key: 'forecast_week', label: 'Week' }, { key: 'forecast_value', label: 'Point', align: 'right', render: r => fmtNum(Number(r.forecast_value), 1) },
            { key: 'lower_80', label: '80% L', align: 'right', render: r => fmtNum(Number(r.lower_80), 1) },
            { key: 'upper_80', label: '80% U', align: 'right', render: r => fmtNum(Number(r.upper_80), 1) },
            { key: 'lower_95', label: '95% L', align: 'right', render: r => fmtNum(Number(r.lower_95), 1) },
            { key: 'upper_95', label: '95% U', align: 'right', render: r => fmtNum(Number(r.upper_95), 1) },
            { key: 'model_name', label: 'Model' },
            { key: 'forecast_reliability', label: 'Reliability', render: r => <Badge tone={r.forecast_reliability === 'High' ? 'teal' : r.forecast_reliability === 'Medium' ? 'amber' : 'red'}>{String(r.forecast_reliability)}</Badge> },
          ]} rows={rows.map(r => ({ ...r }))} />
        </Card>
        <Card title="Reliability assessment" subtitle="Coverage, error, bias, volume, interval width and stability">
          <div className="mb-3"><Badge tone={sel?.reliability === 'High' ? 'teal' : sel?.reliability === 'Medium' ? 'amber' : 'red'}>{sel?.reliability ?? '—'} reliability</Badge></div>
          <ul className="space-y-2">
            {(sel?.reasons ?? []).map((r, i) => (
              <li key={i} className="flex gap-2 rounded-lg bg-[#fafcff] px-3 py-2 text-[11px] leading-relaxed text-[#5c6f88]">
                {i === 0 && !r.includes('Adequate') ? <ShieldAlert size={13} className="mt-0.5 shrink-0 text-[#b45309]" /> : <Info size={13} className="mt-0.5 shrink-0 text-[#1d4ed8]" />}{r}
              </li>
            ))}
          </ul>
          <div className="mt-3"><Note tone="info">Unreliable forecasts may be caused by sparse data, outbreaks, missing observations or changing operations. Intervals widen with horizon via residual-based sqrt(h) inflation.</Note></div>
        </Card>
      </div>
    </>
  );
}
