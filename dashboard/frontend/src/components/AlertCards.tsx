// Alert cards for the sixth bottle and the final filling cycle.
import { Icon } from './ui';
import { useFlow } from '../lib/store';
import { fmt } from '../lib/format';
import type { Alert } from '../api/contract';

export const CARD_CODES = ['BOTTLE6_MISSING', 'IBC_LAST_CYCLE'] as const;
export const hasCard = (a: Alert) => (CARD_CODES as readonly string[]).includes(a.code);

const hhmm = (iso?: string | number) =>
  iso === undefined ? '' : new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

interface Props { a: Alert; onAck?: () => void; busy?: boolean }

function Foot({ a, onAck, busy }: Props) {
  const active = a.active !== false;
  return (
    <footer className="acard-foot">
      <span className="acard-time">
        <time dateTime={a.raisedTs ?? a.ts}>{hhmm(a.raisedTs ?? a.ts)}</time>{' · '}{active ? 'still active' : `cleared at ${hhmm(a.clearedTs)}`}
      </span>
      {onAck && !a.acknowledged ? (
        <button className="btn primary" onClick={onAck} disabled={busy}><Icon.check width={16} height={16} />Acknowledge</button>
      ) : a.acknowledged ? (
        <span className="acard-time">Seen at {hhmm(a.ackTs)}</span>
      ) : null}
    </footer>
  );
}

function Bottle6Card(p: Props) {
  return (
    <article className="acard acard-red" aria-label="Bottle-positioning alert">
      <header className="acard-head">
        <h3>Critical, bottle position</h3>
      </header>
      <p className="acard-big red">Sixth bottle missing</p>
      <dl className="acard-rows" aria-label="Detection status">
        <div><dt>Expected bottles</dt><dd>6</dd></div>
        <div><dt>Detected at sixth position</dt><dd className="red">none</dd></div>
      </dl>
      <section aria-label="What to do">
        <h4>What to do</h4>
        <ol className="acard-steps">
          <li>Stop the filling machine manually.</li>
          <li>Check and correct the sixth bottle's position.</li>
          <li>Restart the machine once the position is corrected.</li>
        </ol>
      </section>
      <Foot {...p} />
    </article>
  );
}

function LastCycleCard(p: Props) {
  const { line } = useFlow();
  const active = p.a.active !== false;
  const ibc = active ? line?.ibc : undefined;
  const total = Math.round(p.a.threshold ?? 6);
  // B_final: live value when the line state has it, else the alert value (value = B_final, or 6 when the last row is full)
  const live = ibc?.lastCycleBottles;
  const alertB = Math.max(0, Math.round(p.a.value ?? 0));
  const b = live != null ? live : alertB >= total ? 0 : alertB;
  const full = b === 0;
  const nOn = full ? total : ibc?.activeNozzles ?? b;
  const off = Math.max(0, total - nOn);
  const rows = ibc?.fullCyclesLeft ?? line?.lastCycle?.rowsLeft ?? null;
  const remaining = ibc?.remainingL;
  const fillable = ibc?.fillableBottles;
  return (
    <article className="acard acard-orange" aria-label="Final filling cycle">
      <header className="acard-head">
        <h3>Action needed, final filling cycle</h3>
      </header>
      <p className="acard-msg">{p.a.message}</p>
      <div className="acard-nums">
        {remaining != null && <div><span>Remaining volume</span><b>{fmt(remaining, 1)} <small>L</small></b></div>}
        {fillable != null && <div><span>Fillable bottles</span><b>{fmt(fillable)}</b></div>}
        {rows != null && <div><span>Full rows before the final cycle</span><b>{fmt(rows)}</b></div>}
        {!full && <div><span>Final group</span><b>{b} <small>bottle{b === 1 ? '' : 's'}</small></b></div>}
        <div><span>Active nozzles</span><b>{nOn} <small>/ {total}</small></b></div>
      </div>
      <section aria-label="Recommended actions">
        <h4>What to do</h4>
        <ul className="acard-list">
          {full ? (
            <li>Keep all {total} nozzles active.</li>
          ) : (
            <>
              <li>Keep {nOn} nozzle{nOn === 1 ? '' : 's'} active.</li>
              <li>Deactivate {off} nozzle{off === 1 ? '' : 's'} manually on the HMI (nozzles {nOn + 1}–{total}) before the final cycle.</li>
            </>
          )}
          <li>Prepare the next mixture or arrange a tank refill to avoid production interruption.</li>
        </ul>
      </section>
      <Foot {...p} />
    </article>
  );
}

/** Card for the alerts that have one; null for every other code. */
export function AlertCard(p: Props) {
  if (p.a.code === 'BOTTLE6_MISSING') return <Bottle6Card {...p} />;
  if (p.a.code === 'IBC_LAST_CYCLE') return <LastCycleCard {...p} />;
  return null;
}
