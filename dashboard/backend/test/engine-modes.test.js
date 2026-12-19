import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LineSimulator, SIM_SHIFT_S } from '../src/simulation/engine.js';
import { SettingsService } from '../src/services/settings-service.js';

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return quiet; } };
const START = Date.UTC(2026, 10, 2, 6, 0, 0);

test('baseline: the entry verrin sometimes holds bottle 6 → spills on nozzle 6; FlowGuard: smaller spills', () => {
  const a = new LineSimulator({ seed: 7, mode: 'AS_IS', startMs: START });
  const b = new LineSimulator({ seed: 7, mode: 'TO_BE', startMs: START });
  a.advance(SIM_SHIFT_S - 1);
  b.advance(SIM_SHIFT_S - 1);
  const sa = a.shiftSummary();
  const sb = b.shiftSummary();
  assert.ok(sa.spills > 0, 'baseline spills');
  assert.equal(sa.lostMl, sa.spills * 650);
  assert.ok(sb.lostMl < sa.lostMl, 'FlowGuard loses less product (the alarm reduces the spill)');
  assert.ok(sb.runS > sa.runS, 'FlowGuard runs longer in the same shift');
});

test('FlowGuard: bottle 6 held → alarm event, operator stop reduces the spill', () => {
  const b = new LineSimulator({ seed: 3, mode: 'TO_BE', startMs: START });
  b.inject('BOTTLE6_HELD');
  b.advance(180);
  const ev = b.drain();
  assert.ok(ev.some((e) => e.type === 'bottle6Alarm'));
  assert.ok(ev.some((e) => e.type === 'stopStarted' && e.payload.reason === 'BOTTLE6_MISSING'));
  assert.ok(b.c.lostMl < 650 * b.c.syncBlocks, 'less than a full spill per alarm');
  assert.ok(b.c.syncBlocks >= 1);
});

test('only FlowGuard publishes FlowGuard sensors: sync-bottle6 and level-ibc', () => {
  const a = new LineSimulator({ seed: 1, mode: 'AS_IS', startMs: START });
  const b = new LineSimulator({ seed: 1, mode: 'TO_BE', startMs: START });
  assert.deepEqual(a.pods(), []);
  assert.deepEqual(b.pods().map((p) => p.podId), ['sync-bottle6', 'level-ibc']);
  assert.equal(a.lineState().ibc.minutesToEmpty, null, 'baseline has no level sensor');
  assert.equal(a.lineState().bottle6, null, 'baseline has no bottle 6 sensor');
  assert.deepEqual(Object.keys(b.lineState().bottle6), ['expected', 'detected', 'lateS', 'alarm']);
});

test('machine settings: owner edits are validated and logged', () => {
  const st = new SettingsService({ file: null, logger: quiet });
  const out = st.update({ by: 'operator', values: { 'nozzle.downDelayS': '0.7' } });
  assert.equal(out.changed, 1);
  assert.equal(out.log[0].to, 0.7);
  assert.throws(() => st.update({ values: { 'nozzle.nope': 1 } }), /not valid/);
});
