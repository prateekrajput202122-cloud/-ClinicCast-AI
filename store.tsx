import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { ALL_FILTERS, createSeriesBuilder, type SeriesBuilder } from './aggregation';
import { DEFAULT_HOLIDAYS, MODEL_NAMES } from './constants';
import { cleanData } from './cleaning';
import { buildRawFromRows, parseUploadFile, type ParsedUpload } from './upload';
import { generateSynthetic } from './synthetic';
import { runPipeline } from './forecast';
import { applyScenario, DEFAULT_SCENARIO } from './scenarios';
import type { CleanData, Filters, Pipeline, QualityReport, RawData, SavedScenario, ScenarioConfig, Settings, UploadState } from './types';
import { uniqueId } from './utils';

export const DEFAULT_SETTINGS: Settings = {
  seed: 20261207, records: 500000, horizon: 13, origins: 3, minObservedWeeks: 26,
  avgStay: 5.2, occupancy: 0.82, existingBeds: 420,
  doctorThroughput: 140, nurseHoursPerAdmission: 14, nurseHoursWeek: 40,
  testsPerTechWeek: 320, supportThroughput: 260, followUpPct: 18, callsPerStaffWeek: 210,
  labCapacity: 4500, reconcileMethod: 'MinT-style',
  holidays: DEFAULT_HOLIDAYS,
  enabledModels: Object.fromEntries(MODEL_NAMES.map(m => [m, true])) as Settings['enabledModels'],
};

type ViewId = 'overview' | 'upload' | 'quality' | 'eda' | 'decomposition' | 'models' | 'backtesting' | 'forecast' | 'scenarios' | 'planning' | 'reconciliation' | 'reports' | 'documentation' | 'settings';

interface Loading { active: boolean; label: string; pct: number }

interface AppState {
  view: ViewId;
  setView: (v: ViewId) => void;
  raw: RawData | null;
  clean: CleanData | null;
  quality: QualityReport | null;
  builder: SeriesBuilder | null;
  pipeline: Pipeline | null;
  settings: Settings;
  setSettings: (patch: Partial<Settings>) => void;
  filters: Filters;
  setFilters: (patch: Partial<Filters>) => void;
  scenarioConfig: ScenarioConfig;
  setScenarioConfig: (patch: Partial<ScenarioConfig>) => void;
  savedScenarios: SavedScenario[];
  upload: UploadState | null;
  parsedUpload: ParsedUpload | null;
  loading: Loading;
  toast: string | null;
  notify: (msg: string) => void;
  loadDemo: (records?: number) => Promise<void>;
  runPipelineNow: () => Promise<void>;
  handleUpload: (file: File) => Promise<void>;
  applyUpload: (mapping: Record<string, string>) => Promise<void>;
  reset: () => Promise<void>;
  deleteData: () => void;
  saveScenario: () => void;
  removeScenario: (id: string) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [view, setView] = useState<ViewId>('overview');
  const [raw, setRaw] = useState<RawData | null>(null);
  const [clean, setClean] = useState<CleanData | null>(null);
  const [quality, setQuality] = useState<QualityReport | null>(null);
  const [builder, setBuilder] = useState<SeriesBuilder | null>(null);
  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [filters, setFiltersState] = useState<Filters>(ALL_FILTERS);
  const [scenarioConfig, setScenarioConfigState] = useState<ScenarioConfig>(DEFAULT_SCENARIO);
  const [savedScenarios, setSavedScenarios] = useState<SavedScenario[]>([]);
  const [upload, setUpload] = useState<UploadState | null>(null);
  const [parsedUpload, setParsedUpload] = useState<ParsedUpload | null>(null);
  const [loading, setLoading] = useState<Loading>({ active: false, label: '', pct: 0 });
  const [toast, setToast] = useState<string | null>(null);
  const busy = useRef(false);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4200);
  }, []);
  const progress = useCallback((pct: number, label: string) => setLoading({ active: true, label, pct }), []);
  const setSettings = useCallback((patch: Partial<Settings>) => setSettingsState(s => ({ ...s, ...patch })), []);
  const setFilters = useCallback((patch: Partial<Filters>) => setFiltersState(s => ({ ...s, ...patch })), []);
  const setScenarioConfig = useCallback((patch: Partial<ScenarioConfig>) => setScenarioConfigState(s => ({ ...s, ...patch })), []);

  const execute = useCallback(async (c: CleanData, s: Settings, sc: ScenarioConfig) => {
    const b = createSeriesBuilder(c, s.holidays, []);
    setBuilder(() => b);
    const p = await runPipeline(c, s, b, sc, (pct, label) => progress(10 + Math.round(pct * 0.9), label));
    setPipeline(p);
    return p;
  }, [progress]);

  const loadDemo = useCallback(async (records?: number) => {
    if (busy.current) return;
    busy.current = true;
    try {
      setLoading({ active: true, label: 'Generating reproducible synthetic history', pct: 2 });
      const cfg = { ...settings, records: records ?? settings.records };
      const r = await generateSynthetic(cfg, (pct, label) => progress(Math.round(pct * 0.55), label));
      const { clean: c, quality: q } = await cleanData(r, (pct, label) => progress(55 + Math.round(pct * 0.35), label));
      setRaw(r); setClean(c); setQuality(q); setUpload(null); setParsedUpload(null);
      setSettings({ records: cfg.records });
      await execute(c, cfg, scenarioConfig);
      setLoading({ active: false, label: '', pct: 100 });
      notify(`Loaded ${r.n.toLocaleString('en-IN')} records and completed the full forecasting pipeline.`);
    } catch (e) {
      setLoading({ active: false, label: '', pct: 0 });
      notify(`Error: ${String(e)}`);
    } finally { busy.current = false; }
  }, [settings, scenarioConfig, execute, progress, notify]);

  const runPipelineNow = useCallback(async () => {
    if (!clean || busy.current) { notify('Load data before running the pipeline.'); return; }
    busy.current = true;
    try { await execute(clean, settings, scenarioConfig); notify('Pipeline re-run complete with current settings.'); }
    catch (e) { notify(`Pipeline error: ${String(e)}`); }
    finally { setLoading({ active: false, label: '', pct: 100 }); busy.current = false; }
  }, [clean, settings, scenarioConfig, execute, notify]);

  const handleUpload = useCallback(async (file: File) => {
    try {
      setLoading({ active: true, label: 'Parsing uploaded file', pct: 20 });
      const parsed = await parseUploadFile(file);
      setParsedUpload(parsed);
      setUpload({
        fileName: parsed.fileName, headers: parsed.headers, rows: parsed.rows,
        mapping: parsed.mapping, preview: parsed.rows.slice(0, 6),
      });
      setLoading({ active: false, label: '', pct: 100 });
      notify(`Parsed ${parsed.rows.length.toLocaleString('en-IN')} rows from ${parsed.fileName}. Review column mapping, then apply.`);
    } catch (e) { setLoading({ active: false, label: '', pct: 0 }); notify(`Upload failed: ${String(e)}`); }
  }, [notify]);

  const applyUpload = useCallback(async (mapping: Record<string, string>) => {
    if (!parsedUpload || busy.current) return;
    busy.current = true;
    try {
      setLoading({ active: true, label: 'Mapping columns', pct: 5 });
      const p = { ...parsedUpload, mapping };
      const r = await buildRawFromRows(p, (pct, label) => progress(Math.round(pct * 0.5), label));
      const { clean: c, quality: q } = await cleanData(r, (pct, label) => progress(50 + Math.round(pct * 0.35), label));
      setRaw(r); setClean(c); setQuality(q); setUpload(null);
      await execute(c, settings, scenarioConfig);
      setLoading({ active: false, label: '', pct: 100 });
      notify(`Upload applied: ${r.n.toLocaleString('en-IN')} records cleaned and forecast.`);
    } catch (e) { setLoading({ active: false, label: '', pct: 0 }); notify(`Mapping failed: ${String(e)}`); }
    finally { busy.current = false; }
  }, [parsedUpload, settings, scenarioConfig, execute, progress, notify]);

  const reset = useCallback(async () => {
    setPipeline(null); setRaw(null); setClean(null); setQuality(null); setBuilder(null);
    setFilters(ALL_FILTERS); setScenarioConfig(DEFAULT_SCENARIO); setSavedScenarios([]);
    setSettings(DEFAULT_SETTINGS);
    setUpload(null); setParsedUpload(null);
    notify('Workspace reset to defaults. Reload demo data to continue.');
  }, [notify, setFilters, setScenarioConfig, setSettings]);

  const deleteData = useCallback(() => {
    setPipeline(null); setRaw(null); setClean(null); setQuality(null); setBuilder(null);
    setUpload(null); setParsedUpload(null); setSavedScenarios([]);
    notify('All in-memory records, uploads and derived outputs deleted. Nothing was transmitted.');
  }, [notify]);

  const saveScenario = useCallback(() => {
    if (!pipeline) { notify('Run the pipeline before saving a scenario.'); return; }
    const impacts = applyScenario(pipeline.forecasts, scenarioConfig, settings).impacts;
    const item: SavedScenario = { id: uniqueId(), name: scenarioConfig.name || `Scenario ${savedScenarios.length + 1}`, config: { ...scenarioConfig }, impacts, savedAt: Date.now() };
    setSavedScenarios(s => [...s, item]);
    notify(`Saved scenario "${item.name}".`);
  }, [pipeline, scenarioConfig, settings, savedScenarios.length, notify]);

  const removeScenario = useCallback((id: string) => setSavedScenarios(s => s.filter(x => x.id !== id)), []);

  const value = useMemo<AppState>(() => ({
    view, setView, raw, clean, quality, builder, pipeline, settings, setSettings,
    filters, setFilters, scenarioConfig, setScenarioConfig, savedScenarios, upload, parsedUpload,
    loading, toast, notify, loadDemo, runPipelineNow, handleUpload, applyUpload, reset, deleteData,
    saveScenario, removeScenario,
  }), [view, raw, clean, quality, builder, pipeline, settings, setSettings, filters, setFilters,
    scenarioConfig, setScenarioConfig, savedScenarios, upload, parsedUpload, loading, toast, notify,
    loadDemo, runPipelineNow, handleUpload, applyUpload, reset, deleteData, saveScenario, removeScenario]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp must be used inside AppProvider');
  return c;
}

export type { ViewId };
