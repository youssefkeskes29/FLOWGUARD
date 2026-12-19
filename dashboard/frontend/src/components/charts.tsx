// SVG charts with hover tooltips. Colours come from CSS tokens.
import { useMemo, useRef, useState, type ReactNode } from 'react';

const useHover = () => {
  const [hover, setHover] = useState<{ x: number; y: number; i: number } | null>(null);
  return { hover, setHover };
};

// Sparkline (single series)
export function Sparkline({ values, labels, unit = '', digits = 2, height = 46, color = 'var(--ink-2)', threshold }: {
  values: number[]; labels?: string[]; unit?: string; digits?: number; height?: number; color?: string; threshold?: number;
}) {
  const W = 260;
  const H = height;
  const ref = useRef<SVGSVGElement>(null);
  const { hover, setHover } = useHover();
  const vals = values.filter((v) => Number.isFinite(v));
  if (vals.length < 2) return <div className="muted small" style={{ height: H }}>Waiting for data…</div>;
  let lo = Math.min(...vals, threshold ?? Infinity);
  let hi = Math.max(...vals, threshold ?? -Infinity);
  if (hi - lo < 1e-6) {
    hi += 1;
    lo -= 1;
  }
  const pad = (hi - lo) * 0.12;
  lo -= pad;
  hi += pad;
  const x = (i: number) => (i / (values.length - 1)) * (W - 6) + 3;
  const y = (v: number) => H - 3 - ((v - lo) / (hi - lo)) * (H - 6);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const last = values[values.length - 1];
  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (values.length - 1));
    setHover({ x: e.clientX - r.left, y: 0, i: Math.max(0, Math.min(values.length - 1, i)) });
  };
  return (
    <div className="chart-wrap">
      <svg ref={ref} className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }} onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={`Trend, last value ${last?.toFixed(digits)} ${unit}`}>
        {threshold !== undefined && <line x1={0} x2={W} y1={y(threshold)} y2={y(threshold)} stroke="var(--ink-3)" strokeDasharray="3 3" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        <path className="chart-line" pathLength={1} d={d} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {hover && <line x1={x(hover.i)} x2={x(hover.i)} y1={0} y2={H} stroke="var(--rule-strong)" vectorEffect="non-scaling-stroke" />}
        <circle cx={x(hover ? hover.i : values.length - 1)} cy={y(values[hover ? hover.i : values.length - 1])} r={3} fill={color} stroke="var(--surface)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      {hover && (
        <div className="tip" style={{ left: Math.min(hover.x + 10, 180), top: -6 }}>
          {labels?.[hover.i] && <div className="t">{labels[hover.i]}</div>}
          <b>{values[hover.i]?.toFixed(digits)}</b> {unit}
        </div>
      )}
    </div>
  );
}

// Trend chart (1-2 series over time)
export interface Series { name: string; color: string; values: (number | null)[]; dash?: string }

export function TrendChart({ times, series, yMin, yMax, unit = '', digits = 1, height = 200, threshold, thresholdLabel, bands, markMax, legend = true }: {
  times: string[]; series: Series[]; yMin?: number; yMax?: number; unit?: string; digits?: number; height?: number;
  threshold?: number; thresholdLabel?: string; bands?: { from: number; to: number; color: string }[];
  /** label the highest point of the first series ("Max = 68") */ markMax?: boolean; legend?: boolean;
}) {
  const W = 640;
  const H = height;
  const m = { l: 36, r: 64, t: 10, b: 22 };
  const ref = useRef<SVGSVGElement>(null);
  const { hover, setHover } = useHover();
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null && Number.isFinite(v)));
  const lo = yMin ?? Math.min(...all, threshold ?? Infinity);
  const hi = yMax ?? Math.max(...all, threshold ?? -Infinity);
  const n = times.length;
  if (n < 2 || !all.length) return <div className="empty">Collecting data…</div>;
  // x is time-based: at 10× / 60× the sim samples are not evenly spaced in line time
  const ms = times.map((t) => Date.parse(t));
  const t0 = ms[0];
  const span = ms[n - 1] - t0 || 1;
  const xt = (t: number) => m.l + ((t - t0) / span) * (W - m.l - m.r);
  const x = (i: number) => xt(ms[i]);
  const y = (v: number) => m.t + (1 - (v - lo) / (hi - lo || 1)) * (H - m.t - m.b);
  const ticks = niceTicks(lo, hi, 4);
  const tFrac = [0, 0.5, 1];
  const fmtT = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const want = t0 + ((px - m.l) / (W - m.l - m.r)) * span;
    let i = 0;
    for (let k = 1; k < n; k++) if (Math.abs(ms[k] - want) < Math.abs(ms[i] - want)) i = k;
    setHover({ x: e.clientX - r.left, y: e.clientY - r.top, i });
  };
  // direct end labels: push apart so they never overlap (12 px minimum)
  const labelY: Record<string, number> = {};
  const wanted: [string, number][] = series.flatMap((s) => {
    const li = lastIndex(s.values);
    return li < 0 ? [] : [[s.name, y(s.values[li] as number)] as [string, number]];
  });
  if (threshold !== undefined && thresholdLabel) wanted.push(['threshold', y(threshold)]);
  wanted.sort((a, b) => a[1] - b[1]);
  wanted.forEach(([k, v], i) => {
    labelY[k] = i === 0 ? v : Math.max(v, labelY[wanted[i - 1][0]] + 12);
  });
  // smooth curve through the points (Catmull-Rom as cubic Béziers), broken where a value is missing
  const path = (vals: (number | null)[]) => {
    const runs: [number, number][][] = [];
    let cur: [number, number][] = [];
    vals.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) { if (cur.length) runs.push(cur); cur = []; return; }
      cur.push([x(i), y(v)]);
    });
    if (cur.length) runs.push(cur);
    return runs.map((p) => {
      if (p.length < 3) return p.map(([px, py], k) => `${k ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
      // monotone cubic (Fritsch–Carlson): smooth, but never dips below or rises above the data between points
      const n2 = p.length;
      const dx: number[] = [], dy: number[] = [], sl: number[] = [];
      for (let k = 0; k < n2 - 1; k++) { dx[k] = p[k + 1][0] - p[k][0] || 1e-6; dy[k] = p[k + 1][1] - p[k][1]; sl[k] = dy[k] / dx[k]; }
      const t: number[] = [sl[0]];
      for (let k = 1; k < n2 - 1; k++) t[k] = sl[k - 1] * sl[k] <= 0 ? 0 : (3 * (dx[k - 1] + dx[k])) / ((2 * dx[k] + dx[k - 1]) / sl[k - 1] + (dx[k] + 2 * dx[k - 1]) / sl[k]);
      t[n2 - 1] = sl[n2 - 2];
      let d = `M${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`;
      for (let k = 0; k < n2 - 1; k++) {
        const h = dx[k] / 3;
        d += `C${(p[k][0] + h).toFixed(1)},${(p[k][1] + h * t[k]).toFixed(1)} ${(p[k + 1][0] - h).toFixed(1)},${(p[k + 1][1] - h * t[k + 1]).toFixed(1)} ${p[k + 1][0].toFixed(1)},${p[k + 1][1].toFixed(1)}`;
      }
      return d;
    }).join('');
  };
  const areaFor = (s: Series) => {
    const idx = s.values.map((v, i) => (v === null || !Number.isFinite(v) ? -1 : i)).filter((i) => i >= 0);
    if (idx.length < 2) return null;
    const base = H - m.b;
    return `${path(s.values)}L${x(idx[idx.length - 1]).toFixed(1)},${base}L${x(idx[0]).toFixed(1)},${base}Z`;
  };
  const gid = `fade-${series.map((s) => s.name).join('-').replace(/\W/g, '')}`;
  return (
    <div className="chart-wrap">
      {legend && series.length > 1 && (
        <div className="legend" style={{ marginBottom: 6 }}>
          {series.map((s) => (
            <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>
          ))}
        </div>
      )}
      <svg ref={ref} className="chart" viewBox={`0 0 ${W} ${H}`} onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={`${series.map((s) => s.name).join(' and ')} over time`}>
        {bands?.map((b, i) => (
          <rect key={i} x={m.l} width={W - m.l - m.r} y={y(Math.min(hi, b.to))} height={Math.max(0, y(Math.max(lo, b.from)) - y(Math.min(hi, b.to)))} fill={b.color} />
        ))}
        {ticks.map((t) => (
          <g key={t}>
            <line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} />
            <text x={m.l - 6} y={y(t) + 3.5} textAnchor="end">{t}</text>
          </g>
        ))}
        {tFrac.map((f) => (
          <text key={f} x={xt(t0 + f * span)} y={H - 6} textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}>{fmtT(new Date(t0 + f * span).toISOString())}</text>
        ))}
        {threshold !== undefined && (
          <g>
            <line x1={m.l} x2={W - m.r} y1={y(threshold)} y2={y(threshold)} stroke="var(--orange)" strokeDasharray="4 4" />
            {thresholdLabel && <text x={m.l + 6} y={y(threshold) - 6} style={{ fill: 'var(--orange)' }}>{thresholdLabel}</text>}
          </g>
        )}
        {!series[0].dash && (() => {
          const d = areaFor(series[0]);
          return d ? (
            <g>
              <defs>
                <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={series[0].color} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={series[0].color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <path className="chart-area" d={d} fill={`url(#${gid})`} />
            </g>
          ) : null;
        })()}
        {series.map((s) => (
          <path key={s.name} className="chart-line" d={path(s.values)} pathLength={s.dash ? undefined : 1} fill="none" stroke={s.color} strokeWidth={2.5} strokeDasharray={s.dash} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {series.map((s) => {
          const lastI = lastIndex(s.values);
          if (lastI < 0) return null;
          const v = s.values[lastI] as number;
          return (
            <g key={`${s.name}-end`}>
              <circle cx={x(lastI)} cy={y(v)} r={3.5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
              <text x={x(lastI) + 7} y={(labelY[s.name] ?? y(v)) + 3.5} style={{ fill: 'var(--ink-2)' }}>{v.toFixed(digits)}{unit && ` ${unit}`}</text>
            </g>
          );
        })}
        {markMax && (() => {
          const vals = series[0].values;
          let mi = -1;
          vals.forEach((v, i) => { if (v !== null && Number.isFinite(v) && (mi < 0 || v > (vals[mi] as number))) mi = i; });
          if (mi < 0) return null;
          const mx = x(mi), my = y(vals[mi] as number);
          const text = `Max = ${(vals[mi] as number).toFixed(digits)}`;
          const tw = text.length * 6.6 + 16;
          const bx = Math.min(Math.max(mx - tw / 2, m.l), W - m.r - tw);
          const by = my - 36 < m.t + 4 ? my + 14 : my - 36;   // below the point when it sits at the top
          return (
            <g className="max-mark">
              <rect x={bx} y={by} width={tw} height={22} rx={6} />
              <text x={bx + tw / 2} y={by + 15} textAnchor="middle">{text}</text>
              <circle cx={mx} cy={my} r={9} className="max-halo" />
              <circle cx={mx} cy={my} r={4.5} fill={series[0].color} stroke="var(--card-solid)" strokeWidth={2} />
            </g>
          );
        })()}
        {hover && (
          <g>
            <line x1={x(hover.i)} x2={x(hover.i)} y1={m.t} y2={H - m.b} stroke="var(--ink-3)" />
            {series.map((s) => {
              const v = s.values[hover.i];
              return v === null || !Number.isFinite(v) ? null : <circle key={s.name} cx={x(hover.i)} cy={y(v)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />;
            })}
          </g>
        )}
      </svg>
      {hover && (
        <div className="tip" style={{ left: hover.x > 320 ? hover.x - 150 : hover.x + 12, top: Math.max(0, hover.y - 50) }}>
          <div className="t">{new Date(times[hover.i]).toLocaleTimeString('en-GB')}</div>
          {series.map((s) => (
            <div className="row" key={s.name}>
              <span className="sw" style={{ background: s.color }} />
              {s.name}: <b>{s.values[hover.i] == null ? '–' : (s.values[hover.i] as number).toFixed(digits)}</b> {unit}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const lastIndex = (vals: (number | null)[]) => {
  for (let i = vals.length - 1; i >= 0; i--) if (vals[i] !== null && Number.isFinite(vals[i] as number)) return i;
  return -1;
};

function niceTicks(lo: number, hi: number, count: number) {
  const span = hi - lo || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(Math.round(t * 1000) / 1000);
  return out;
}

// OEE meter (ring)
export function Meter({ value, label, sub }: { value: number; label: string; sub?: ReactNode }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const arc = 0.75; // 270° meter
  const v = Math.max(0, Math.min(100, value || 0));
  return (
    <div style={{ display: 'grid', placeItems: 'center' }}>
      <svg viewBox="0 0 140 128" style={{ width: '100%', maxWidth: 170 }} role="img" aria-label={`${label} ${v.toFixed(1)} percent`}>
        <g transform="rotate(135 70 70)">
          <circle cx={70} cy={70} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={11} strokeDasharray={`${c * arc} ${c}`} strokeLinecap="round" />
          <circle cx={70} cy={70} r={r} fill="none" stroke="var(--chain)" strokeWidth={11} strokeDasharray={`${c * arc * (v / 100)} ${c}`} strokeLinecap="round" style={{ transition: 'stroke-dasharray .6s ease' }} />
        </g>
        <text x={70} y={74} textAnchor="middle" style={{ fontFamily: 'var(--font-num)', fontWeight: 700, fontSize: 32, fill: 'var(--ink)' }}>{v.toFixed(1)}</text>
        <text x={70} y={93} textAnchor="middle" style={{ fontSize: 12, fill: 'var(--ink-3)' }}>{label} %</text>
      </svg>
      {sub}
    </div>
  );
}

// grouped horizontal bars (two series side by side)
export function BarCompare({ rows, a, b, unit = '', digits = 1 }: {
  rows: { label: string; a: number; b: number }[]; a: { name: string; color: string }; b: { name: string; color: string }; unit?: string; digits?: number;
}) {
  const W = 560;
  const rowH = 44;
  const m = { l: 128, r: 64, t: 4 };
  const H = m.t + rows.length * rowH;
  const max = useMemo(() => Math.max(1, ...rows.flatMap((r) => [r.a, r.b])), [rows]);
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const x = (v: number) => (v / max) * (W - m.l - m.r);
  const barH = 14;
  return (
    <div className="chart-wrap" ref={ref}>
      <div className="legend" style={{ marginBottom: 6 }}>
        <span><i style={{ background: a.color }} />{a.name}</span>
        <span><i style={{ background: b.color }} />{b.name}</span>
      </div>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${a.name} versus ${b.name}`}>
        {rows.map((r, i) => {
          const y0 = m.t + i * rowH + 6;
          return (
            <g
              key={r.label}
              onPointerMove={(e) => {
                const box = ref.current!.getBoundingClientRect();
                setHover({ i, x: e.clientX - box.left, y: e.clientY - box.top });
              }}
              onPointerLeave={() => setHover(null)}
            >
              <rect x={0} y={y0 - 4} width={W} height={rowH - 4} fill="transparent" />
              <text x={m.l - 10} y={y0 + barH + 3} textAnchor="end" style={{ fill: 'var(--ink-2)', fontSize: 12 }}>{r.label}</text>
              <path d={hbar(m.l, y0, x(r.a), barH)} fill={a.color} />
              <path d={hbar(m.l, y0 + barH + 2, x(r.b), barH)} fill={b.color} />
              <text x={m.l + x(r.a) + 6} y={y0 + 11} style={{ fill: 'var(--ink-3)' }}>{r.a.toFixed(digits)}</text>
              <text x={m.l + x(r.b) + 6} y={y0 + barH + 13} style={{ fill: 'var(--ink)' }}>{r.b.toFixed(digits)}</text>
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="tip" style={{ left: Math.min(hover.x + 12, 360), top: hover.y - 40 }}>
          <div className="t">{rows[hover.i].label}</div>
          <div className="row"><span className="sw" style={{ background: a.color }} />{a.name}: <b>{rows[hover.i].a.toFixed(digits)}</b> {unit}</div>
          <div className="row"><span className="sw" style={{ background: b.color }} />{b.name}: <b>{rows[hover.i].b.toFixed(digits)}</b> {unit}</div>
        </div>
      )}
    </div>
  );
}

// bar anchored at the baseline (square), 4px rounded data end
function hbar(x0: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h / 2);
  if (w <= 0.5) return `M${x0},${y}h0.5v${h}h-0.5z`;
  return `M${x0},${y}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 -${r},${r}h-${w - r}z`;
}
