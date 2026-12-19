// Pod liveness and twin echo handling (integration ports without network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PodRegistry } from '../src/integrations/iot/pod-registry.js';
import { TwinAdapter } from '../src/integrations/twin/twin-adapter.js';
import { EventBus } from '../src/shared/event-bus.js';
import { silentLogger } from '../src/shared/logger.js';

const t = (over = {}) => ({ ts: '2026-11-18T10:00:00.000Z', src: 'pod', podId: 'level-ibc', values: { levelPct: 40 }, ...over });

test('pods go online, then stale after the timeout; sweep reports transitions', () => {
  const reg = new PodRegistry({ podIds: ['level-ibc'], staleAfterMs: 5000 });
  assert.equal(reg.summary(0).offline, 1);
  reg.accept(t(), 1000);
  assert.deepEqual(reg.sweep(2000), [{ podId: 'level-ibc', from: 'offline', to: 'online', src: 'pod' }]);
  assert.equal(reg.view({}, 7000)[0].status, 'stale');
  assert.deepEqual(reg.sweep(7000), [{ podId: 'level-ibc', from: 'online', to: 'stale', src: 'pod' }]);
});

test('a real pod reading wins over the simulator for 10 s', () => {
  const reg = new PodRegistry({ podIds: [] });
  reg.accept(t(), 1000);
  assert.equal(reg.accept(t({ src: 'sim', values: { levelPct: 99 } }), 5000), false);
  assert.equal(reg.values('level-ibc').levelPct, 40);
  assert.equal(reg.accept(t({ src: 'sim', values: { levelPct: 99 } }), 12000), true);
});

test('twin adapter re-broadcasts with src "twin", drops echoes and malformed messages', () => {
  const bus = new EventBus();
  const seen = [];
  bus.onPublish((e) => seen.push(e));
  const twin = new TwinAdapter({ bus, logger: silentLogger });
  const batch = { ts: '2026-11-18T10:00:00.000Z', src: 'twin', batchId: 3, cycleS: 18, volumesMl: [], offsetsMm: [0], spilledNozzles: [], ok: true };
  const sock = {};
  assert.equal(twin.accept('flowguard/batch/complete', batch, { via: 'ws', origin: sock }), true);
  assert.equal(twin.accept('flowguard/batch/complete', { ...batch }, { via: 'mqtt' }), false); // same message again
  assert.equal(twin.accept('flowguard/batch/complete', { ...batch, batchId: 'x' }, { via: 'ws' }), false);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].payload.src, 'twin');
  assert.equal(seen[0].origin, sock);
  const st = twin.status();
  assert.equal(st.connected, true);
  assert.equal(st.messages.echoes, 1);
  assert.equal(st.messages.rejected, 1);
});
