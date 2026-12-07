export const DAY_MS = 86400000;
export const NA_DAY = -2147483648;

export function dayFromDate(d: Date): number {
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY_MS);
}
export function dateFromDay(day: number): Date { return new Date(day * DAY_MS); }
export function isoDay(day: number): string { return dateFromDay(day).toISOString().slice(0, 10); }
export function shortDay(day: number): string {
  const d = dateFromDay(day);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}
export function monthKey(day: number): string {
  const d = dateFromDay(day);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function parseDay(v: unknown): number {
  if (v === null || v === undefined || v === '') return NA_DAY;
  if (v instanceof Date) return dayFromDate(v);
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return NA_DAY;
    if (v > 20000 && v < 90000) return Math.floor(v - 25569); // Excel serial
    if (v > 1e12) return Math.floor(v / DAY_MS); // epoch ms
    return Math.floor(v);
  }
  const s = String(v).trim();
  if (!s || /^(na|n\/a|null|none|nan|-|--)$/i.test(s)) return NA_DAY;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) {
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return Number.isFinite(t) ? Math.floor(t / DAY_MS) : NA_DAY;
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s);
  if (m) {
    const a = +m[1], b = +m[2], y = +m[3];
    const day = a > 12 ? a : b;
    const mon = a > 12 ? b : a;
    if (day > 31 || mon > 12) return NA_DAY;
    return Math.floor(Date.UTC(y, mon - 1, day) / DAY_MS);
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? NA_DAY : Math.floor(t / DAY_MS);
}

export function mondayOf(day: number): number {
  const dow = dateFromDay(day).getUTCDay();
  return day - ((dow + 6) % 7);
}
export function addDays(day: number, n: number): number { return day + n; }
export function weekIndex(startMonday: number, day: number): number {
  return Math.round((mondayOf(day) - startMonday) / 7);
}

export function parseNumber(v: unknown): number {
  if (v === null || v === undefined || v === '') return NaN;
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  const s = String(v).replace(/[₹,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash32(n: number): number {
  let h = n | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}
export function gaussian(rnd: () => number): number {
  const u = Math.max(1e-12, rnd()), v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export function weightedChoice(weights: number[], rnd: () => number): number {
  let total = 0; for (const w of weights) total += w;
  let r = rnd() * total;
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return i; }
  return weights.length - 1;
}

export function sum(a: ArrayLike<number>): number { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; }
export function mean(a: ArrayLike<number>): number { return a.length ? sum(a) / a.length : 0; }
export function std(a: ArrayLike<number>): number {
  if (a.length < 2) return 0;
  const m = mean(a); let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2;
  return Math.sqrt(s / (a.length - 1));
}
export function quantile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = (s.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}
export function median(values: number[]): number { return quantile(values, 0.5); }
export function mad(values: number[]): number {
  const m = median(values);
  return median(values.map(v => Math.abs(v - m)));
}
export function iqrBounds(values: number[], k = 1.5): { q1: number; q3: number; lo: number; hi: number } {
  const q1 = quantile(values, 0.25), q3 = quantile(values, 0.75);
  const i = q3 - q1;
  return { q1, q3, lo: q1 - k * i, hi: q3 + k * i };
}
export function clampMin0(v: number): number { return Number.isFinite(v) ? Math.max(0, v) : 0; }

export function solveLinear(A: number[][], b: number[], ridge = 1e-6): number[] {
  const p = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < p; i++) M[i][i] += ridge;
  for (let c = 0; c < p; c++) {
    let piv = c;
    for (let r = c + 1; r < p; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (piv !== c) { const t = M[piv]; M[piv] = M[c]; M[c] = t; }
    const d = M[c][c];
    if (Math.abs(d) < 1e-12) { M[c][c] = 1e-9; continue; }
    for (let r = c + 1; r < p; r++) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= p; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(p).fill(0);
  for (let i = p - 1; i >= 0; i--) {
    let v = M[i][p];
    for (let k = i + 1; k < p; k++) v -= M[i][k] * x[k];
    x[i] = v / (M[i][i] || 1e-9);
  }
  return x;
}

export function ridgeFit(X: number[][], y: number[], lambda = 1e-3): number[] {
  const p = X[0]?.length ?? 0;
  if (!p || !X.length) return [];
  const A: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);
  for (let r = 0; r < X.length; r++) {
    const row = X[r];
    for (let i = 0; i < p; i++) {
      b[i] += row[i] * y[r];
      for (let j = i; j < p; j++) A[i][j] += row[i] * row[j];
    }
  }
  for (let i = 0; i < p; i++) for (let j = 0; j < i; j++) A[i][j] = A[j][i];
  return solveLinear(A, b, lambda);
}

export function tick(): Promise<void> { return new Promise(r => setTimeout(r, 0)); }

export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCSV(rows: Record<string, unknown>[], columns?: string[]): string {
  if (!rows.length) return columns ? columns.join(',') + '\n' : '';
  const cols = columns ?? Object.keys(rows[0]);
  const out = [cols.join(',')];
  for (const r of rows) out.push(cols.map(c => csvCell(r[c])).join(','));
  return out.join('\n') + '\n';
}
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}
export function downloadText(text: string, filename: string, mime = 'text/csv;charset=utf-8'): void {
  downloadBlob(new Blob([text], { type: mime }), filename);
}
export function downloadCSV(rows: Record<string, unknown>[], filename: string, columns?: string[]): void {
  downloadText(toCSV(rows, columns), filename);
}

export function fmtInt(v: number): string {
  if (!Number.isFinite(v)) return '—';
  return Math.round(v).toLocaleString('en-IN');
}
export function fmtNum(v: number, d = 1): string {
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
}
export function fmtPct(v: number, d = 1): string { return Number.isFinite(v) ? `${fmtNum(v, d)}%` : '—'; }
export function fmtINR(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e7) return `INR ${fmtNum(v / 1e7, 2)} Cr`;
  if (a >= 1e5) return `INR ${fmtNum(v / 1e5, 2)} L`;
  if (a >= 1e3) return `INR ${fmtNum(v / 1e3, 1)} K`;
  return `INR ${fmtNum(v, 0)}`;
}
export function fmtCompact(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e7) return `${fmtNum(v / 1e7, 2)}Cr`;
  if (a >= 1e5) return `${fmtNum(v / 1e5, 2)}L`;
  if (a >= 1e3) return `${fmtNum(v / 1e3, 1)}K`;
  return fmtNum(v, 0);
}
export function pctChange(a: number, b: number): number { return b === 0 ? 0 : ((a - b) / Math.abs(b)) * 100; }
export function uniqueId(): string { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; }
