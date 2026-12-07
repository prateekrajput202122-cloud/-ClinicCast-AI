import React, { useMemo, useState } from 'react';
import { fmtCompact, fmtNum } from '../lib/utils';

export interface LineSeries { name: string; values: (number | null)[]; color: string; dashed?: boolean; width?: number; area?: boolean }
export interface Band { name: string; lower: number[]; upper: number[]; color: string }

interface LineChartProps {
  id?: string;
  title?: string;
  labels: string[];
  series: LineSeries[];
  bands?: Band[];
  height?: number;
  formatY?: (v: number) => string;
  dividers?: { index: number; label: string }[];
  yLabel?: string;
  showLegend?: boolean;
}

const W = 900;

export function LineChart({ id, title, labels, series, bands = [], height = 320, formatY = fmtCompact, dividers = [], yLabel, showLegend = true }: LineChartProps) {
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 66, r: 22, t: title ? 38 : 22, b: 46 };
  const H = height;
  const n = labels.length;
  const all = useMemo(() => {
    const v: number[] = [];
    for (const s of series) for (const x of s.values) if (x !== null && Number.isFinite(x)) v.push(x);
    for (const b of bands) { for (const x of b.lower) if (Number.isFinite(x)) v.push(x); for (const x of b.upper) if (Number.isFinite(x)) v.push(x); }
    return v;
  }, [series, bands]);
  const minRaw = all.length ? Math.min(...all) : 0;
  const maxRaw = all.length ? Math.max(...all) : 1;
  const min = minRaw >= 0 ? 0 : minRaw * 1.1;
  const max = maxRaw <= min ? min + 1 : maxRaw * 1.12;
  const x = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min || 1)) * (H - pad.t - pad.b);
  const ticks = Array.from({ length: 5 }, (_, i) => min + ((max - min) * i) / 4);
  const labelStep = Math.max(1, Math.ceil(n / 8));

  const path = (values: (number | null)[]) => {
    let d = '', open = false;
    values.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) { open = false; return; }
      d += `${open ? ' L' : ' M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      open = true;
    });
    return d;
  };
  const bandPath = (b: Band) => {
    const idx: number[] = [];
    for (let i = 0; i < n; i++) if (Number.isFinite(b.lower[i]) && Number.isFinite(b.upper[i])) idx.push(i);
    if (idx.length < 2) return '';
    let d = '';
    idx.forEach((i, k) => { d += `${k === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(b.upper[i]).toFixed(1)}`; });
    [...idx].reverse().forEach(i => { d += `L${x(i).toFixed(1)},${y(b.lower[i]).toFixed(1)}`; });
    return d + 'Z';
  };

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((rx - pad.l) / (W - pad.l - pad.r)) * (n - 1));
    setHover(i >= 0 && i < n ? i : null);
  };
  const hx = hover !== null ? x(hover) : 0;
  const tipLeft = hx > W - 220;

  return (
    <svg
      id={id} viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img"
      style={{ fontFamily: 'Inter, system-ui, sans-serif', display: 'block' }}
      onMouseMove={onMove} onMouseLeave={() => setHover(null)}
    >
      <rect x={0} y={0} width={W} height={H} fill="#ffffff" />
      {title && <text x={pad.l} y={22} fontSize={13} fontWeight={700} fill="#0f2a4a">{title}</text>}
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#e8eef5" strokeWidth={1} />
          <text x={pad.l - 9} y={y(t) + 4} fontSize={10} fill="#7b8ca3" textAnchor="end">{formatY(t)}</text>
        </g>
      ))}
      {yLabel && <text x={12} y={H / 2} fontSize={10} fill="#94a3b8" transform={`rotate(-90 12 ${H / 2})`} textAnchor="middle">{yLabel}</text>}
      {labels.map((l, i) => i % labelStep === 0 || i === n - 1 ? (
        <text key={i} x={x(i)} y={H - pad.b + 18} fontSize={9.5} fill="#7b8ca3" textAnchor="middle">{l}</text>
      ) : null)}
      <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="#cbd5e1" />
      {bands.map((b, i) => <path key={i} d={bandPath(b)} fill={b.color} fillOpacity={0.13} stroke="none" />)}
      {dividers.map((d, i) => (
        <g key={i}>
          <line x1={x(d.index)} x2={x(d.index)} y1={pad.t} y2={H - pad.b} stroke="#0d9488" strokeDasharray="4 4" strokeWidth={1.2} />
          <text x={x(d.index) + 5} y={pad.t + 12} fontSize={9.5} fill="#0d9488" fontWeight={600}>{d.label}</text>
        </g>
      ))}
      {series.map((s, i) => (
        <g key={i}>
          {s.area && <path d={`${path(s.values)} L${x(n - 1)},${y(min)} L${x(0)},${y(min)} Z`} fill={s.color} fillOpacity={0.07} />}
          <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth={s.width ?? 2} strokeDasharray={s.dashed ? '6 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
        </g>
      ))}
      {showLegend && (
        <g transform={`translate(${W - pad.r - Math.min(360, series.length * 118)}, ${title ? 12 : 6})`}>
          {series.map((s, i) => (
            <g key={i} transform={`translate(${(i % 3) * 118}, ${Math.floor(i / 3) * 15})`}>
              <rect x={0} y={-7} width={10} height={3} rx={1.5} fill={s.color} />
              <text x={15} y={-3} fontSize={9} fill="#475569">{s.name.length > 17 ? s.name.slice(0, 16) + '…' : s.name}</text>
            </g>
          ))}
        </g>
      )}
      {hover !== null && (
        <g pointerEvents="none">
          <line x1={hx} x2={hx} y1={pad.t} y2={H - pad.b} stroke="#94a3b8" strokeDasharray="3 3" />
          {series.map((s, i) => s.values[hover] !== null && Number.isFinite(s.values[hover] as number) ? (
            <circle key={i} cx={hx} cy={y(s.values[hover] as number)} r={3.5} fill="#fff" stroke={s.color} strokeWidth={2} />
          ) : null)}
          <rect x={tipLeft ? hx - 176 : hx + 10} y={pad.t + 4} width={166} height={24 + series.length * 14} rx={6} fill="#0f2a4a" fillOpacity={0.94} />
          <text x={(tipLeft ? hx - 176 : hx + 10) + 9} y={pad.t + 19} fontSize={10} fill="#ffffff" fontWeight={700}>{labels[hover]}</text>
          {series.map((s, i) => (
            <text key={i} x={(tipLeft ? hx - 176 : hx + 10) + 9} y={pad.t + 34 + i * 14} fontSize={9.5} fill="#e2e8f0">
              {s.name}: {s.values[hover] === null || !Number.isFinite(s.values[hover] as number) ? '—' : formatY(s.values[hover] as number)}
            </text>
          ))}
        </g>
      )}
    </svg>
  );
}

interface BarChartProps {
  id?: string; title?: string; categories: string[];
  series: { name: string; values: number[]; color: string }[];
  height?: number; formatY?: (v: number) => string; horizontal?: boolean; stacked?: boolean;
}

export function BarChart({ id, title, categories, series, height = 300, formatY = fmtCompact, horizontal = false, stacked = false }: BarChartProps) {
  const pad = { l: horizontal ? 130 : 66, r: 20, t: title ? 38 : 20, b: horizontal ? 30 : 56 };
  const H = height;
  const n = categories.length;
  const max = Math.max(1, ...series.flatMap(s => s.values)) * 1.12;
  const plotW = W - pad.l - pad.r, plotH = H - pad.t - pad.b;
  const groupW = plotW / Math.max(1, n);
  const barW = stacked ? groupW * 0.6 : (groupW * 0.72) / Math.max(1, series.length);
  const y = (v: number) => pad.t + (1 - v / max) * plotH;
  const ticks = Array.from({ length: 5 }, (_, i) => (max * i) / 4);
  return (
    <svg id={id} viewBox={`0 0 ${W} ${H}`} width="100%" height={H} style={{ fontFamily: 'Inter, system-ui, sans-serif', display: 'block' }}>
      <rect width={W} height={H} fill="#fff" />
      {title && <text x={pad.l} y={22} fontSize={13} fontWeight={700} fill="#0f2a4a">{title}</text>}
      {ticks.map((t, i) => horizontal ? (
        <g key={i}>
          <line x1={pad.l + (t / max) * plotW} x2={pad.l + (t / max) * plotW} y1={pad.t} y2={H - pad.b} stroke="#e8eef5" />
          <text x={pad.l + (t / max) * plotW} y={H - pad.b + 15} fontSize={9} fill="#7b8ca3" textAnchor="middle">{formatY(t)}</text>
        </g>
      ) : (
        <g key={i}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#e8eef5" />
          <text x={pad.l - 9} y={y(t) + 4} fontSize={10} fill="#7b8ca3" textAnchor="end">{formatY(t)}</text>
        </g>
      ))}
      {categories.map((c, i) => {
        const gx = pad.l + i * groupW;
        const gy = pad.t + i * (plotH / Math.max(1, n));
        return horizontal ? (
          <g key={i}>
            <text x={pad.l - 8} y={gy + plotH / n / 2 + 3} fontSize={9.5} fill="#475569" textAnchor="end">{c.length > 18 ? c.slice(0, 17) + '…' : c}</text>
            {series.map((s, k) => {
              const v = Math.max(0, s.values[i] ?? 0);
              const bw = (v / max) * plotW;
              const bh = (plotH / n) * 0.62 / series.length;
              return <rect key={k} x={pad.l} y={gy + plotH / n * 0.19 + k * bh} width={bw} height={Math.max(1, bh - 1)} fill={s.color} rx={2}><title>{`${c} · ${s.name}: ${formatY(v)}`}</title></rect>;
            })}
          </g>
        ) : (
          <g key={i}>
            <text x={gx + groupW / 2} y={H - pad.b + 16} fontSize={9} fill="#7b8ca3" textAnchor="middle" transform={`rotate(-18 ${gx + groupW / 2} ${H - pad.b + 16})`}>{c.length > 13 ? c.slice(0, 12) + '…' : c}</text>
            {series.map((s, k) => {
              const v = Math.max(0, s.values[i] ?? 0);
              if (stacked) {
                let below = 0; for (let z = 0; z < k; z++) below += Math.max(0, series[z].values[i] ?? 0);
                return <rect key={k} x={gx + groupW * 0.2} y={y(below + v)} width={barW} height={Math.max(0, y(below) - y(below + v))} fill={s.color} rx={2}><title>{`${c} · ${s.name}: ${formatY(v)}`}</title></rect>;
              }
              return <rect key={k} x={gx + groupW * 0.14 + k * barW} y={y(v)} width={Math.max(1, barW - 2)} height={Math.max(0, y(0) - y(v))} fill={s.color} rx={2}><title>{`${c} · ${s.name}: ${formatY(v)}`}</title></rect>;
            })}
          </g>
        );
      })}
      <g transform={`translate(${W - pad.r - Math.min(300, series.length * 120)}, ${title ? 10 : 4})`}>
        {series.map((s, i) => (
          <g key={i} transform={`translate(${i * 120}, 0)`}>
            <rect width={9} height={9} y={-8} rx={2} fill={s.color} />
            <text x={14} y={0} fontSize={9} fill="#475569">{s.name}</text>
          </g>
        ))}
      </g>
    </svg>
  );
}

function polar(cx: number, cy: number, r: number, a: number) { return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }; }
function arc(cx: number, cy: number, r: number, r2: number, a0: number, a1: number) {
  const p0 = polar(cx, cy, r, a0), p1 = polar(cx, cy, r, a1), p2 = polar(cx, cy, r2, a1), p3 = polar(cx, cy, r2, a0);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p0.x},${p0.y} A${r},${r} 0 ${large} 1 ${p1.x},${p1.y} L${p2.x},${p2.y} A${r2},${r2} 0 ${large} 0 ${p3.x},${p3.y} Z`;
}

export function DonutChart({ id, title, labels, values, colors, height = 300 }: { id?: string; title?: string; labels: string[]; values: number[]; colors: string[]; height?: number }) {
  const H = height, cx = 210, cy = H / 2 + 8, r = Math.min(120, H / 2 - 22), r2 = r * 0.58;
  const total = values.reduce((a, c) => a + Math.max(0, c), 0) || 1;
  let a = -Math.PI / 2;
  const arcs = values.map((v, i) => {
    const a1 = a + (Math.max(0, v) / total) * Math.PI * 2;
    const d = arc(cx, cy, r, r2, a, a1 - 0.008);
    a = a1;
    return { d, color: colors[i % colors.length], label: labels[i], v, pct: (Math.max(0, v) / total) * 100 };
  });
  return (
    <svg id={id} viewBox={`0 0 ${W} ${H}`} width="100%" height={H} style={{ fontFamily: 'Inter, system-ui, sans-serif', display: 'block' }}>
      <rect width={W} height={H} fill="#fff" />
      {title && <text x={30} y={22} fontSize={13} fontWeight={700} fill="#0f2a4a">{title}</text>}
      {arcs.map((x, i) => <path key={i} d={x.d} fill={x.color}><title>{`${x.label}: ${fmtNum(x.v, 0)} (${fmtNum(x.pct, 1)}%)`}</title></path>)}
      <text x={cx} y={cy - 4} fontSize={17} fontWeight={700} fill="#0f2a4a" textAnchor="middle">{fmtCompact(total)}</text>
      <text x={cx} y={cy + 14} fontSize={9} fill="#7b8ca3" textAnchor="middle">total records</text>
      {arcs.map((x, i) => (
        <g key={i} transform={`translate(400, ${44 + i * Math.min(28, (H - 60) / Math.max(1, arcs.length))})`}>
          <rect width={10} height={10} y={-9} rx={2} fill={x.color} />
          <text x={18} y={0} fontSize={10} fill="#334155">{x.label}</text>
          <text x={330} y={0} fontSize={10} fill="#0f2a4a" fontWeight={600} textAnchor="end">{fmtCompact(x.v)} · {fmtNum(x.pct, 1)}%</text>
        </g>
      ))}
    </svg>
  );
}

export function Sparkline({ values, color = '#1d4ed8', width = 120, height = 34 }: { values: number[]; color?: string; width?: number; height?: number }) {
  const v = values.filter(Number.isFinite);
  if (!v.length) return <svg width={width} height={height} />;
  const min = Math.min(...v), max = Math.max(...v);
  const d = v.map((x, i) => `${i ? 'L' : 'M'}${(i / Math.max(1, v.length - 1)) * width},${height - 3 - ((x - min) / (max - min || 1)) * (height - 6)}`).join(' ');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <path d={`${d} L${width},${height} L0,${height} Z`} fill={color} fillOpacity={0.09} />
      <path d={d} fill="none" stroke={color} strokeWidth={1.8} />
    </svg>
  );
}
