import { useMemo, useRef, useState } from 'react';
import { Database, Download, FileSpreadsheet, FileUp, RefreshCcw, ShieldCheck, Trash2, Wand2 } from 'lucide-react';
import { BarChart } from '../components/Charts';
import { Badge, Button, Card, EmptyState, KPI, Note, Progress, SectionHeader, Select, Stat, Table } from '../components/ui';
import { EXPECTED_FIELDS, HOSPITALS } from '../lib/constants';
import { FLAG_LABELS } from '../lib/cleaning';
import { downloadQualityCSV } from '../lib/reports';
import { useApp } from '../lib/store';
import { templateCSV } from '../lib/upload';
import { fmtInt, fmtNum, fmtPct, isoDay, downloadText } from '../lib/utils';

export function DataUploadPage() {
  const { raw, quality, loading, loadDemo, handleUpload, upload, applyUpload, reset, deleteData, settings, setSettings } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const effectiveMapping = Object.keys(mapping).length ? mapping : (upload?.mapping ?? {});

  return (
    <>
      <SectionHeader eyebrow="Data management" title="Data Upload" description="Load the reproducible synthetic network, generate up to 500,000 records, upload CSV/Excel with automatic column detection and manual mapping, or reset / delete all local data." />

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Demo dataset" subtitle="Reproducible synthetic Pune network, 2023-01-02 to 2026-11-29">
          <div className="space-y-3">
            <Select label="Records to generate" value={settings.records}
              options={[{ value: 50000, label: '50,000 (fast sample)' }, { value: 200000, label: '200,000 (medium)' }, { value: 500000, label: '500,000 (full network)' }]}
              onChange={v => setSettings({ records: Number(v) })} />
            <div className="rounded-lg bg-[#f6f9fd] p-3 text-[11px] leading-relaxed text-[#5c6f88]">
              Includes four hospitals, OPD / admissions / lab / emergency, free-text diagnoses with abbreviations and typos, missing values, exact duplicates, negative billing, invalid dates, missing discharge dates, inconsistent hospital names, monsoon dengue surges and Indian festival effects.
            </div>
            <Button variant="primary" className="w-full" icon={<Wand2 size={14} />} disabled={loading.active} onClick={() => loadDemo(settings.records)}>Generate & load demo data</Button>
            {loading.active && <Progress value={loading.pct} label={loading.label} />}
          </div>
        </Card>

        <Card title="Upload CSV / Excel" subtitle="Automatic detection with editable manual mapping">
          <div className="space-y-3">
            <input ref={fileRef} type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(f); }} />
            <button onClick={() => fileRef.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-[#cfdcec] bg-[#fafcff] px-4 py-7 text-center transition-colors hover:border-[#1d4ed8] hover:bg-[#f2f7ff]">
              <FileUp size={22} className="text-[#1d4ed8]" />
              <span className="text-[12px] font-semibold text-[#0f2a4a]">Choose a file or drop a dataset</span>
              <span className="text-[10.5px] text-[#8a9bb0]">.csv, .tsv, .xlsx, .xls · large files processed in chunks</span>
            </button>
            <Button className="w-full" icon={<Download size={14} />} onClick={() => downloadText(templateCSV(), 'cliniccast_upload_template.csv')}>Download CSV template</Button>
            <Note tone="info">Parsing happens locally. No patient records leave your browser.</Note>
          </div>
        </Card>

        <Card title="Current dataset" subtitle="In-memory, private, deletable">
          {raw && quality ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <Stat label="Source" value={raw.source.length > 22 ? raw.source.slice(0, 21) + '…' : raw.source} />
                <Stat label="Records" value={fmtInt(raw.n)} />
                <Stat label="Hospitals" value={String(HOSPITALS.length)} />
                <Stat label="Valid" value={fmtPct(quality.completeness)} />
              </div>
              <div className="rounded-lg bg-[#f6f9fd] p-3 text-[11px] text-[#5c6f88]">Raw arrays are preserved byte-for-byte; cleaning writes derived flags into a separate cleaned dataset. Nothing is silently deleted.</div>
              <div className="flex flex-wrap gap-2">
                <Button icon={<RefreshCcw size={14} />} onClick={reset}>Reset workspace</Button>
                <Button variant="danger" icon={<Trash2 size={14} />} onClick={deleteData}>Delete all data</Button>
              </div>
            </div>
          ) : <EmptyState title="No dataset loaded" description="Generate demo data or upload a file to begin." />}
        </Card>
      </div>

      {upload && (
        <Card className="mt-4" title={`Column mapping — ${upload.fileName}`} subtitle={`${upload.rows.length.toLocaleString('en-IN')} rows detected · ${upload.headers.length} columns`}
          right={<Badge tone="blue">Manual override available</Badge>}>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {EXPECTED_FIELDS.map(field => (
              <Select key={field} label={field} value={effectiveMapping[field] ?? ''}
                options={[{ value: '', label: '— not mapped —' }, ...upload.headers.map(h => ({ value: h, label: h }))]}
                onChange={v => setMapping(m => ({ ...(Object.keys(m).length ? m : upload.mapping), [field]: v }))} />
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button variant="primary" icon={<FileSpreadsheet size={14} />} disabled={loading.active || !effectiveMapping.Visit_Date}
              onClick={() => applyUpload(effectiveMapping)}>Apply mapping & run pipeline</Button>
            <span className="text-[11px] text-[#8a9bb0]">Visit_Date is required; unmapped optional fields are treated as missing and reported.</span>
          </div>
          <div className="mt-4"><Table columns={upload.headers.slice(0, 8).map(h => ({ key: h, label: h }))} rows={upload.preview.slice(0, 5) as unknown as Record<string, unknown>[]} maxHeight={190} /></div>
        </Card>
      )}
    </>
  );
}

export function DataQualityPage() {
  const { quality, clean, setView } = useApp();
  const issues = useMemo(() => quality?.issues.filter(i => i.count > 0) ?? [], [quality]);
  if (!quality || !clean) return <><SectionHeader title="Data Quality" /><EmptyState title="No data quality report" description="Load a dataset first." action={<Button variant="primary" onClick={() => setView('upload')}>Go to Data Upload</Button>} /></>;

  return (
    <>
      <SectionHeader eyebrow="Preprocessing" title="Data Quality" description="Every issue is detected and flagged in a separate cleaned dataset. Raw records are preserved; no discharge dates are invented and no records are silently deleted."
        actions={<Button variant="primary" icon={<Download size={14} />} onClick={() => downloadQualityCSV(quality)}>Download quality CSV</Button>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <KPI label="Total records" value={fmtInt(quality.total)} icon={<Database size={16} />} />
        <KPI label="Valid records" value={fmtInt(quality.valid)} sub={fmtPct(quality.completeness)} tone="teal" icon={<ShieldCheck size={16} />} />
        <KPI label="With missing fields" value={fmtInt(quality.missing)} tone="amber" />
        <KPI label="Duplicates" value={fmtInt(quality.duplicate)} tone="red" />
        <KPI label="Invalid" value={fmtInt(quality.invalid)} tone="red" />
        <KPI label="Outliers retained" value={fmtInt(quality.outlierCount)} tone="violet" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Detected issues" subtitle="Counts may overlap across categories">
          <BarChart id="dq-issues" categories={issues.map(i => i.label.length > 20 ? i.label.slice(0, 19) + '…' : i.label)} horizontal
            series={[{ name: 'Records', values: issues.map(i => i.count), color: '#1d4ed8' }]} height={Math.max(280, issues.length * 30)} />
        </Card>
        <Card title="Column missingness" subtitle="Percentage of records with a missing or unparseable value">
          <BarChart id="dq-columns" categories={quality.columns.map(c => c.field)} horizontal
            series={[{ name: 'Missing %', values: quality.columns.map(c => c.pct), color: '#0d9488' }]} height={Math.max(280, quality.columns.length * 24)} formatY={v => `${fmtNum(v, 1)}%`} />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Issue register" subtitle="Flag definitions used by the cleaning module">
          <Table maxHeight={360} columns={[
            { key: 'label', label: 'Issue' },
            { key: 'count', label: 'Records', align: 'right', render: r => fmtInt(Number(r.count)) },
            { key: 'pct', label: '% of total', align: 'right', render: r => fmtPct(Number(r.pct)) },
            { key: 'severity', label: 'Severity', render: r => <Badge tone={r.severity === 'error' ? 'red' : r.severity === 'warn' ? 'amber' : 'gray'}>{String(r.severity)}</Badge> },
          ]} rows={quality.issues.map(i => ({ label: i.label, count: i.count, pct: (i.count / quality.total) * 100, severity: i.severity }))} />
        </Card>
        <Card title="Hospital coverage & surge preservation" subtitle="Genuine dengue surges are flagged, never smoothed away">
          <Table maxHeight={220} columns={[
            { key: 'name', label: 'Hospital' }, { key: 'records', label: 'Records', align: 'right', render: r => fmtInt(Number(r.records)) },
            { key: 'valid', label: 'Valid', align: 'right', render: r => fmtInt(Number(r.valid)) },
            { key: 'pct', label: 'Valid %', align: 'right', render: r => fmtPct((Number(r.valid) / Math.max(1, Number(r.records))) * 100) },
          ]} rows={quality.hospitals.map(h => ({ ...h, pct: 0 }))} />
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Stat label="Genuine dengue surge weeks" value={String(quality.surgeWeeks.length)} tone="text-[#dc2626]" />
            <Stat label="Age derived from DOB" value={fmtInt(quality.issues.find(i => i.label.includes('Age derived'))?.count ?? 0)} />
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-[#7b8ca3]">Surge weeks (robust median + 3×MAD on weekly dengue counts): {quality.surgeWeeks.slice(0, 8).map(w => isoDay(w)).join(', ') || 'none detected'}{quality.surgeWeeks.length > 8 ? ' …' : ''}.</p>
          <div className="mt-3"><Note tone="warn">Negative billing is masked to missing (not invented), invalid dates are flagged rather than dropped, and incomplete admissions remain visible in the register.</Note></div>
        </Card>
      </div>
    </>
  );
}
