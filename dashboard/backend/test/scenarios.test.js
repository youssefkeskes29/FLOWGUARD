//  scenarios: SET_MODE, RUN_SCENARIO IBC_END | BOTTLE6, STOP_SCENARIO.
// The engine is driven with 1 s steps of simulated time, not real time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LineSimulator } from '../src/simulation/engine.js';
import { evaluateAlarmRules } from '../src/domain/alarm-rules.js';

const START = Date.UTC(2026, 11, 1, 6, 0, 0);
const sim = (mode) => new LineSimulator({ seed: 99, mode, startMs: START });

/** Run until the scenario is done (or maxS), recording every LineState step seen. */
function play(s, id, maxS = 1500) {
  s.command('RUN_SCENARIO', id);
  const seen = [];
  const alarms = new Set();
  const states = [];
  for (let i = 0; i < maxS; i++) {
    s.advance(1);
    const st = s.lineState();
    const step = st.scenario.step;
    if (seen.at(-1) !== step) {
      seen.push(step);
      states.push(st);
    }
    const { conditions } = evaluateAlarmRules({ line: st, podValues: () => undefined });
    for (const c of conditions) if (c.raise && c.spec) alarms.add(c.code);
    if (st.scenario.done) break;
  }
  return { seen, alarms, states, last: s.lineState() };
}

test('SET_MODE switches the line, resets it and clears the scenario', () => {
  const s = sim('TO_BE');
  s.command('RUN_SCENARIO', 'BOTTLE6');
  assert.equal(s.lineState().scenario.id, 'BOTTLE6');
  s.command('SET_MODE', 'AS_IS');
  const st = s.lineState();
  assert.equal(st.mode, 'AS_IS');
  assert.equal(st.src, 'sim-asis');
  assert.equal(st.scenario, null);
  assert.equal(st.bottle6, null);
  assert.throws(() => s.command('SET_MODE', 'MAYBE'), /AS_IS \| TO_BE/);
  s.command('SET_MODE', 'TO_BE');
  assert.notEqual(s.lineState().bottle6, null);
});

test('STOP_SCENARIO clears the scenario, the line goes on; unknown scenario is refused', () => {
  const s = sim('TO_BE');
  s.command('RUN_SCENARIO', 'IBC_END');
  s.advance(10);
  s.command('STOP_SCENARIO');
  assert.equal(s.lineState().scenario, null);
  s.advance(30);
  assert.equal(s.lineState().state, 'RUNNING');
  assert.throws(() => s.command('RUN_SCENARIO', 'NOPE'), /IBC_END \| BOTTLE6/);
});

test('BOTTLE6 FlowGuard typical: partial spill, brief cleaning, restart, DONE', () => {
  const s = sim('TO_BE');
  const r = play(s, 'BOTTLE6');
  assert.deepEqual(r.seen, ['RUNNING', 'ALARM', 'OPERATOR_STOP', 'CLEANING', 'RESTART', 'DONE']);
  const alarm = r.states[1];
  assert.equal(alarm.bottle6.alarm, true);
  assert.equal(alarm.bottle6.detected, false);
  assert.ok(r.alarms.has('BOTTLE6_MISSING'));
  const stop = r.states[2];
  assert.equal(stop.state, 'STOPPED');
  assert.equal(stop.stopReason, 'BOTTLE6_MISSING');
  assert.match(stop.stopLabel, /^Operator stopped the filling: \d+ ml spilled$/);
  const res = r.last.scenario.result;
  assert.ok(res.spilledMl > 0 && res.spilledMl < 650, `spilled ${res.spilledMl}`);
  assert.equal(res.stoppedInTime, false);
  assert.equal(res.cleaningS, Math.max(20, Math.round(900 * res.spilledMl / 650 * 10) / 10), 'max(20, 900 x spilled / bottle)');
  assert.ok(res.cleaningS < 900, 'shorter than the baseline cleaning (15 min)');
  assert.equal(r.states[3].state, 'CLEANING');
  assert.equal(r.states[3].stopLabel, `Brief cleaning (${res.spilledMl} ml)`);
  assert.equal(r.states[4].stopLabel, 'Bottle 6 placed, machine restarted');
  assert.equal(r.last.scenario.done, true);
  assert.equal(r.last.counters.productLostMlShift, res.spilledMl);
  assert.equal(r.last.bottle6.alarm, false);
  s.advance(60);
  assert.equal(s.lineState().state, 'RUNNING', 'the line continues');
});

test('BOTTLE6_INTIME FlowGuard: stopped before the fill, no spill, no CLEANING step', () => {
  const s = sim('TO_BE');
  const r = play(s, 'BOTTLE6_INTIME');
  assert.deepEqual(r.seen, ['RUNNING', 'ALARM', 'OPERATOR_STOP', 'RESTART', 'DONE']);
  assert.equal(r.states[0].scenario.id, 'BOTTLE6');
  assert.equal(r.states[0].scenario.result, null, 'unknown before the stop');
  assert.equal(r.states[2].stopLabel, 'Operator stopped in time: no spill');
  assert.deepEqual(r.last.scenario.result, { spilledMl: 0, cleaningS: 0, stoppedInTime: true });
  assert.equal(r.last.counters.productLostMlShift, 0);
  assert.equal(r.last.counters.spillsShift, 0);
  assert.equal(s.c.downtime.CLEANING ?? 0, 0);
});

test('machine timing is identical in baseline and FlowGuard (no artificial delay of the fill)', () => {
  const fillStart = (mode) => {
    const s = sim(mode);
    s.command('RUN_SCENARIO', 'BOTTLE6');
    for (let i = 0; i < 400; i++) {
      s.advance(0.25);
      if (s.cycle.held && s.cycle.phase === 1) return s.cycle.elapsed;
    }
    return null;
  };
  const a = fillStart('AS_IS');
  assert.ok(a !== null);
  assert.equal(fillStart('TO_BE'), a);
});

test('BOTTLE6 baseline: HELD, SPILL, CLEANING, DONE, full spill and no FlowGuard alarm', () => {
  const s = sim('AS_IS');
  const r = play(s, 'BOTTLE6');
  assert.deepEqual(r.seen, ['RUNNING', 'HELD', 'SPILL', 'CLEANING', 'DONE']);
  assert.ok(r.states[2].nozzles[5].spill, 'nozzle 6 fills the conveyor');
  assert.ok(r.last.counters.spillsShift >= 1);
  assert.equal(r.last.counters.productLostMlShift, 650);
  assert.deepEqual(r.last.scenario.result, { spilledMl: 650, cleaningS: 900, stoppedInTime: false });
  assert.equal(r.alarms.has('BOTTLE6_MISSING'), false);
  assert.equal(r.last.bottle6, null);
});

test('IBC_END FlowGuard: IBC_LOW under 10 %, LAST_CYCLE with 3 bottles, short row, planned change', () => {
  const s = sim('TO_BE');
  const r = play(s, 'IBC_END');
  assert.deepEqual(r.seen, ['RUNNING', 'IBC_LOW', 'LAST_CYCLE', 'LAST_ROW', 'IBC_CHANGE', 'DONE']);
  assert.ok(r.states[0].ibc.levelPct < 10);
  assert.equal(r.states[0].ibc.fullCyclesLeft, 3);
  assert.equal(r.states[0].ibc.lastCycleBottles, 3);
  assert.ok(r.alarms.has('IBC_LOW'));
  assert.ok(r.alarms.has('IBC_LAST_CYCLE'));
  assert.equal(r.states[0].ibc.fillableBottles, 21);
  assert.equal(r.states[0].ibc.activeNozzles, 3);
  assert.ok(r.states[0].lastCycle.alert && r.states[0].lastCycle.rowsLeft === 3, 'early alert from the start');
  assert.equal(r.states[2].lastCycle.bottles, 3);
  assert.equal(r.states[2].lastCycle.offLabel, 'nozzles 4–6');
  assert.deepEqual(r.states[3].nozzles.map((n) => n.on), [true, true, true, false, false, false]);
  assert.equal(r.states[4].stopReason, 'IBC_CHANGE');
  assert.equal(r.last.scenario.done, true);
  assert.equal(s.c.dryRuns, 0, 'no dry run');
  assert.ok(r.last.ibc.levelPct > 90, 'new IBC');
});

test('IBC_END baseline: RUNNING, DRY, IBC_CHANGE, DONE and a blind dashboard', () => {
  const s = sim('AS_IS');
  const r = play(s, 'IBC_END');
  assert.deepEqual(r.seen, ['RUNNING', 'DRY', 'IBC_CHANGE', 'DONE']);
  assert.ok(s.c.dryRuns >= 1);
  assert.equal(r.alarms.has('IBC_LOW'), false);
  assert.equal(r.alarms.has('IBC_LAST_CYCLE'), false);
  assert.equal(r.states[0].lastCycle, null);
});
