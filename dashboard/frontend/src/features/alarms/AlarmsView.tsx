// Alerts: IBC, sixth bottle and sensors that stopped reporting.
import { useMemo, useState } from 'react';
import { useFlow, usePoll } from '../../lib/store';
import { api } from '../../api/http';
import { Icon, Seg } from '../../components/ui';
import { AlertCard, hasCard } from '../../components/AlertCards';
import { byPriority, isa, isOpen, isShown } from '../../lib/line';
import type { Alert, Connection } from '../../api/contract';

const hhmm = (iso?: string | number) =>
  iso === undefined ? '–' : new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

const TITLE: Record<string, string> = {
  IBC_LOW: 'IBC almost empty',
  IBC_EMPTY: 'IBC empty',
  SENSOR_OFFLINE_SYNC: 'Sensor stopped reporting',
  SENSOR_OFFLINE_LEVEL: 'Sensor stopped reporting',
};

const SENSORS: { id: string; name: string }[] = [
  { id: 'sync-bottle6', name: 'Bottle 6 sensor' },
  { id: 'level-ibc', name: 'IBC level sensor' },
];

function SensorStatus() {
  const st = usePoll(() => api.integrations(), [], 3000);
  const list = st.data?.connections ?? [];
  const byId = new Map<string, Connection>(list.map((c) => [c.id, c]));
  return (
    <ul className="sensor-line" aria-label="Sensors">
      {SENSORS.map(({ id, name }) => {
        const c = byId.get(id);
        const ok = c?.status === 'online';
        const since = c?.ageS != null ? hhmm(Date.now() - c.ageS * 1000) : null;
        const text = !st.data && !st.error ? 'checking' : ok ? 'reporting' : since ? `silent since ${since}` : 'not reporting';
        return (
          <li key={id} className={ok ? 'ok' : 'warn'}>
            <i aria-hidden />{name} <span>{text}</span>
          </li>
        );
      })}
    </ul>
  );
}

const SEV_WORD: Record<string, string> = { CRITICAL: 'Critical', ALARM: 'Alarm', WARNING: 'Warning', INFO: 'Info' };
const hms = (iso?: string | number) =>
  iso === undefined ? '--:--:--' : new Date(iso).toLocaleTimeString('en-GB', { hour12: false });

function Focus({ a, onAck, busy }: { a: Alert; onAck: () => void; busy: boolean }) {
  if (hasCard(a)) return <div className={`focus sev-${a.severity}`}><AlertCard a={a} onAck={onAck} busy={busy} /></div>;
  const s = isa(a);
  return (
    <section className={`focus sev-${a.severity}`} aria-label="Current alert">
      <p className="focus-k"><time className="mono">{hms(a.raisedTs ?? a.ts)}</time> {SEV_WORD[a.severity]}{s === 'ACTIVE_ACK' ? ', seen' : ''}</p>
      <h2 className="focus-title">{TITLE[a.code] ?? a.message}</h2>
      {TITLE[a.code] && <p className="focus-msg">{a.message}</p>}
      {!a.acknowledged && <button className="btn primary" onClick={onAck} disabled={busy}><Icon.check width={16} height={16} />Acknowledge</button>}
    </section>
  );
}

function AlarmRow({ a, onAck, busy }: { a: Alert; onAck: () => void; busy: boolean }) {
  const s = isa(a);
  const active = s === 'ACTIVE_UNACK' || s === 'ACTIVE_ACK';
  return (
    <tr className={`ev sev-${a.severity}${a.acknowledged ? ' seen' : ''}${active ? '' : ' cleared'}`}>
      <td className="ev-time mono"><time dateTime={a.raisedTs ?? a.ts}>{hms(a.raisedTs ?? a.ts)}</time></td>
      <td className="ev-sev">{SEV_WORD[a.severity]}</td>
      <td className="ev-what">
        <b>{TITLE[a.code] ?? a.message}</b>{(a.count ?? 1) > 1 && <span className="muted"> ×{a.count}</span>}
        {TITLE[a.code] && <span className="ev-msg">{a.message}</span>}
      </td>
      <td className="ev-state mono">{active ? 'active' : `cleared ${hhmm(a.clearedTs)}`}</td>
      <td className="ev-act">
        {!a.acknowledged ? (
          <button className="link-btn" onClick={onAck} disabled={busy}>Acknowledge</button>
        ) : (
          <span className="mono">seen {hhmm(a.ackTs)}</span>
        )}
      </td>
    </tr>
  );
}

export function AlarmsView() {
  const { alerts, ack, ackAll } = useFlow();
  const [scope, setScope] = useState<'open' | 'all'>('open');
  const [busy, setBusy] = useState<string | null>(null);

  const all = Object.values(alerts).filter(isShown);
  const list = useMemo(() => all.filter((a) => scope === 'all' || isOpen(a)).sort(byPriority), [alerts, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const openCount = all.filter(isOpen).length;
  const unack = all.filter((a) => !a.acknowledged && isOpen(a)).length;

  const doAck = async (id: string) => {
    setBusy(id);
    try {
      await ack(id);
    } finally {
      setBusy(null);
    }
  };

  const top = all.filter((x) => isOpen(x) && !x.acknowledged).sort(byPriority)[0] ?? all.filter(isOpen).sort(byPriority)[0];

  return (
    <div className="view view-alarms">
      <header className="log-top">
        <SensorStatus />
      </header>

      {top ? (
        <Focus a={top} onAck={() => doAck(top.id)} busy={busy === top.id} />
      ) : (
        <p className="calm-line"><Icon.check width={20} height={20} /> Nothing is wrong right now.</p>
      )}

      <section className="log" aria-labelledby="alarms-h">
        <header className="log-head">
          <h2 id="alarms-h">Event log</h2>
          <span className="muted">{openCount === 0 ? 'no open alerts' : `${openCount} open${unack > 0 ? `, ${unack} not acknowledged` : ''}`}</span>
          <div className="view-tools">
            <Seg label="Show" value={scope} onChange={setScope} options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'History' }]} />
            {unack > 1 && <button className="btn" onClick={() => ackAll()}>Acknowledge all</button>}
          </div>
        </header>
        {list.length === 0 ? (
          <p className="empty">{scope === 'open' ? 'No open alerts.' : 'No alerts yet.'}</p>
        ) : (
          <table className="evlog">
            <thead><tr><th>Time</th><th>Level</th><th>Event</th><th>State</th><th className="r"><span className="sr-only">Action</span></th></tr></thead>
            <tbody>
              {list.map((a) => <AlarmRow key={a.id} a={a} onAck={() => doAck(a.id)} busy={busy === a.id} />)}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
