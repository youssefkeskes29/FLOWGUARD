// Donut, split ring, bars, IBC vessel and arc gauge, as plain SVG.
import { useId, useState, type ReactNode } from 'react';
import { fmt } from '../lib/format';

const polar = (cx: number, cy: number, r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
};
const arc = (cx: number, cy: number, r: number, a0: number, a1: number) => {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

export interface Slice { key: string; label: string; value: number; color: string }

/** Segmented ring; each segment carries its share. Empty data keeps the ring as a grey track. */
export function Donut({ slices, size = 180, unit = '', empty = 'Nothing yet', center }: {
  slices: Slice[]; size?: number; unit?: string; empty?: string; center?: ReactNode;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const cx = size / 2, r = size / 2 - 22, w = 20, GAP = total > 0 && slices.filter((s) => s.value > 0).length > 1 ? 2.2 : 0;
  let a = 0;
  const segs = slices.filter((s) => s.value > 0).map((s) => {
    const sweep = (s.value / total) * 360;
    const seg = { ...s, a0: a + GAP / 2, a1: a + sweep - GAP / 2, mid: a + sweep / 2, pct: (s.value / total) * 100 };
    a += sweep;
    return seg;
  });
  const shown = hover ? segs.find((s) => s.key === hover) : null;
  return (
    <div className="donut">
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={segs.map((s) => `${s.label} ${fmt(s.pct)} %`).join(', ') || empty}>
        <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--track)" strokeWidth={w} />
        {segs.map((s) => (
          s.a1 - s.a0 >= 359.5
            ? <circle key={s.key} cx={cx} cy={cx} r={r} fill="none" stroke={s.color} strokeWidth={w} onPointerEnter={() => setHover(s.key)} onPointerLeave={() => setHover(null)} />
            : <path key={s.key} d={arc(cx, cx, r, s.a0, s.a1)} fill="none" stroke={s.color} strokeWidth={hover === s.key ? w + 4 : w} onPointerEnter={() => setHover(s.key)} onPointerLeave={() => setHover(null)} />
        ))}
        {segs.filter((s) => s.pct >= 7).map((s) => {
          const [x, y] = polar(cx, cx, r + w / 2 + 12, s.mid);
          return <text key={s.key} x={x} y={y + 4} textAnchor="middle" className="donut-pct">{fmt(s.pct)}%</text>;
        })}
        <foreignObject x={cx - r + w / 2} y={cx - r + w / 2} width={2 * r - w} height={2 * r - w}>
          <div className="donut-center">
            {shown ? <><b>{fmt(shown.value)}{unit}</b><span>{shown.label}</span></> : total > 0 ? center : <span>{empty}</span>}
          </div>
        </foreignObject>
      </svg>
      <ul className="vlegend">
        {slices.map((s) => (
          <li key={s.key} onPointerEnter={() => setHover(s.key)} onPointerLeave={() => setHover(null)}>
            <i style={{ borderColor: s.color }} />
            <span>{s.label}</span>
            <b>{total ? `${fmt((s.value / total) * 100)} %` : '–'}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Thick two-part ring (a and b of one whole) with a hairline inside and the total in the middle. */
export function SplitRing({ a, b, total, totalLabel, size = 180 }: { a: Slice; b: Slice; total: ReactNode; totalLabel: string; size?: number }) {
  const sum = a.value + b.value;
  const cx = size / 2, r = size / 2 - 16, w = 22;
  const aDeg = sum ? (a.value / sum) * 360 : 0;
  const GAP = a.value && b.value ? 3 : 0;
  return (
    <div className="donut">
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={`${a.label} ${fmt(a.value)}, ${b.label} ${fmt(b.value)}`}>
        <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--track)" strokeWidth={w} />
        {sum > 0 && (aDeg >= 359.9 ? <circle cx={cx} cy={cx} r={r} fill="none" stroke={a.color} strokeWidth={w} /> : aDeg > 0 && <path d={arc(cx, cx, r, GAP / 2, aDeg - GAP / 2)} fill="none" stroke={a.color} strokeWidth={w} strokeLinecap="butt" />)}
        {sum > 0 && b.value > 0 && (aDeg <= 0.1 ? <circle cx={cx} cy={cx} r={r} fill="none" stroke={b.color} strokeWidth={w} /> : <path d={arc(cx, cx, r, aDeg + GAP / 2, 360 - GAP / 2)} fill="none" stroke={b.color} strokeWidth={w} />)}
        <circle cx={cx} cy={cx} r={r - w / 2 - 10} fill="none" stroke="var(--line-2)" strokeWidth={1} />
        <foreignObject x={cx - r + w} y={cx - r + w} width={2 * (r - w)} height={2 * (r - w)}>
          <div className="donut-center"><span>{totalLabel}</span><b>{total}</b></div>
        </foreignObject>
      </svg>
      <ul className="vlegend">
        {[a, b].map((s) => (
          <li key={s.key}>
            <i style={{ borderColor: s.color }} />
            <span>{s.label}</span>
            <b>{sum ? `${fmt((s.value / sum) * 100, 1)} %` : '–'}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Vertical bars on recessive gridlines, one hue with a vertical fade, the highlighted bar fully opaque. */
export function Bars({ data, height = 200, unit = '', digits = 0, highlight, color = 'var(--c1)', color2 = 'var(--c5b)' }: {
  data: { label: string; value: number }[]; height?: number; unit?: string; digits?: number; highlight?: number; color?: string; color2?: string;
}) {
  const gid = useId().replace(/:/g, '');
  const [hover, setHover] = useState<number | null>(null);
  const W = 330, H = height, m = { l: 30, r: 6, t: 12, b: 26 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const bw = (W - m.l - m.r) / data.length;
  const barW = Math.min(34, bw * 0.56);
  const y = (v: number) => m.t + (1 - v / top) * (H - m.t - m.b);
  if (!data.length) return <p className="empty">Nothing to show yet.</p>;
  return (
    <div className="chart-wrap">
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={data.map((d) => `${d.label} ${fmt(d.value, digits)}${unit}`).join(', ')}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} />
            <stop offset="100%" stopColor={color2} />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} />
            <text x={m.l - 6} y={y(t) + 4} textAnchor="end">{fmt(t, step < 1 ? 1 : 0)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = m.l + i * bw + (bw - barW) / 2;
          const h = Math.max(0, y(0) - y(d.value));
          const dim = highlight !== undefined && highlight !== i && hover !== i;
          return (
            <g key={d.label} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <rect x={m.l + i * bw} y={m.t} width={bw} height={H - m.t - m.b} fill="transparent" />
              {h > 0 && <path d={`M${x} ${y(0)}V${y(d.value) + 4}a4 4 0 0 1 4 -4h${barW - 8}a4 4 0 0 1 4 4V${y(0)}z`} fill={`url(#${gid})`} opacity={dim ? 0.55 : 1} />}
              <text x={x + barW / 2} y={H - 8} textAnchor="middle" className={highlight === i ? 'bar-on' : undefined}>{d.label}</text>
              {hover === i && <text x={x + barW / 2} y={y(d.value) - 6} textAnchor="middle" className="bar-val">{fmt(d.value, digits)}{unit}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
const niceStep = (s: number) => {
  const mag = 10 ** Math.floor(Math.log10(Math.max(s, 1e-6)));
  return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= s) ?? s;
};

/** Round vessel with liquid at `pct` (0..100), a 10 % line, and a reading on each side. */
export function Vessel({ pct, left, right, size = 150, liquid = 'var(--c5)', warnAt = 10 }: {
  pct: number; left: { value: ReactNode; label: string }; right: { value: ReactNode; label: string }; size?: number; liquid?: string; warnAt?: number;
}) {
  const id = useId().replace(/:/g, '');
  const p = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const c = size / 2, r = size / 2 - 6;
  const ly = c + r - (2 * r * p) / 100;
  const wy = c + r - (2 * r * warnAt) / 100;
  return (
    <div className="vessel">
      <div className="vessel-side"><b>{left.value}</b><span>{left.label}</span></div>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={`Tank at ${fmt(p)} percent`}>
        <defs>
          <clipPath id={`v-${id}`}><circle cx={c} cy={c} r={r} /></clipPath>
          <linearGradient id={`l-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={liquid} stopOpacity={0.95} />
            <stop offset="100%" stopColor={liquid} stopOpacity={0.6} />
          </linearGradient>
        </defs>
        <circle cx={c} cy={c} r={r} className="vessel-glass" />
        <g clipPath={`url(#v-${id})`}>
          <path className="vessel-liquid" style={{ ['--vw' as string]: `${size}px` }} d={`M${-size} ${ly} Q ${-size * 0.75} ${ly - 5} ${-size * 0.5} ${ly} T 0 ${ly} T ${size * 0.5} ${ly} T ${size} ${ly} V ${size} H ${-size} Z`} fill={`url(#l-${id})`} />
          <line x1="0" x2={size} y1={wy} y2={wy} className="vessel-warn" />
          <circle cx={c - r * 0.35} cy={c - r * 0.45} r={r * 0.5} className="vessel-shine" />
        </g>
        <circle cx={c} cy={c} r={r} className="vessel-rim" />
        <text x={c} y={Math.min(ly + 26, c + r - 12)} textAnchor="middle" className="vessel-pct">{fmt(p)}%</text>
      </svg>
      <div className="vessel-side r"><b>{right.value}</b><span>{right.label}</span></div>
    </div>
  );
}

/** 270° gauge with a knob at the value; tone follows the status of the value. */
export function ArcGauge({ value, max, label, unit, status, tone = 'good', size = 190 }: {
  value: number | null; max: number; label: ReactNode; unit?: string; status: string; tone?: 'good' | 'warn' | 'bad' | 'neutral'; size?: number;
}) {
  const c = size / 2, r = size / 2 - 18;
  const v = value === null ? 0 : Math.max(0, Math.min(1, value / (max || 1)));
  const a0 = -135, a1 = 135, av = a0 + (a1 - a0) * v;
  const [kx, ky] = polar(c, c, r, av);
  const ticks = Array.from({ length: 28 }, (_, i) => a0 + ((a1 - a0) * i) / 27);
  return (
    <figure className={`gauge2 g-${tone}`} style={{ width: size }} aria-label={`${typeof label === 'string' ? label : ''} ${value === null ? 'unknown' : fmt(value)} ${unit ?? ''}, ${status}`}>
      <svg viewBox={`0 0 ${size} ${size * 0.86}`} width={size} height={size * 0.86} aria-hidden>
        {ticks.map((t, i) => {
          const [x0, y0] = polar(c, c, r - 16, t);
          const [x1, y1] = polar(c, c, r - 11, t);
          return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} className={t <= av ? 'g-tick on' : 'g-tick'} />;
        })}
        <path d={arc(c, c, r, a0, a1)} className="g-track" />
        {v > 0.005 && <path d={arc(c, c, r, a0, av)} className="g-fill" />}
        <circle cx={kx} cy={ky} r={8} className="g-knob" />
      </svg>
      <figcaption>
        <span className="g-val">{value === null ? '–' : fmt(value)}{unit && <small>{unit}</small>}</span>
        <span className="g-status">{status}</span>
      </figcaption>
      <span className="g-label">{label}</span>
    </figure>
  );
}
