// Scenarios (proof of concept): the two cases of the approach, run on the simulator with the FlowGuard
// sensors. Commands go to the simulator (RUN_SCENARIO, STOP_SCENARIO, SET_SPEED); the live step comes back in
// line.scenario.
import { useState } from 'react';
import { useFlow } from '../../lib/store';
import { Icon, Seg } from '../../components/ui';
import type { Scenario, ScenarioId } from '../../api/contract';

interface Step { code: string; label: string }
interface Run { label: string; arg: string }
interface Case {
  id: ScenarioId;
  title: string;
  intro: string;
  steps: Step[];
  runs: Run[];
}

const CASES: Case[] = [
  {
    id: 'IBC_END',
    title: 'Case 1 · IBC end and last-row nozzle allocation',
    intro: 'The IBC is almost empty. Only a short last row of bottles is left.',
    steps: [
      { code: 'RUNNING', label: 'Running' },
      { code: 'IBC_LOW', label: 'IBC low (10 %)' },
      { code: 'LAST_CYCLE', label: 'Final cycle card' },
      { code: 'LAST_ROW', label: 'Last row filled' },
      { code: 'IBC_CHANGE', label: 'Planned IBC change' },
      { code: 'DONE', label: 'Done' },
    ],
    runs: [{ label: 'Run scenario', arg: 'IBC_END' }],
  },
  {
    id: 'BOTTLE6',
    title: 'Case 2 · Sixth bottle alarm and spill reduction',
    intro: 'The entry verrin holds bottle 6 back on the next row.',
    steps: [
      { code: 'RUNNING', label: 'Running' },
      { code: 'ALARM', label: 'Critical alarm' },
      { code: 'OPERATOR_STOP', label: 'Operator stops the filling' },
      { code: 'CLEANING', label: 'Brief cleaning (only if spilled)' },
      { code: 'RESTART', label: 'Bottle 6 placed, restart' },
      { code: 'DONE', label: 'Done' },
    ],
    runs: [
      { label: 'Run (typical stop)', arg: 'BOTTLE6' },
      { label: 'Run (stopped in time)', arg: 'BOTTLE6_INTIME' },
    ],
  },
];

function fmtMl(ml: number): string {
  return ml >= 1000 ? `${(ml / 1000).toFixed(2)} L` : `${Math.round(ml)} ml`;
}

function ResultBox({ result }: { result: NonNullable<Scenario['result']> }) {
  return (
    <div className="scn-result" role="status">
      <p>{result.stoppedInTime || result.spilledMl <= 0
        ? 'Stopped in time: no product lost'
        : `Product lost this event: ${fmtMl(result.spilledMl)}`}</p>
      <p>Cleaning: {Math.round(result.cleaningS)} s</p>
    </div>
  );
}

function CaseCard({ c, busy, onRun }: { c: Case; busy: boolean; onRun: (arg: string) => void }) {
  const { line } = useFlow();
  const live = line?.scenario?.id === c.id ? line.scenario : null;
  const at = live ? c.steps.findIndex((s) => s.code === live.step) : -1;
  const lost = line?.counters.productLostMlShift;
  return (
    <section className="card scn" aria-label={c.title}>
      <header className="scn-head">
        <h2>{c.title}</h2>
      </header>
      <p className="note">{c.intro}</p>
      <ol className="scn-steps" aria-label="Steps">
        {c.steps.map((s, i) => (
          <li key={s.code} className={i === at ? 'now' : at >= 0 && i < at ? 'done' : ''} aria-current={i === at ? 'step' : undefined}>
            <i aria-hidden>{at >= 0 && i < at ? '✓' : i + 1}</i>
            <span>{s.label}</span>
          </li>
        ))}
      </ol>
      <p className="scn-note" role="status" aria-live="polite">
        {live ? live.note || live.title : 'Not running. Press Run to start.'}
      </p>
      {c.id === 'BOTTLE6' && live?.result && <ResultBox result={live.result} />}
      {c.id === 'BOTTLE6' && typeof lost === 'number' && (
        <p className="scn-shift">Product lost this shift: <b>{fmtMl(lost)}</b></p>
      )}
      <div className="scn-act">
        {c.runs.map((r, i) => (
          <button key={r.arg} className={i === 0 ? 'btn primary' : 'btn'} disabled={busy} onClick={() => onRun(r.arg)}>
            {i === 0 && <Icon.play width={16} height={16} />}{r.label}
          </button>
        ))}
      </div>
    </section>
  );
}

export function ScenariosView() {
  const { source, simCmd } = useFlow();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (cmd: Parameters<typeof simCmd>[0], arg?: unknown) => {
    const r = await simCmd(cmd, arg);
    setMsg(r.ok ? null : r.message ?? 'The server refused the command.');
    return r.ok;
  };
  const guard = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const runCase = (arg: string) => guard(() => send('RUN_SCENARIO', arg));

  return (
    <div className="view view-scenarios">
      <div className="lead">
        <div className="page-tools">
          <Seg label="Speed" value={source?.speed} onChange={(v) => send('SET_SPEED', v)} options={[{ value: 1, label: '1×' }, { value: 10, label: '10×' }, { value: 60, label: '60×' }]} />
          <button className="btn" onClick={() => send('STOP_SCENARIO')}><Icon.pause width={16} height={16} />Stop scenario</button>
        </div>
      </div>

      <div className="scn-grid">
        {CASES.map((c) => <CaseCard key={c.id} c={c} busy={busy} onRun={runCase} />)}
      </div>

      {msg && <p className="note err" role="alert">{msg}</p>}
    </div>
  );
}
