import React from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';

export function Card({ title, subtitle, right, children, className = '' }: { title?: string; subtitle?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-[#e3eaf3] bg-white shadow-[0_1px_3px_rgba(15,42,74,0.05)] ${className}`}>
      {(title || right) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#edf2f8] px-5 py-3.5">
          <div>
            {title && <h3 className="text-[13px] font-semibold tracking-tight text-[#0f2a4a]">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-[11px] text-[#7b8ca3]">{subtitle}</p>}
          </div>
          {right}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function KPI({ label, value, sub, icon, tone = 'blue', spark }: { label: string; value: string; sub?: string; icon?: React.ReactNode; tone?: 'blue' | 'teal' | 'amber' | 'violet' | 'red'; spark?: React.ReactNode }) {
  const tones: Record<string, string> = {
    blue: 'bg-[#eaf1ff] text-[#1d4ed8]', teal: 'bg-[#e3f6f3] text-[#0d9488]',
    amber: 'bg-[#fff3e4] text-[#c2701d]', violet: 'bg-[#f0ebff] text-[#7c3aed]', red: 'bg-[#feecec] text-[#dc2626]',
  };
  return (
    <div className="rounded-xl border border-[#e3eaf3] bg-white p-4 shadow-[0_1px_3px_rgba(15,42,74,0.04)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.09em] text-[#8a9bb0]">{label}</p>
          <p className="mt-1.5 text-[22px] font-semibold leading-none tracking-tight text-[#0f2a4a]">{value}</p>
          {sub && <p className="mt-1.5 text-[11px] text-[#7b8ca3]">{sub}</p>}
        </div>
        <div className="flex flex-col items-end gap-2">
          {icon && <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tones[tone]}`}>{icon}</span>}
          {spark}
        </div>
      </div>
    </div>
  );
}

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'teal';
export function Button({ children, onClick, variant = 'secondary', disabled, icon, size = 'md', title, className = '' }: { children?: React.ReactNode; onClick?: () => void; variant?: BtnVariant; disabled?: boolean; icon?: React.ReactNode; size?: 'sm' | 'md'; title?: string; className?: string }) {
  const styles: Record<BtnVariant, string> = {
    primary: 'bg-[#1d4ed8] text-white border-[#1d4ed8] hover:bg-[#1740b5]',
    teal: 'bg-[#0d9488] text-white border-[#0d9488] hover:bg-[#0b7d73]',
    secondary: 'bg-white text-[#0f2a4a] border-[#d8e2ef] hover:bg-[#f4f8fd]',
    ghost: 'bg-transparent text-[#1d4ed8] border-transparent hover:bg-[#eef4ff]',
    danger: 'bg-white text-[#b91c1c] border-[#f0c9c9] hover:bg-[#fff4f4]',
  };
  return (
    <button title={title} disabled={disabled} onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-lg border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${size === 'sm' ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2 text-[12px]'} ${styles[variant]} ${className}`}>
      {icon}{children}
    </button>
  );
}

export function Select({ label, value, options, onChange, className = '' }: { label?: string; value: string | number; options: { value: string | number; label: string }[]; onChange: (v: string) => void; className?: string }) {
  return (
    <label className={`block ${className}`}>
      {label && <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#8a9bb0]">{label}</span>}
      <select value={value} onChange={e => onChange(e.target.value)}
        className="w-full rounded-lg border border-[#d8e2ef] bg-white px-3 py-2 text-[12px] text-[#0f2a4a] outline-none focus:border-[#1d4ed8] focus:ring-2 focus:ring-[#1d4ed8]/10">
        {options.map(o => <option key={String(o.value)} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function NumberField({ label, value, onChange, min, max, step = 1, suffix, hint }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#8a9bb0]">{label}</span>
      <span className="relative block">
        <input type="number" value={value} min={min} max={max} step={step}
          onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(v); }}
          className="w-full rounded-lg border border-[#d8e2ef] bg-white px-3 py-2 pr-10 text-[12px] text-[#0f2a4a] outline-none focus:border-[#1d4ed8] focus:ring-2 focus:ring-[#1d4ed8]/10" />
        {suffix && <span className="pointer-events-none absolute right-3 top-2 text-[11px] text-[#8a9bb0]">{suffix}</span>}
      </span>
      {hint && <span className="mt-1 block text-[10px] text-[#9aa9bc]">{hint}</span>}
    </label>
  );
}

export function Toggle({ label, checked, onChange, description }: { label: string; checked: boolean; onChange: (v: boolean) => void; description?: string }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-[#e8eef6] bg-[#fafcff] px-3 py-2.5">
      <div><p className="text-[12px] font-medium text-[#0f2a4a]">{label}</p>{description && <p className="mt-0.5 text-[10.5px] text-[#8a9bb0]">{description}</p>}</div>
      <button onClick={() => onChange(!checked)} className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-[#1d4ed8]' : 'bg-[#cbd5e1]'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
    </div>
  );
}

export function Badge({ children, tone = 'blue' }: { children: React.ReactNode; tone?: 'blue' | 'teal' | 'amber' | 'red' | 'gray' | 'violet' }) {
  const tones: Record<string, string> = {
    blue: 'bg-[#eaf1ff] text-[#1d4ed8]', teal: 'bg-[#e3f6f3] text-[#0d9488]',
    amber: 'bg-[#fff3e4] text-[#b45309]', red: 'bg-[#feecec] text-[#b91c1c]',
    gray: 'bg-[#f1f5f9] text-[#64748b]', violet: 'bg-[#f0ebff] text-[#7c3aed]',
  };
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${tones[tone]}`}>{children}</span>;
}

export interface TableColumn { key: string; label: string; align?: 'left' | 'right' | 'center'; render?: (row: Record<string, unknown>) => React.ReactNode; width?: string }

export function Table({ columns, rows, maxHeight = 420, empty = 'No rows to display.' }: { columns: TableColumn[]; rows: Record<string, unknown>[]; maxHeight?: number; empty?: string }) {
  return (
    <div className="overflow-auto rounded-lg border border-[#e8eef6]" style={{ maxHeight }}>
      <table className="w-full border-collapse text-[11.5px]">
        <thead className="sticky top-0 z-10 bg-[#f6f9fd]">
          <tr>{columns.map(c => (
            <th key={c.key} style={{ width: c.width, textAlign: c.align ?? 'left' }} className="whitespace-nowrap border-b border-[#e3eaf3] px-3 py-2.5 font-semibold text-[#5c6f88]">{c.label}</th>
          ))}</tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={columns.length} className="px-3 py-8 text-center text-[#9aa9bc]">{empty}</td></tr>
          ) : rows.map((r, i) => (
            <tr key={i} className={i % 2 ? 'bg-[#fbfcfe]' : 'bg-white'}>
              {columns.map(c => (
                <td key={c.key} style={{ textAlign: c.align ?? 'left' }} className="whitespace-nowrap border-b border-[#f0f4f9] px-3 py-2 text-[#334155]">
                  {c.render ? c.render(r) : (r[c.key] as React.ReactNode)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Progress({ value, label }: { value: number; label?: string }) {
  return (
    <div className="w-full">
      {label && <div className="mb-1 flex justify-between text-[10.5px] text-[#7b8ca3]"><span>{label}</span><span>{Math.round(value)}%</span></div>}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eaf0f7]"><div className="h-full rounded-full bg-[#1d4ed8] transition-all" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>
    </div>
  );
}

export function Note({ children, tone = 'info' }: { children: React.ReactNode; tone?: 'info' | 'warn' | 'success' }) {
  const cfg = {
    info: { bg: 'bg-[#f2f7ff] border-[#d7e6ff] text-[#31527d]', icon: <Info size={14} /> },
    warn: { bg: 'bg-[#fff8ec] border-[#f6dfb8] text-[#8a5a12]', icon: <AlertTriangle size={14} /> },
    success: { bg: 'bg-[#edf9f5] border-[#c7ece1] text-[#0b6b60]', icon: <CheckCircle2 size={14} /> },
  }[tone];
  return <div className={`flex gap-2.5 rounded-lg border px-3.5 py-3 text-[11.5px] leading-relaxed ${cfg.bg}`}><span className="mt-0.5 shrink-0">{cfg.icon}</span><div>{children}</div></div>;
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#cfdcec] bg-[#fafcff] px-6 py-14 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf1ff] text-[#1d4ed8]"><Info size={20} /></div>
      <h3 className="text-[14px] font-semibold text-[#0f2a4a]">{title}</h3>
      <p className="mt-1.5 max-w-md text-[12px] leading-relaxed text-[#7b8ca3]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SectionHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#0d9488]">{eyebrow}</p>}
        <h2 className="text-[22px] font-semibold tracking-tight text-[#0f2a4a]">{title}</h2>
        {description && <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-[#7b8ca3]">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div className="rounded-lg border border-[#e8eef6] bg-[#fafcff] px-3 py-2.5"><p className="text-[10px] uppercase tracking-wide text-[#8a9bb0]">{label}</p><p className={`mt-1 text-[15px] font-semibold ${tone ?? 'text-[#0f2a4a]'}`}>{value}</p></div>;
}
