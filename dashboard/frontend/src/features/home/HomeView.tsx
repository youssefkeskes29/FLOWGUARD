import { useFlow, usePoll } from '../../lib/store';
import { api } from '../../api/http';
import { Icon, Sev } from '../../components/ui';
import { ArcGauge, Donut, Vessel } from '../../components/viz';
import { duration, fmt, REASON_LABEL, STATE_LABEL } from '../../lib/format';
import { topAlarm } from '../../lib/line';
import { useProducts, sizeLabel } from '../../lib/products';
import { Num } from '../../components/Motion';
import { TrendChart } from '../../components/charts';
import { LastCycle } from '../../components/IbcExtras';
import { LineSchematic } from '../../components/LineSchematic';
import { AlertCard, hasCard } from '../../components/AlertCards';
import type { DayPlan, LineState } from '../../api/contract';

const hm = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`);
const REASON_COLOR = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)'];

function NeedsYou() {
  const { alerts, ack, line } = useFlow();
  const top = topAlarm(alerts);
  const drain = line?.changeover?.active ? line.changeover : null;
  if (!top && drain) {
    return (
      <section className="card needs drain" aria-label="Product change" role="status">
        <span className="needs-icon drain"><Icon.drop width={18} height={18} /></span>
        <div className="needs-body">
          <b>Draining between products: {Math.max(0, Math.round(drain.leftMin))} min left</b>
          <span>Then {drain.nextProduct}.</span>
        </div>
      </section>
    );
  }
  if (top && hasCard(top)) {
    return (
      <div className="needs-card">
        <AlertCard a={top} onAck={() => ack(top.id)} />
        <a className="btn quiet" href="#/alerts">All alerts</a>
      </div>
    );
  }
  if (!top) {
    const mte = line?.ibc.minutesToEmpty;
    return (
      <section className="card needs calm" aria-label="Needs you">
        <span className="needs-icon ok"><Icon.check width={18} height={18} /></span>
        <div className="needs-body">
          <b>Nothing needs you right now</b>
          <span>{mte != null ? `Next job: change the IBC in about ${fmt(mte, 0)} min.` : 'The IBC level is fine.'}</span>
        </div>
      </section>
    );
  }
  return (
    <section className={`card needs sev-row-${top?.severity ?? 'INFO'}`} aria-label="Needs you">
      <div className="needs-sev">{top && <Sev s={top.severity} />}</div>
      <div className="needs-body">
        <b>{top?.message}</b>
        {drain && <span>Draining between products: {Math.max(0, Math.round(drain.leftMin))} min left, then {drain.nextProduct}.</span>}
      </div>
      <div className="needs-act">
        {top && !top.acknowledged && <button className="btn primary" onClick={() => ack(top.id)}>Acknowledge</button>}
        <a className="btn quiet" href="#/alerts">All alerts</a>
      </div>
    </section>
  );
}

function LineHero({ line, plan, fills }: { line: LineState; plan: DayPlan | null; fills?: number }) {
  const { active } = useProducts();
  const running = line.state === 'RUNNING';
  const tone = running ? 'run' : line.state === 'FAULT' ? 'fault' : 'stop';
  const why = line.stopLabel ?? (line.stopReason ? REASON_LABEL[line.stopReason] ?? line.stopReason : null);
  const pct = line.ibc.levelPct;
  const liquid = pct < 5 ? 'var(--bad)' : pct < 10 ? 'var(--warn)' : 'var(--c5)';
  const changeIn = plan?.now.changeInMin;
  const soon = plan && plan.second && plan.now.step === 'FIRST' && changeIn != null && changeIn >= 0 && changeIn < 60;
  return (
    <section className="hero" aria-label="The line now">
      <div className="hero-main">
        <span className={`state tone-${tone}`}><i aria-hidden />{STATE_LABEL[line.state]}{!running && why ? `: ${why}` : ''}</span>
        <h2 className="hero-name">{line.recipe}</h2>
        <span className="hero-sub">{active ? `${sizeLabel(active.volumeMl)}, ${active.nozzlesUsed} of 6 nozzles` : 'Product from the recipe book'}</span>
        {soon && plan && (
          <span className="hero-next">Product change at {plan.changeAt} (drain {hm(plan.drainMin)}), then {plan.second?.name}</span>
        )}

        <dl className="hero-figs">
          <div>
            <dt>Bottles this shift</dt>
            <dd><Num value={line.counters.output} /></dd>
          </div>
          <div>
            <dt>Fills</dt>
            <dd>{fills !== undefined ? <Num value={fills} /> : '–'}</dd>
          </div>
          <div>
            <dt>Product used</dt>
            <dd>{line.consumption ? <Num value={line.consumption.productLitres} digits={1} /> : '–'}<small> L</small></dd>
          </div>
          <div>
            <dt>IBC changes</dt>
            <dd><Num value={line.consumption?.ibcChanges ?? 0} /></dd>
          </div>
        </dl>
      </div>

      <div className="hero-side">
        <NeedsYou />
        <div className="hero-ibc" aria-label="IBC tank">
        <span className="hot-k">IBC tank</span>
        <Vessel
          pct={pct} size={176} liquid={liquid}
          left={{ value: <Num value={line.ibc.litres} />, label: 'litres' }}
          right={{ value: line.ibc.minutesToEmpty === null ? '–' : fmt(line.ibc.minutesToEmpty), label: 'min left' }}
        />
        </div>
      </div>
    </section>
  );
}

function BottlesOverTime() {
  const hist = usePoll(() => api.history(120, 240), [], 5000);
  const pts = (hist.data?.points ?? []).filter((p) => p.output !== undefined);
  return (
    <section className="card" aria-label="Bottles filled this shift">
      <header className="card-head">
        <h2>Bottles filled this shift</h2>
        <span className="muted">last 2 hours</span>
      </header>
      {pts.length < 3 ? (
        <p className="empty chart-empty">{hist.error ?? 'Collecting data…'}</p>
      ) : (
        <TrendChart
          times={pts.map((p) => p.ts)} legend={false} markMax digits={0} height={230} yMin={0}
          series={[{ name: 'Bottles', color: 'var(--c1)', values: pts.map((p) => p.output ?? null) }]}
        />
      )}
    </section>
  );
}

function IbcGauge({ line }: { line: LineState }) {
  const { active } = useProducts();
  const mte = line.ibc.minutesToEmpty;
  const full = active?.derived.ibcEmptyAfterMin ?? 90;
  const tone = mte === null ? 'neutral' : mte < 5 ? 'bad' : mte < 15 ? 'warn' : 'good';
  const status = mte === null ? 'Not known yet' : mte < 5 ? 'Change the IBC now' : mte < 15 ? 'Prepare the next IBC' : 'Enough product';
  return (
    <section className="card gauge-card" aria-label="IBC empty in">
      <header className="card-head"><h2>IBC empty in</h2></header>
      <ArcGauge value={mte === null ? null : Math.round(mte)} max={full} unit=" min" status={status} tone={tone} label={`A full IBC lasts about ${fmt(full)} min`} />
      <LastCycle line={line} />
    </section>
  );
}

function StopsByReason() {
  const s = usePoll(() => api.shift(), [], 5000);
  const cur = s.data?.current;
  // seconds stopped so far in the running shift, by reason
  const by: Record<string, number> = cur?.downtimeByReason ?? {};
  const keys = Object.keys(by).filter((k) => by[k] > 0).sort((a, b) => by[b] - by[a]);
  const val = (sec: number) => Math.round(sec);
  // up to 5 reasons by name; a 6th on its own keeps its name, more than that are grouped as "Rest"
  const named = keys.length <= 6 ? keys : keys.slice(0, 5);
  const slices = named.map((k, i) => ({ key: k, label: REASON_LABEL[k] ?? k, value: val(by[k]), color: REASON_COLOR[i] ?? 'var(--slate)' }));
  const rest = keys.slice(named.length).reduce((s, k) => s + by[k], 0);
  if (rest > 0) slices.push({ key: 'rest', label: 'Rest', value: val(rest), color: 'var(--slate)' });
  const total = keys.reduce((s, k) => s + by[k], 0);
  return (
    <section className="card open stops" aria-label="Stop time by reason">
      <header className="card-head">
        <h2>Stop time by reason</h2>
        <span className="muted">this shift</span>
      </header>
      <Donut
        slices={slices} unit=" s"
        empty={s.error ?? 'No stop yet this shift'}
        center={<><b>{duration(total)}</b><span>stopped</span></>}
      />
    </section>
  );
}

export function HomeView() {
  const { line } = useFlow();
  const sched = usePoll(() => api.schedule(), [], 15000);
  const shift = usePoll(() => api.shift(), [], 5000);
  if (!line) return <div className="view"><p className="empty">Waiting for line data…</p></div>;
  const fills = shift.data?.current?.batches;
  return (
    <div className="view view-home">
      <LineHero line={line} plan={sched.data ?? null} fills={fills} />

      <section className="line-flow" aria-label="Filling line">
        <header className="flow-head">
          <h2>Filling line</h2>
          <span className="muted">live</span>
        </header>
        <LineSchematic line={line} />
      </section>

      <div className="grid">
        <div className="span-8"><BottlesOverTime /></div>
        <div className="span-4"><IbcGauge line={line} /></div>
      </div>

      <div className="grid">
        <div className="span-12"><StopsByReason /></div>
      </div>
    </div>
  );
}
