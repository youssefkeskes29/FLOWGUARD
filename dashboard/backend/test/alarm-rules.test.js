import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAlarmRules } from '../src/domain/alarm-rules.js';

const line = (over = {}) => ({
  ts: '2026-11-02T06:00:00.000Z',
  src: 'sim',
  mode: 'TO_BE',
  state: 'RUNNING',
  nozzles: [1, 2, 3, 4, 5, 6].map((id) => ({ id, offsetMm: 0 })),
  sensors: { syncFitted: true, sync: true, syncFault: false },
  ibc: { levelPct: 80, litres: 800, minutesToEmpty: 200 },
  counters: { output: 0 },
  kpi: {},
  ...over,
});
const run = (input) => evaluateAlarmRules({ podValues: () => undefined, lastBatch: undefined, lastBatchId: null, ...input });
const find = (r, code) => r.conditions.find((c) => c.code === code);

test('only bottle 6, IBC alerts and sensor offline: no SPILL_DETECTED or PRODUCT_TEMP', () => {
  const r = run({
    line: line({ sensors: { syncFitted: true, sync: false, syncFault: true }, ibc: { levelPct: 80, litres: 800, minutesToEmpty: 200, tempC: 5 } }),
    podValues: (id) => (id === 'sync-bottle6' ? { present: 0, blocked: 1, fills: 10, missing: 1 } : id === 'level-ibc' ? { levelPct: 80, litres: 800, tempC: 5 } : undefined),
    lastBatch: { ts: 't', batchId: 7, spilledNozzles: [6], ok: false },
  });
  const codes = r.conditions.map((c) => c.code);
  for (const gone of ['SPILL_DETECTED', 'PRODUCT_TEMP']) assert.ok(!codes.includes(gone), gone);
  for (const c of codes) assert.match(c, /^(BOTTLE6_MISSING|IBC_LOW|IBC_EMPTY|IBC_LAST_CYCLE|SENSOR_OFFLINE_SYNC|SENSOR_OFFLINE_LEVEL)$/);
});

test('IBC low and empty thresholds (level sensor wins over the line)', () => {
  const low = run({ line: line(), podValues: (id) => (id === 'level-ibc' ? { levelPct: 9, litres: 90 } : undefined) });
  assert.equal(find(low, 'IBC_LOW').raise, true);
  assert.equal(find(low, 'IBC_LOW').spec.threshold, 10);
  const above = run({ line: line(), podValues: (id) => (id === 'level-ibc' ? { levelPct: 12, litres: 120, minutesToEmpty: 3 } : undefined) });
  assert.equal(find(above, 'IBC_LOW').raise, false, 'never above 10 %');
  assert.equal(find(above, 'IBC_LOW').clear, false, 'cleared only above 20 %');
  assert.equal(find(low, 'IBC_EMPTY').raise, false);
  const dry = run({ line: line({ ibc: { levelPct: 0.2, litres: 2, minutesToEmpty: 0 } }) });
  assert.equal(find(dry, 'IBC_EMPTY').raise, true);
  assert.equal(find(dry, 'IBC_EMPTY').spec.severity, 'CRITICAL');
});

test('a sensor that stops reporting raises SENSOR_OFFLINE; a sensor never seen does not', () => {
  const vals = (id) => (id === 'level-ibc' ? { levelPct: 50, litres: 500 } : undefined);
  const r = run({ line: line(), podValues: vals, podFresh: (id) => id !== 'level-ibc' });
  assert.equal(find(r, 'SENSOR_OFFLINE_LEVEL').raise, true);
  assert.equal(find(r, 'SENSOR_OFFLINE_LEVEL').spec.message, 'IBC level sensor stopped reporting. Check its power and Wi-Fi.');
  assert.equal(find(r, 'SENSOR_OFFLINE_SYNC'), undefined);
});

test('no misalignment, air, vibration or pump rules any more (not linked live)', () => {
  const codes = run({ line: line() }).conditions.map((c) => c.code);
  for (const old of ['ALIGN_DRIFT', 'AIR_PRESSURE_LOW', 'VIBRATION_HIGH', 'PUMP_OVERCURRENT', 'OUTPUT_COUNTER_MISMATCH']) assert.ok(!codes.includes(old), old);
});

test('BOTTLE6_MISSING (FlowGuard): critical while line.bottle6.alarm, message from the contract', () => {
  const on = run({ line: line({ bottle6: { expected: 6, detected: false, lateS: 1.2, alarm: true } }) });
  const c = find(on, 'BOTTLE6_MISSING');
  assert.equal(c.raise, true);
  assert.equal(c.spec.severity, 'CRITICAL');
  assert.equal(c.spec.message, 'Sixth bottle missing! Stop the filling machine manually, place bottle 6, then restart.');
  const off = run({ line: line({ bottle6: { expected: 6, detected: true, lateS: 0, alarm: false } }) });
  assert.equal(find(off, 'BOTTLE6_MISSING').raise, false);
  assert.equal(find(off, 'BOTTLE6_MISSING').clear, true);
});

test('baseline raises no FlowGuard alarm (no sensors): no BOTTLE6_MISSING, IBC_LOW or IBC_LAST_CYCLE', () => {
  const r = run({
    line: line({ mode: 'AS_IS', bottle6: { expected: 6, detected: false, lateS: 3, alarm: true }, ibc: { levelPct: 4, litres: 40, minutesToEmpty: null }, lastCycle: { planned: true, active: false, bottles: 3, nozzles: 6, offLabel: 'nozzles 4-6' } }),
  });
  for (const code of ['BOTTLE6_MISSING', 'IBC_LOW', 'IBC_LAST_CYCLE']) assert.equal(find(r, code).raise, false, code);
});
