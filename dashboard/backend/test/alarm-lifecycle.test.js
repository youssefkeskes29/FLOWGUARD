import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAlert, updateActiveAlert, clearAlert, acknowledgeAlert } from '../src/domain/alarm-lifecycle.js';

const spec = (over = {}) => ({ ts: 't1', severity: 'WARNING', asset: 'nozzle-6', message: 'm1', value: 3.1, threshold: 3, ...over });

test('raise → ACTIVE_UNACK, ack → ACTIVE_ACK, clear → CLEARED', () => {
  const a = createAlert('ALIGN_DRIFT', 'ALIGN_DRIFT-1', spec());
  assert.equal(a.isaState, 'ACTIVE_UNACK');
  assert.equal(acknowledgeAlert(a, 'op', 't2'), true);
  assert.equal(a.isaState, 'ACTIVE_ACK');
  clearAlert(a, 't3');
  assert.equal(a.isaState, 'CLEARED');
  assert.equal(a.active, false);
  assert.equal(a.clearedTs, 't3');
});

test('clear before ack → RTN_UNACK, then ack → CLEARED', () => {
  const a = createAlert('IBC_LOW', 'IBC_LOW-1', spec());
  clearAlert(a, 't2');
  assert.equal(a.isaState, 'RTN_UNACK');
  acknowledgeAlert(a, 'op', 't3');
  assert.equal(a.isaState, 'CLEARED');
});

test('ack is idempotent', () => {
  const a = createAlert('X', 'X-1', spec());
  assert.equal(acknowledgeAlert(a, 'op', 't2'), true);
  assert.equal(acknowledgeAlert(a, 'other', 't3'), false);
  assert.equal(a.ackBy, 'op');
});

test('severity escalation needs a new ack; de-escalation is silent', () => {
  const a = createAlert('X', 'X-1', spec());
  acknowledgeAlert(a, 'op', 't2');
  assert.equal(updateActiveAlert(a, spec({ severity: 'ALARM', message: 'm2' })), true);
  assert.equal(a.isaState, 'ACTIVE_UNACK');
  assert.equal(a.severity, 'ALARM');
  assert.equal(updateActiveAlert(a, spec({ severity: 'WARNING', message: 'm2' })), false);
  assert.equal(a.severity, 'ALARM');
});

test('event alerts count repeats; quiet updates do not republish on message change', () => {
  const a = createAlert('SPILL_DETECTED', 'S-1', spec());
  acknowledgeAlert(a, 'op', 't2');
  assert.equal(updateActiveAlert(a, spec(), { event: true }), true);
  assert.equal(a.count, 2);
  assert.equal(a.acknowledged, false);
  const b = createAlert('OUTPUT_COUNTER_MISMATCH', 'O-1', spec({ severity: 'INFO' }));
  assert.equal(updateActiveAlert(b, spec({ severity: 'INFO', message: 'new' }), { quietUpdate: true }), false);
  assert.equal(b.message, 'new');
});
