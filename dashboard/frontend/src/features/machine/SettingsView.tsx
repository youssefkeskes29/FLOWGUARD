// Values copied by hand from the HMI pages. Nothing is live and nothing is written to the machine.
import { useEffect, useState } from 'react';
import { api } from '../../api/http';
import { usePoll } from '../../lib/store';
import { PageIntro, Section } from '../../components/ui';
import { clock } from '../../lib/format';
import type { SettingsView as SV } from '../../api/contract';

function MachinePlate({ get }: { get: (sec: string, key: string) => number | null }) {
  const wait = get('nozzle', 'waitHeightMm') ?? 0;
  const upper = get('nozzle', 'upperHeightMm') ?? 0;
  const nozzles = get('fixed', 'nozzles') ?? 6;
  const total = get('counters', 'totalCounter');
  const work = get('counters', 'workingTimeMin');
  const H = 300, base = 330, k = H / 300; // 300 mm drawn full height
  const yW = base - Math.min(300, wait) * k, yU = base - Math.min(300, upper) * k;
  const n = Math.max(1, Math.min(12, Math.round(nozzles)));
  const x0 = 130, pitch = Math.min(52, 300 / n);
  return (
    <figure className="plate" aria-label="Filler head heights">
      <svg viewBox="0 0 520 380" role="img" aria-label={`Wait height ${wait} mm, upper height ${upper} mm`}>
        <defs>
          <pattern id="plate-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="var(--line)" /></pattern>
        <radialGradient id="plate-fade"><stop offset="0.55" stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
          <mask id="plate-mask"><rect width="520" height="380" fill="url(#plate-fade)" /></mask>
        </defs>
        <rect x="0" y="0" width="520" height="380" fill="url(#plate-grid)" mask="url(#plate-mask)" />
        <line x1="40" x2="500" y1={base} y2={base} className="pl-floor" />
        {Array.from({ length: n }, (_, i) => {
          const cx = x0 + 20 + i * pitch;
          return (
            <g key={i}>
              <path className="pl-bottle" d={`M${cx - 13} ${base} V${base - 120} Q${cx - 13} ${base - 140} ${cx - 5} ${base - 148} V${base - 162} H${cx + 5} V${base - 148} Q${cx + 13} ${base - 140} ${cx + 13} ${base - 120} V${base} Z`} />
              <line className="pl-stem" x1={cx} x2={cx} y1={yW - 40} y2={yW} />
              <rect className="pl-tip" x={cx - 5} y={yW - 4} width={10} height={8} rx={2} />
            </g>
          );
        })}
        <rect className="pl-bar" x={x0} y={yW - 52} width={(n - 1) * pitch + 40} height={12} rx={3} />
        <line className="pl-upper" x1={x0 - 10} x2={x0 + (n - 1) * pitch + 50} y1={yU} y2={yU} />
        <g className="pl-dim">
          <line x1="70" x2="70" y1={base} y2={yW} />
          <path d={`M66 ${yW + 8} L70 ${yW} L74 ${yW + 8}`} />
          <line x1="62" x2="78" y1={base} y2={base} />
          <text x="62" y={(base + yW) / 2} textAnchor="end">{wait}</text>
          <text x="62" y={(base + yW) / 2 + 18} textAnchor="end" className="pl-sub">wait</text>
          <line x1="104" x2="104" y1={base} y2={yU} className="pl-dim2" />
          <text x="110" y={yU - 6} className="pl-up">{upper} upper</text>
        </g>
      </svg>
      <figcaption>
        <div><span>Total counter</span><b className="num">{total != null ? total.toLocaleString('en-GB') : '–'}</b><small>bottles</small></div>
        <div><span>Working time</span><b className="num">{work != null ? Math.round(work / 60).toLocaleString('en-GB') : '–'}</b><small>hours</small></div>
        <div><span>IBC</span><b className="num">{get('fixed', 'ibcLitres') ?? '–'}</b><small>litres</small></div>
      </figcaption>
    </figure>
  );
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');

export function SettingsView() {
  const st = usePoll(() => api.settings(), []);
  const [data, setData] = useState<SV | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [by, setBy] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (st.data) setData(st.data);
  }, [st.data]);
  if (!data) return <div className="view"><p className="empty">{st.error ?? 'Loading the machine settings…'}</p></div>;

  const changed = Object.keys(draft).length;
  const get = (sec: string, key: string) => {
    const f = data.sections.find((x) => x.id === sec)?.fields.find((x) => x.key === key);
    if (!f) return null;
    const v = draft[`${sec}.${key}`] ?? f.value;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const out = await api.saveSettings(by || 'owner', draft);
      setData(out);
      setDraft({});
      setMsg(out.changed ? `${out.changed} value${out.changed > 1 ? 's' : ''} saved.` : 'Nothing changed.');
    } catch (e) {
      setMsg(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="view view-settings">
      <PageIntro
        tools={
          <div className="settings-save">
            <input className="input" placeholder="Your name" value={by} onChange={(e) => setBy(e.target.value)} aria-label="Changed by" maxLength={40} />
            <button className="btn" disabled={!changed || busy} onClick={save}>{busy ? 'Saving…' : `Save${changed ? ` (${changed})` : ''}`}</button>
            {changed > 0 && <button className="btn quiet" onClick={() => setDraft({})}>Cancel</button>}
          </div>
        }
      >
        {msg ?? undefined}
      </PageIntro>

      <div className="mach">
        <MachinePlate get={get} />

        <div className="sheet">
          {data.sections.map((sec) => (
            <table key={sec.id} className="sheet-table" aria-label={sec.title}>
              <caption>{sec.title}</caption>
              <tbody>
                {sec.fields.map((f) => {
                  const k = `${sec.id}.${f.key}`;
                  const v = draft[k] ?? String(f.value);
                  const id = `set-${sec.id}-${f.key}`;
                  return (
                    <tr key={k} className={k in draft ? 'is-dirty' : undefined}>
                      <th scope="row"><label htmlFor={id}>{f.label}</label></th>
                      <td>
                        <input
                          id={id}
                          className="num"
                          value={v}
                          size={Math.max(4, v.length + 1)}
                          inputMode={typeof f.value === 'number' ? 'decimal' : 'text'}
                          onChange={(e) => {
                            const next = { ...draft };
                            if (e.target.value === String(f.value)) delete next[k];
                            else next[k] = e.target.value;
                            setDraft(next);
                          }}
                        />
                      </td>
                      <td className="unit">{f.unit}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ))}
        </div>
      </div>

      <Section title="Change log" aside={<span>newest first</span>}>
        {data.log.length === 0 ? (
          <p className="empty">No changes yet.</p>
        ) : (
          <table className="table">
            <thead><tr><th>When</th><th>Who</th><th>Setting</th><th className="r">From</th><th className="r">To</th></tr></thead>
            <tbody>
              {data.log.map((l, i) => (
                <tr key={i}>
                  <td className="num">{day(l.at)} {clock(l.at)}</td>
                  <td>{l.by}</td>
                  <td>{l.label}</td>
                  <td className="r num">{String(l.from)}</td>
                  <td className="r num">{String(l.to)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </div>
  );
}
