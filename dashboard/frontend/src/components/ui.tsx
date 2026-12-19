// Shared primitives: sections, figures, severity, icons, the FlowGuard mark.
import type { CSSProperties, ReactNode, SVGProps } from 'react';
import { PROV_TEXT } from '../lib/format';
import { Meter } from './Motion';
import type { ProvTag, Severity } from '../api/contract';

/** Quiet provenance marker: a small superscript word with a tooltip. Legend lives in the footer. */
export function Prov({ tag, note }: { tag: ProvTag | string; note?: string }) {
  const t = (tag in PROV_TEXT ? tag : 'derived') as ProvTag;
  const label = PROV_TEXT[t];
  const text = note ? `${label}: ${note}` : label;
  return (
    <sup className={`prov prov-${t}`} title={text} aria-label={`Source: ${text}`} tabIndex={0}>
      {t}
    </sup>
  );
}

/** A section of a view: a plain heading row and content. No container chrome. */
export function Section({ title, aside, children, className = '', id }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={`section ${className}`} aria-labelledby={id}>
      {(title || aside) && (
        <header className="section-head">
          {title && <h2 id={id}>{title}</h2>}
          {aside && <div className="section-aside">{aside}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** Segmented control (aria-pressed buttons in a labelled group). */
export function Seg<T extends string | number>({ label, value, options, onChange, disabled }: {
  label: string; value: T | undefined; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={value === o.value} disabled={disabled} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

type IconProps = SVGProps<SVGSVGElement>;
const base = (p: IconProps) => ({ viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, ...p });

export const Icon = {
  check: (p: IconProps) => <svg {...base(p)}><path d="M5 12l5 5 9-10" /></svg>,
  lock: (p: IconProps) => <svg {...base(p)}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>,
  info: (p: IconProps) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></svg>,
  warn: (p: IconProps) => <svg {...base(p)}><path d="M12 3l10 18H2L12 3zM12 10v5M12 18v.5" /></svg>,
  alarm: (p: IconProps) => <svg {...base(p)}><path d="M8 3h8l5 5v8l-5 5H8l-5-5V8l5-5zM12 8v5M12 16v.5" /></svg>,
  critical: (p: IconProps) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" /></svg>,
  wrench: (p: IconProps) => <svg {...base(p)}><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6z" /></svg>,
  sun: (p: IconProps) => <svg {...base(p)}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>,
  moon: (p: IconProps) => <svg {...base(p)}><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" /></svg>,
  sound: (p: IconProps) => <svg {...base(p)}><path d="M4 9h4l5-4v14l-5-4H4V9zM17 9a4 4 0 0 1 0 6" /></svg>,
  home: (p: IconProps) => <svg {...base(p)}><path d="M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5" /></svg>,
  gauge: (p: IconProps) => <svg {...base(p)}><path d="M4 18a8 8 0 1 1 16 0M12 18l4-6" /><circle cx="12" cy="18" r="1.2" /></svg>,
  play: (p: IconProps) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M10 9l5 3-5 3V9z" /></svg>,
  bell: (p: IconProps) => <svg {...base(p)}><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2zM10 20a2 2 0 0 0 4 0" /></svg>,
  bolt: (p: IconProps) => <svg {...base(p)}><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" /></svg>,
  sliders: (p: IconProps) => <svg {...base(p)}><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></svg>,
  cube: (p: IconProps) => <svg {...base(p)}><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM4 7.5l8 4.5 8-4.5M12 12v9" /></svg>,
  external: (p: IconProps) => <svg {...base(p)}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>,
  plus: (p: IconProps) => <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>,
  pause: (p: IconProps) => <svg {...base(p)}><path d="M9 5v14M15 5v14" /></svg>,
  bottle: (p: IconProps) => <svg {...base(p)}><path d="M10 2h4v3l2 3v12a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V8l2-3V2z" /></svg>,
  clock: (p: IconProps) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  thermo: (p: IconProps) => <svg {...base(p)}><path d="M10 13.5V5a2 2 0 0 1 4 0v8.5a4 4 0 1 1-4 0zM12 9v7" /></svg>,
  drop: (p: IconProps) => <svg {...base(p)}><path d="M12 3c4 5 6.5 8.4 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 11.4 8 8 12 3z" /></svg>,
  spill: (p: IconProps) => <svg {...base(p)}><path d="M9 3c2 3 3.5 5 3.5 6.8a3.5 3.5 0 0 1-7 0C5.5 8 7 6 9 3zM3 20c3-1.5 6-1.5 9 0s6 1.5 9 0" /></svg>,
  stack: (p: IconProps) => <svg {...base(p)}><path d="M4 7l8-4 8 4-8 4-8-4zM4 12l8 4 8-4M4 17l8 4 8-4" /></svg>,
  rate: (p: IconProps) => <svg {...base(p)}><path d="M3 17l5-5 4 3 8-8M15 7h5v5" /></svg>,
};

const SEV_TEXT: Record<Severity, string> = { INFO: 'Info', WARNING: 'Warning', ALARM: 'Alarm', CRITICAL: 'Critical' };

export function SevIcon({ s }: { s: Severity }) {
  const C = s === 'INFO' ? Icon.info : s === 'WARNING' ? Icon.warn : s === 'ALARM' ? Icon.alarm : Icon.critical;
  return <C />;
}

/** Severity always shows icon + word, never colour alone. */
export function Sev({ s }: { s: Severity }) {
  return (
    <span className={`sev sev-${s}`}>
      <SevIcon s={s} />
      {SEV_TEXT[s]}
    </span>
  );
}

/** A drop of product under a filler nozzle: the FlowGuard mark. */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 28 28" aria-hidden>
      <rect x="3" y="2" width="22" height="5" rx="1.5" fill="var(--steel)" />
      <rect x="12" y="7" width="4" height="6" fill="var(--steel)" />
      <path d="M14 13c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9z" fill="var(--product)" />
    </svg>
  );
}

/** The FlowGuard wordmark: "flowguard" in one heavy face, every letter filled like a bottle: ink above, green
 *  below, split by a wavy liquid surface that sits at its own height on each letter. */
// [surface level in em from the top of the letter, wave phase in em] for f l o w g u a r d
const LIQUID: [number, number][] = [
  [0.44, 0.1], [0.36, 0.45], [0.56, 0.2], [0.47, 0.6], [0.61, 0.05], [0.41, 0.35], [0.53, 0.5], [0.45, 0.15], [0.5, 0.4],
];
export function Wordmark({ size = 30 }: { size?: number }) {
  return (
    <span className="wordmark" style={{ fontSize: size }} translate="no" aria-label="FlowGuard">
      {'flowguard'.split('').map((ch, i) => {
        const [lvl, x0] = LIQUID[i];
        return (
          <span
            key={i}
            className="wm-l"
            data-ch={ch}
            aria-hidden
            style={{ '--lvl': `${lvl}em`, '--x0': `${x0}em` } as CSSProperties}
          >
            {ch}
          </span>
        );
      })}
    </span>
  );
}

/** Gradient figure tile (the R style): label, big number, unit, one line on where it comes from. */
export type TileTone = 'blue' | 'aqua' | 'magenta' | 'violet' | 'good' | 'warn' | 'bad';
/** Glass figure card: an icon chip in the tile's hue, the label, a big number in ink, one line on its source. */
export function Tile({ label, value, unit, sub, tone = 'blue', icon }: {
  label: ReactNode; value: ReactNode; unit?: string; sub?: ReactNode; tone?: TileTone; icon?: ReactNode;
}) {
  return (
    <div className={`tile tile-${tone}`}>
      <span className="tile-label">{icon && <span className="tile-chip" aria-hidden>{icon}</span>}{label}</span>
      <span className="tile-value"><span className="num">{value}</span>{unit && <small>{unit}</small>}</span>
      {sub && <span className="tile-sub">{sub}</span>}
    </div>
  );
}

/** Thin glowing ring, value 0..1, with the figure in its centre. */
export function Ring({ value, size = 132, stroke = 10, tone = 'cyan', children, label }: {
  value: number; size?: number; stroke?: number; tone?: 'cyan' | 'violet' | 'orange' | 'red' | 'green' | 'slate'; children?: ReactNode; label: string;
}) {
  const r = (size - stroke) / 2 - 4;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <figure className={`ring ring-${tone}`} style={{ width: size, height: size }} aria-label={label}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden>
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        <circle
          className="ring-fill" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke}
          strokeDasharray={`${(c * v).toFixed(1)} ${c.toFixed(1)}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <figcaption>{children}</figcaption>
    </figure>
  );
}

/** One figure: label, number, unit, one line saying where it comes from. Tone only when abnormal. */
export function Stat({ label, value, unit, sub, tone, prov, meter }: {
  label: ReactNode; value: ReactNode; unit?: string; sub?: ReactNode; tone?: 'warn' | 'fault' | 'good'; prov?: ReactNode; meter?: number;
}) {
  return (
    <div className={`stat${tone ? ` stat-${tone}` : ''}`}>
      <span className="stat-label">{label}{prov}</span>
      <span className="stat-value"><span className="num">{value}</span>{unit && <small>{unit}</small>}</span>
      {meter !== undefined && <Meter value={meter} tone={tone === 'fault' ? 'fault' : tone === 'warn' ? 'warn' : 'brand'} />}
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

/** Page intro: one sentence of what the page is for, and tools on the right. */
export function PageIntro({ children, tools }: { children?: ReactNode; tools?: ReactNode }) {
  return (
    <div className="lead">
      {children ? <p>{children}</p> : <span />}
      {tools && <div className="page-tools">{tools}</div>}
    </div>
  );
}
