// Counting numbers, gauge and meter. All respect prefers-reduced-motion.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fmt } from '../lib/format';

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

/** Number that tweens from its previous value to the new one (700 ms, ease-out). */
export function Num({ value, digits = 0, ms = 700 }: { value: number | null | undefined; digits?: number; ms?: number }) {
  const [shown, setShown] = useState(value ?? 0);
  const from = useRef(value ?? 0);
  const raf = useRef(0);
  useEffect(() => {
    if (value == null || !Number.isFinite(value)) return;
    if (reduced()) { setShown(value); from.current = value; return; }
    const start = performance.now();
    const a = from.current;
    cancelAnimationFrame(raf.current);
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const v = a + (value - a) * ease(t);
      setShown(v);
      from.current = v;
      if (t < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [value, ms]);
  if (value == null || !Number.isFinite(value)) return <>–</>;
  return <>{fmt(shown, digits)}</>;
}

/** Thin flat bar, value 0..1. The fill scales with transform (no layout animation). */
export function Meter({ value, tone = 'brand' }: { value: number; tone?: 'brand' | 'run' | 'warn' | 'fault' }) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <span className={`meter meter-${tone}`} aria-hidden>
      <span style={{ transform: `scaleX(${v.toFixed(3)})` }} />
    </span>
  );
}

/** 240° radial gauge: value against a target, animated arc, big counting number in the middle. */
export function Gauge({ value, max, target, digits = 1, unit, label, sub }: {
  value: number; max: number; target?: number; digits?: number; unit?: string; label: string; sub?: ReactNode;
}) {
  const R = 78, C = 2 * Math.PI * R, ARC = 240 / 360;
  const frac = Math.max(0, Math.min(1, value / (max || 1)));
  const tAngle = target !== undefined ? -210 + 240 * Math.min(1, target / (max || 1)) : null;
  const tx = tAngle !== null ? 100 + (R + 13) * Math.cos((tAngle * Math.PI) / 180) : 0;
  const ty = tAngle !== null ? 100 + (R + 13) * Math.sin((tAngle * Math.PI) / 180) : 0;
  return (
    <figure className="gauge" aria-label={`${label}: ${fmt(value, digits)} ${unit ?? ''}`}>
      <svg viewBox="0 0 200 180">
        <g transform="rotate(150 100 100)">
          <circle cx="100" cy="100" r={R} className="gauge-track" strokeDasharray={`${C * ARC} ${C}`} />
          <circle cx="100" cy="100" r={R} className="gauge-fill" stroke="var(--brand)" strokeDasharray={`${C * ARC * frac} ${C}`} />
        </g>
        {tAngle !== null && (
          <g className="gauge-target">
            <circle cx={tx} cy={ty} r={4} />
          </g>
        )}
      </svg>
      <figcaption>
        <span className="gauge-value num"><Num value={value} digits={digits} /></span>
        {unit && <span className="gauge-unit">{unit}</span>}
        <span className="gauge-label">{label}</span>
        {sub && <span className="gauge-sub">{sub}</span>}
      </figcaption>
    </figure>
  );
}
