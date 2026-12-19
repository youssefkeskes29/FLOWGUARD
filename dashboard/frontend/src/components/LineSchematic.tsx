import { useEffect, useState } from 'react';
import type { LineState } from '../api/contract';
import { fmt } from '../lib/format';

const PH = [
  ['LOADING', 2.5],
  ['INDEXING', 2.0],
  ['FILL_FAST', 5.8],
  ['FILL_SLOW', 6.2],
  ['RELEASING', 1.5],
] as const;

function phaseAt(p: number) {
  let acc = 0;
  const t = p * 18;
  for (const [name, d] of PH) {
    if (t < acc + d) return { name, frac: (t - acc) / d };
    acc += d;
  }
  return { name: 'RELEASING' as const, frac: 1 };
}

const PITCH = 58;
const FX0 = 430; // x of nozzle 1
const CONV_Y = 262;
const PX_PER_MM = 0.725 * 5; // 58 px ≈ 80 mm pitch, offsets drawn 5× for visibility

function bottlePath(cx: number, yb: number) {
  const w = 17; // half body
  const n = 6; // half neck
  return `M${cx - w},${yb} V${yb - 62} Q${cx - w},${yb - 74} ${cx - n},${yb - 80} V${yb - 92} H${cx + n} V${yb - 80} Q${cx + w},${yb - 74} ${cx + w},${yb - 62} V${yb} Z`;
}

function Bottle({ cx, fill, spill, capped, dim, id }: { cx: number; fill: number; spill?: boolean; capped?: boolean; dim?: boolean; id: string }) {
  const yb = CONV_Y;
  const h = 92 * Math.max(0, Math.min(1, fill));
  return (
    <g opacity={dim ? 0.55 : 1}>
      <clipPath id={`clip-${id}`}>
        <path d={bottlePath(cx, yb)} />
      </clipPath>
      <path d={bottlePath(cx, yb)} fill="var(--sch-glass)" />
      {fill > 0 && <rect x={cx - 20} y={yb - h} width={40} height={h} fill="var(--product)" clipPath={`url(#clip-${id})`} />}
      <path d={bottlePath(cx, yb)} fill="none" stroke={spill ? 'var(--fault)' : 'var(--product)'} strokeWidth={spill ? 2 : 1.2} />
      {capped && <rect x={cx - 8} y={yb - 98} width={16} height={8} rx={2} fill="var(--sch-dark)" />}
    </g>
  );
}

export function LineSchematic({ line, speed = 1, focus }: { line: LineState | null; speed?: number; focus?: string | null }) {
  const [, setFrame] = useState(0);
  const [base, setBase] = useState({ wall: performance.now(), p: 0 });
  useEffect(() => {
    setBase({ wall: performance.now(), p: line?.phaseProgress ?? 0 });
  }, [line?.ts, line?.phaseProgress]);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      if (t - last > 33) {
        last = t;
        setFrame((f) => (f + 1) % 1e6);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!line) return <div className="empty">Waiting for line data…</div>;
  const running = line.state === 'RUNNING';
  const extrap = running && speed <= 1 ? (performance.now() - base.wall) / 1000 / 18 : 0;
  const p = Math.min(0.9999, base.p + extrap);
  const ph = running ? phaseAt(p) : { name: line.phase, frac: line.phase === 'RELEASING' ? 1 : 0.5 };
  const fillFrac = ph.name === 'FILL_FAST' ? ph.frac * 0.7 : ph.name === 'FILL_SLOW' ? 0.7 + ph.frac * 0.3 : ph.name === 'RELEASING' ? 1 : 0;
  const inFill = ph.name === 'FILL_FAST' || ph.name === 'FILL_SLOW';
  const dive = inFill ? 1 : ph.name === 'INDEXING' ? ph.frac : ph.name === 'RELEASING' ? 1 - ph.frac : 0;
  const releaseShift = ph.name === 'RELEASING' ? ph.frac * 330 : 0;
  const loadShift = ph.name === 'LOADING' ? (1 - ph.frac) * -150 : 0;
  const pumpOn = running && inFill;
  const ibc = line.ibc;
  const lvl = Math.max(0, Math.min(100, ibc.levelPct));
  const nozzleState = (o: number, spill: boolean, missing = false) => (spill ? 'bad' : missing ? 'warn' : Math.abs(o) > 3.4 ? 'bad' : Math.abs(o) > 2.6 ? 'warn' : 'ok');
  const toneColor = { ok: 'var(--sch-dark)', warn: 'var(--warn)', bad: 'var(--fault)' } as const;
  const toneInk = { ok: 'var(--ink-2)', warn: 'var(--warn-ink)', bad: 'var(--fault)' } as const;
  const focusRing = (key: string) => focus === key;
  const stopper = (x: number, engaged: boolean, label: string) => (
    <g>
      <rect x={x - 3} y={CONV_Y - 40} width={6} height={engaged ? 40 : 14} rx={2} fill={engaged ? 'var(--sch-dark)' : 'var(--sch-steel)'} />
      <rect x={x - 9} y={CONV_Y - 58} width={18} height={18} rx={3} fill="var(--plate)" stroke="var(--sch-steel-2)" />
      <text x={x} y={CONV_Y + 82} textAnchor="middle" style={{ fontSize: 15.4, fill: 'var(--ink-3)' }}>{label}</text>
    </g>
  );

  return (
    <div className="schematic-wrap">
      <style>{`
        @keyframes fg-drip { 0% { transform: translateY(0); opacity: 1 } 100% { transform: translateY(44px); opacity: 0 } }
        @keyframes fg-spin { to { transform: rotate(360deg) } }
        @keyframes fg-chain { to { stroke-dashoffset: -24 } }
        @keyframes fg-focus { 50% { opacity: .25 } }
        .fg-drip { animation: fg-drip .7s linear infinite; }
        .fg-spin { transform-box: fill-box; transform-origin: center; animation: fg-spin .8s linear infinite; }
        .fg-chain { animation: fg-chain .6s linear infinite; }
        .fg-focus { animation: fg-focus 1s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .fg-drip, .fg-spin, .fg-chain, .fg-focus { animation: none } }
      `}</style>
      <svg className="schematic" viewBox="0 0 1200 372" role="img" aria-label={`Line schematic: ${line.state.toLowerCase()}, phase ${line.phase.toLowerCase()}`}>
        <defs>
          <pattern id="cage" width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M16 0H0V16" fill="none" stroke="var(--sch-steel)" strokeWidth="1.2" />
          </pattern>
        </defs>

        {/* IBC */}
        <g>
          {focusRing('ibc') && <rect className="fg-focus" x={14} y={60} width={128} height={168} rx={10} fill="none" stroke="var(--warn)" strokeWidth={3} />}
          <rect x={24} y={70} width={108} height={148} rx={6} fill="var(--sch-tank)" stroke="var(--sch-steel-2)" strokeWidth={2} />
          <rect x={26} y={72 + 144 * (1 - lvl / 100)} width={104} height={144 * (lvl / 100)} fill="var(--product)" opacity={0.85} />
          <rect x={24} y={70} width={108} height={148} rx={6} fill="url(#cage)" />
          <text x={78} y={58} textAnchor="middle" style={{ fontSize: 19.6, fill: 'var(--ink-2)', fontWeight: 600 }}>IBC 1000 L</text>
          <text x={78} y={150} textAnchor="middle" style={{ fontSize: 33.6, fill: 'var(--ink)', fontWeight: 700, paintOrder: 'stroke', stroke: 'var(--plate)', strokeWidth: 4 }}>{fmt(ibc.levelPct, 0)}%</text>
          <text x={78} y={170} textAnchor="middle" style={{ fontSize: 18.2, fill: 'var(--ink)', paintOrder: 'stroke', stroke: 'var(--plate)', strokeWidth: 4 }}>{fmt(ibc.litres, 0)} L</text>
        </g>

        {/* pipe IBC → pump → manifold */}
        <path d="M132 206 H190 V120 M226 120 H250 V44 H770 V60" fill="none" stroke="var(--sch-steel)" strokeWidth={6} strokeLinejoin="round" />
        {pumpOn && <path d="M132 206 H190 V120 M226 120 H250 V44 H770 V60" fill="none" stroke="var(--product)" strokeWidth={2.5} strokeDasharray="6 10" className="fg-chain" />}
        <g>
          {focusRing('pump') && <circle className="fg-focus" cx={208} cy={120} r={30} fill="none" stroke="var(--warn)" strokeWidth={3} />}
          <circle cx={208} cy={120} r={20} fill="var(--plate)" stroke={pumpOn ? 'var(--sch-dark)' : 'var(--sch-steel)'} strokeWidth={3} />
          <g className={pumpOn ? 'fg-spin' : undefined}>
            <path d="M208 106 L212 120 L208 134 L204 120 Z" fill={pumpOn ? 'var(--sch-dark)' : 'var(--sch-steel-2)'} />
            <path d="M194 120 L208 116 L222 120 L208 124 Z" fill={pumpOn ? 'var(--sch-dark)' : 'var(--sch-steel-2)'} />
          </g>
          <text x={208} y={90} textAnchor="middle" style={{ fontSize: 17.5, fill: 'var(--ink-2)', fontWeight: 600 }}>Pump</text>
        </g>

        {/* conveyor */}
        <rect x={250} y={CONV_Y} width={940} height={14} rx={3} fill="var(--chain)" />
        <line x1={250} x2={1190} y1={CONV_Y + 7} y2={CONV_Y + 7} stroke="var(--chain-soft)" strokeWidth={8} strokeDasharray="10 2" className={running ? 'fg-chain' : undefined} opacity={0.65} />
        {/* drip tray under filler */}
        <rect x={FX0 - 50} y={CONV_Y + 18} width={PITCH * 5 + 100} height={10} rx={3} fill="var(--plate)" stroke="var(--sch-steel)" />

        {/* infeed: empty bottles + entry sensor */}
        <g transform={`translate(${loadShift},0)`}>
          {[0, 1, 2, 3].map((i) => (
            <Bottle key={`in${i}`} id={`in${i}`} cx={272 + i * 38} fill={0} dim />
          ))}
        </g>
        <line x1={395} x2={395} y1={CONV_Y - 98} y2={CONV_Y - 4} stroke="var(--chain)" strokeDasharray="2 3" opacity={0.7} />
        <text x={395} y={CONV_Y - 104} textAnchor="middle" style={{ fontSize: 15.4, fill: 'var(--ink-3)' }}>entry {line.counters.input}/6</text>
        {stopper(FX0 - 38, line.stoppers.input, 'input')}
        {stopper(FX0 + PITCH * 2.5, line.stoppers.middle, 'middle')}
        {stopper(FX0 + PITCH * 5 + 38, line.stoppers.output, 'output')}

        {/* filler frame + manifold */}
        <rect x={FX0 - 46} y={56} width={PITCH * 5 + 92} height={10} rx={3} fill="var(--sch-steel-2)" />
        <text x={FX0 + PITCH * 2.5} y={30} textAnchor="middle" style={{ fontSize: 18.2, fill: 'var(--ink-2)', fontWeight: 600 }}>
          filler, 6 nozzles ({line.phase.replace('_', ' ').toLowerCase()})
        </text>

        {/* bottles under the nozzles */}
        <g transform={`translate(${releaseShift},0)`} opacity={ph.name === 'RELEASING' ? 1 - ph.frac * 0.6 : 1}>
          {line.nozzles.map((n, i) => {
            const cx = FX0 + i * PITCH + n.offsetMm * PX_PER_MM;
            const f = ph.name === 'LOADING' || !n.on ? 0 : n.fillPct > 0 ? n.fillPct / 100 : fillFrac;
            if (n.bottle === false) {
              return <path key={`b${n.id}`} d={bottlePath(cx, CONV_Y)} fill="none" stroke="var(--warn)" strokeWidth={1.5} strokeDasharray="4 4" className="sch-ghost" />;
            }
            return <Bottle key={`b${n.id}`} id={`b${n.id}`} cx={cx} fill={f} spill={n.spill} dim={!n.on} />;
          })}
        </g>

        {/* nozzles */}
        {line.nozzles.map((n, i) => {
          const nx = FX0 + i * PITCH;
          const tip = 140 + dive * 40;
          const tone = nozzleState(n.offsetMm, n.spill, n.bottle === false);
          const showSpill = n.spill && (inFill || ph.name === 'RELEASING');
          return (
            <g key={`n${n.id}`}>
              {tone !== 'ok' && (
                <g className="sch-alert">
                  <rect className="sch-alert-ring" x={nx - 27} y={CONV_Y - 104} width={54} height={112} rx={8} fill="none" stroke={toneColor[tone]} strokeWidth={2} strokeDasharray="5 4" />
                  <text x={nx} y={CONV_Y + 104} textAnchor="middle" style={{ fontSize: 15, fontWeight: 700, fill: toneInk[tone] }}>{n.spill ? 'spill' : n.bottle === false ? 'no bottle' : 'off-centre'}</text>
                </g>
              )}
              {focusRing(`nozzle-${n.id}`) && <rect className="fg-focus" x={nx - 26} y={64} width={52} height={250} rx={8} fill="none" stroke="var(--warn)" strokeWidth={2.5} />}
              <rect x={nx - 3} y={66} width={6} height={tip - 66} fill="var(--sch-steel-2)" />
              <rect x={nx - 8} y={tip - 6} width={16} height={12} rx={3} fill={toneColor[tone]} />
              {inFill && !n.spill && <rect x={nx - 1.5} y={tip + 6} width={3} height={8} fill="var(--product)" />}
              {showSpill && (
                <g>
                  {[0, 1, 2].map((k) => (
                    <circle key={k} className="fg-drip" style={{ animationDelay: `${k * 0.22}s` }} cx={nx + (n.offsetMm > 0 ? -12 : 12)} cy={CONV_Y - 70} r={3} fill="var(--product)" />
                  ))}
                  <ellipse cx={nx} cy={CONV_Y + 23} rx={18} ry={4} fill="var(--product)" opacity={0.8} />
                </g>
              )}
              <text x={nx} y={CONV_Y + 48} textAnchor="middle" style={{ fontSize: 18.2, fontWeight: 700, fill: toneInk[tone] }}>
                {n.on ? `${fmt(n.fillPct, 0)}%` : 'off'}
              </text>
              <text x={nx} y={CONV_Y + 62} textAnchor="middle" style={{ fontSize: 14.7, fill: 'var(--ink-3)' }}>N{n.id}</text>
            </g>
          );
        })}

        {/* accumulation + capper */}
        {[0, 1, 2].map((i) => (
          <Bottle key={`acc${i}`} id={`acc${i}`} cx={850 + i * 30} fill={1} />
        ))}
        <g>
          <rect x={935} y={110} width={70} height={46} rx={5} fill="var(--plate)" stroke="var(--sch-steel-2)" />
          <rect x={962} y={156} width={16} height={10} fill="var(--sch-steel)" />
          <circle cx={945} cy={196} r={10} fill="var(--plate)" stroke="var(--sch-steel)" strokeWidth={2} />
          <circle cx={995} cy={196} r={10} fill="var(--plate)" stroke="var(--sch-steel)" strokeWidth={2} />
          <g className={running ? 'fg-spin' : undefined}><path d="M945 188v16M937 196h16" stroke="var(--sch-dark)" strokeWidth={2} /></g>
          <g className={running ? 'fg-spin' : undefined}><path d="M995 188v16M987 196h16" stroke="var(--sch-dark)" strokeWidth={2} /></g>
          <text x={970} y={100} textAnchor="middle" style={{ fontSize: 17.5, fill: 'var(--ink-2)', fontWeight: 600 }}>Capper</text>
        </g>
        <Bottle id="cap1" cx={970} fill={1} capped />
        <g transform={`translate(${running ? ((performance.now() / 1000) * 24) % 40 : 0},0)`}>
          {[0, 1, 2].map((i) => (
            <Bottle key={`out${i}`} id={`out${i}`} cx={1060 + i * 40} fill={1} capped dim={i === 2} />
          ))}
        </g>

        {/* outfeed counter (FlowGuard pod) */}
        <g>
          <rect x={1032} y={CONV_Y - 84} width={14} height={22} rx={3} fill="var(--plate)" stroke="var(--chain)" />
          <line x1={1039} x2={1039} y1={CONV_Y - 62} y2={CONV_Y - 2} stroke="var(--chain)" strokeDasharray="3 3" opacity={ph.name === 'RELEASING' ? 1 : 0.4} />
          <text x={1028} y={CONV_Y - 112} textAnchor="start" style={{ fontSize: 15.4, fill: 'var(--ink-3)' }}>outfeed counter</text>
        </g>
      </svg>
      <p className="legend">
        Fill per nozzle.
        <span><i style={{ background: 'var(--warn)' }} />no bottle under the nozzle</span>
        <span><i style={{ background: 'var(--fault)' }} />spill</span>
      </p>
    </div>
  );
}
