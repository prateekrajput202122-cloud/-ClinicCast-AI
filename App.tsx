import { useEffect, useRef, useState } from 'react';
import {
  Activity, BarChart3, BookOpen, ClipboardList, Cpu, FileDown, FlaskConical, GitMerge,
  LayoutDashboard, LineChart as LineChartIcon, Menu, Settings as SettingsIcon, ShieldCheck,
  SlidersHorizontal, Upload, Waves, X, Database, Lock, CheckCircle2,
} from 'lucide-react';
import { Button, Progress, Select } from './components/ui';
import { DEPARTMENTS, DIAGNOSIS_GROUPS, HOSPITALS, SERVICES } from './lib/constants';
import { AppProvider, useApp, type ViewId } from './lib/store';
import { fmtInt } from './lib/utils';
import OverviewPage from './pages/OverviewPage';
import { DataQualityPage, DataUploadPage } from './pages/DataPages';
import { DecompositionPage, EdaPage } from './pages/AnalysisPages';
import { BacktestingPage, ForecastExplorerPage, ForecastModelsPage } from './pages/ModelPages';
import { ReconciliationPage, ResourcePlanningPage, ScenariosPage } from './pages/PlanPages';
import { DocumentationPage, ReportsPage, SettingsPage } from './pages/ReportPages';

interface NavItem { id: ViewId; label: string; icon: React.ReactNode; group: string }
const NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={16} />, group: 'Command' },
  { id: 'upload', label: 'Data Upload', icon: <Upload size={16} />, group: 'Data' },
  { id: 'quality', label: 'Data Quality', icon: <ShieldCheck size={16} />, group: 'Data' },
  { id: 'eda', label: 'EDA', icon: <BarChart3 size={16} />, group: 'Analysis' },
  { id: 'decomposition', label: 'Decomposition', icon: <Waves size={16} />, group: 'Analysis' },
  { id: 'models', label: 'Forecast Models', icon: <Cpu size={16} />, group: 'Forecasting' },
  { id: 'backtesting', label: 'Backtesting', icon: <FlaskConical size={16} />, group: 'Forecasting' },
  { id: 'forecast', label: 'Forecast Explorer', icon: <LineChartIcon size={16} />, group: 'Forecasting' },
  { id: 'scenarios', label: 'Scenarios', icon: <SlidersHorizontal size={16} />, group: 'Planning' },
  { id: 'planning', label: 'Resource Planning', icon: <ClipboardList size={16} />, group: 'Planning' },
  { id: 'reconciliation', label: 'Reconciliation', icon: <GitMerge size={16} />, group: 'Planning' },
  { id: 'reports', label: 'Reports', icon: <FileDown size={16} />, group: 'Administration' },
  { id: 'documentation', label: 'Documentation', icon: <BookOpen size={16} />, group: 'Administration' },
  { id: 'settings', label: 'Settings', icon: <SettingsIcon size={16} />, group: 'Administration' },
];

function View() {
  const { view } = useApp();
  switch (view) {
    case 'overview': return <OverviewPage />;
    case 'upload': return <DataUploadPage />;
    case 'quality': return <DataQualityPage />;
    case 'eda': return <EdaPage />;
    case 'decomposition': return <DecompositionPage />;
    case 'models': return <ForecastModelsPage />;
    case 'backtesting': return <BacktestingPage />;
    case 'forecast': return <ForecastExplorerPage />;
    case 'scenarios': return <ScenariosPage />;
    case 'planning': return <ResourcePlanningPage />;
    case 'reconciliation': return <ReconciliationPage />;
    case 'reports': return <ReportsPage />;
    case 'documentation': return <DocumentationPage />;
    case 'settings': return <SettingsPage />;
    default: return <OverviewPage />;
  }
}

function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { view, setView, quality, pipeline } = useApp();
  const groups = [...new Set(NAV.map(n => n.group))];
  return (
    <>
      {open && <div className="fixed inset-0 z-40 bg-[#0f2a4a]/35 lg:hidden" onClick={onClose} />}
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-[248px] flex-col border-r border-[#e3eaf3] bg-white transition-transform duration-200 lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center gap-3 border-b border-[#edf2f8] px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0f2a4a] text-white">
            <Activity size={19} strokeWidth={2.2} />
          </div>
          <div className="min-w-0">
            <p className="text-[14px] font-bold tracking-tight text-[#0f2a4a]">ClinicCast <span className="text-[#0d9488]">AI</span></p>
            <p className="truncate text-[10px] text-[#8a9bb0]">Pune Hospital Network</p>
          </div>
          <button className="ml-auto text-[#8a9bb0] lg:hidden" onClick={onClose}><X size={17} /></button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          {groups.map(g => (
            <div key={g} className="mb-4">
              <p className="mb-1.5 px-2 text-[9.5px] font-bold uppercase tracking-[0.15em] text-[#a4b2c4]">{g}</p>
              <div className="space-y-0.5">
                {NAV.filter(n => n.group === g).map(n => (
                  <button key={n.id} onClick={() => { setView(n.id); onClose(); }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px] font-medium transition-colors ${view === n.id ? 'bg-[#eaf1ff] text-[#1d4ed8]' : 'text-[#5c6f88] hover:bg-[#f5f8fc] hover:text-[#0f2a4a]'}`}>
                    <span className={view === n.id ? 'text-[#1d4ed8]' : 'text-[#8a9bb0]'}>{n.icon}</span>{n.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-[#edf2f8] px-4 py-3">
          <div className="rounded-lg bg-[#f6f9fd] px-3 py-2.5">
            <div className="flex items-center gap-2 text-[10.5px] font-semibold text-[#0f2a4a]"><Lock size={12} className="text-[#0d9488]" /> Private by design</div>
            <p className="mt-1 text-[10px] leading-relaxed text-[#8a9bb0]">{quality ? `${fmtInt(quality.total)} records in memory` : 'No records loaded'} · no external APIs</p>
            {pipeline && <p className="mt-1 flex items-center gap-1 text-[10px] text-[#0d9488]"><CheckCircle2 size={11} /> Pipeline complete</p>}
          </div>
        </div>
      </aside>
    </>
  );
}

function FilterBar() {
  const { filters, setFilters, builder } = useApp();
  if (!builder) return null;
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-xl border border-[#e3eaf3] bg-white px-4 py-3 shadow-[0_1px_3px_rgba(15,42,74,0.04)]">
      <span className="mr-1 pb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#8a9bb0]">Global filters</span>
      <Select className="w-[170px]" value={filters.hospital} options={[{ value: -1, label: 'All hospitals' }, ...HOSPITALS.map((h, i) => ({ value: i, label: h.short }))]} onChange={v => setFilters({ hospital: Number(v) })} />
      <Select className="w-[175px]" value={filters.department} options={[{ value: -1, label: 'All departments' }, ...DEPARTMENTS.map((d, i) => ({ value: i, label: d }))]} onChange={v => setFilters({ department: Number(v) })} />
      <Select className="w-[185px]" value={filters.diagnosis} options={[{ value: -1, label: 'All diagnoses' }, ...DIAGNOSIS_GROUPS.map((d, i) => ({ value: i, label: d.name }))]} onChange={v => setFilters({ diagnosis: Number(v) })} />
      <Select className="w-[150px]" value={filters.service} options={[{ value: -1, label: 'All services' }, ...SERVICES.map((s, i) => ({ value: i, label: s }))]} onChange={v => setFilters({ service: Number(v) })} />
      <Button size="sm" variant="ghost" onClick={() => setFilters({ hospital: -1, department: -1, diagnosis: -1, service: -1 })}>Clear</Button>
    </div>
  );
}

function Shell() {
  const { view, setView, loading, toast, quality, pipeline, loadDemo, clean } = useApp();
  const [menu, setMenu] = useState(false);
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    if (!clean) void loadDemo(500000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const current = NAV.find(n => n.id === view);

  return (
    <div className="min-h-screen bg-[#f5f8fc]">
      <Sidebar open={menu} onClose={() => setMenu(false)} />
      <div className="lg:pl-[248px]">
        <header className="sticky top-0 z-30 border-b border-[#e3eaf3] bg-white/95 backdrop-blur">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
            <button className="text-[#5c6f88] lg:hidden" onClick={() => setMenu(true)}><Menu size={20} /></button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-[15px] font-semibold tracking-tight text-[#0f2a4a]">{current?.label ?? 'Overview'}</h1>
                <span className="hidden rounded-full bg-[#e3f6f3] px-2 py-0.5 text-[9.5px] font-bold text-[#0d9488] sm:inline">LIVE</span>
              </div>
              <p className="hidden text-[10.5px] text-[#8a9bb0] sm:block">ClinicCast AI · community hospital demand & capacity intelligence</p>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full border border-[#d8e2ef] px-2.5 py-1 text-[10px] font-medium text-[#5c6f88] md:inline-flex"><Database size={11} /> {quality ? `${fmtInt(quality.total)} records` : 'loading…'}</span>
              <span className="hidden items-center gap-1.5 rounded-full border border-[#c7ece1] bg-[#edf9f5] px-2.5 py-1 text-[10px] font-medium text-[#0b6b60] md:inline-flex"><Lock size={11} /> Local only</span>
              {pipeline && <span className="hidden items-center gap-1.5 rounded-full border border-[#d7e6ff] bg-[#f2f7ff] px-2.5 py-1 text-[10px] font-medium text-[#1d4ed8] lg:inline-flex"><CheckCircle2 size={11} /> 13-week forecast ready</span>}
              <Button size="sm" variant="primary" onClick={() => setView('reports')}>Reports</Button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1680px] px-4 py-5 sm:px-6">
          <div className="mb-4"><FilterBar /></div>
          <View />
          <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[#e3eaf3] pt-4 text-[10px] text-[#9aa9bc]">
            <span>ClinicCast AI · fictional Pune community hospital network · aggregate reporting only</span>
            <span>Not clinically validated · no patient identifiers · all computation local</span>
          </footer>
        </main>
      </div>

      {loading.active && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0f2a4a]/25 backdrop-blur-sm">
          <div className="w-[360px] rounded-2xl border border-[#e3eaf3] bg-white p-6 shadow-2xl">
            <div className="mb-3 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf1ff] text-[#1d4ed8]"><Activity size={20} /></div>
              <div><p className="text-[13px] font-semibold text-[#0f2a4a]">ClinicCast AI pipeline</p><p className="text-[11px] text-[#8a9bb0]">Computing locally — please wait</p></div>
            </div>
            <Progress value={loading.pct} label={loading.label} />
            <p className="mt-3 text-[10.5px] leading-relaxed text-[#8a9bb0]">Generating data, cleaning, aggregating, fitting five models, backtesting, selecting, reconciling and planning. No data leaves your browser.</p>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-[70] max-w-[380px] rounded-xl border border-[#c7ece1] bg-white px-4 py-3 text-[11.5px] text-[#0f2a4a] shadow-xl">
          <div className="flex gap-2"><CheckCircle2 size={15} className="mt-0.5 shrink-0 text-[#0d9488]" /><span>{toast}</span></div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
