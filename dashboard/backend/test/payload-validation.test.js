import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePayload } from '../src/integrations/iot/payload-validation.js';
import { classifyTopic } from '../src/integrations/iot/topics.js';

const ts = '2026-11-18T10:00:00.000Z';

test('topic map classifies contract topics and pod telemetry', () => {
  assert.deepEqual(classifyTopic('flowguard/pod/level-ibc/telemetry'), { kind: 'podTelemetry', podId: 'level-ibc' });
  assert.equal(classifyTopic('flowguard/line/state').kind, 'lineState');
  assert.equal(classifyTopic('flowguard/something/new').kind, 'unknown');
});

test('valid pod telemetry passes and unknown fields are ignored', () => {
  const v = validatePayload('podTelemetry', { ts, src: 'pod', podId: 'level-ibc', values: { levelPct: 40, litres: 400 }, unit: {}, firmware: '1.2' });
  assert.deepEqual(v, { ok: true, errors: [] });
});

test('malformed pod telemetry is rejected with reasons', () => {
  const v = validatePayload('podTelemetry', { src: 'pod', podId: 'level-ibc', values: { levelPct: 'high' } });
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.startsWith('ts')));
  assert.ok(v.errors.some((e) => e.includes('finite number')));
});

test('non-object payloads are rejected', () => {
  assert.equal(validatePayload('batch', [1, 2]).ok, false);
  assert.equal(validatePayload('batch', null).ok, false);
});

test('line state needs a known machine state, nozzles and kpi', () => {
  assert.equal(validatePayload('lineState', { ts, src: 'twin', mode: 'TO_BE', state: 'RUNNING', nozzles: [], kpi: {} }).ok, true);
  assert.equal(validatePayload('lineState', { ts, src: 'twin', state: 'EXPLODING', nozzles: [], kpi: {} }).ok, false);
});

test('stop reason, alert and batch validators', () => {
  assert.equal(validatePayload('stopReason', { ts, src: 'pod', reason: 'JAM' }).ok, true);
  assert.equal(validatePayload('stopReason', { ts, src: 'pod', reason: 'COFFEE' }).ok, false);
  assert.equal(validatePayload('alert', { ts, src: 'twin', id: 'a', code: 'X', severity: 'LOUD', message: '' }).ok, false);
  assert.equal(validatePayload('batch', { ts, src: 'twin', batchId: 1, offsetsMm: [0, 1], spilledNozzles: [], ok: true }).ok, true);
});
