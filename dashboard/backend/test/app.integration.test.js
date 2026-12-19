// Boots the real wiring (SOURCE=sim) on a random port and hits the API over HTTP.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadConfig } from '../src/config/index.js';
import { createBackend } from '../src/container.js';
import { silentLogger } from '../src/shared/logger.js';

let backend;
let server;
let base;

before(async () => {
  const { config } = loadConfig({ SOURCE: 'sim', PORT: '0', SIM_SEED: '99', PRODUCTS_FILE: 'memory' });
  backend = createBackend(config, { logger: silentLogger });
  server = http.createServer(backend.app);
  backend.attach(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  backend.start();
});

after(async () => {
  backend.stop();
  await new Promise((resolve) => server.close(resolve));
});

const get = async (path) => {
  const res = await fetch(base + path);
  return { status: res.status, body: await res.json() };
};

test('GET /api/health', async () => {
  const { status, body } = await get('/api/health');
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.readOnly, true);
  assert.equal(body.source.source, 'sim');
  assert.equal(body.source.seed, 99);
  assert.deepEqual(Object.keys(body.stats), ['messagesIn', 'messagesOut', 'rejected', 'startedMs']);
});

test('GET /api/state', async () => {
  const { status, body } = await get('/api/state');
  assert.equal(status, 200);
  assert.equal(body.line.src, 'sim');
  assert.equal(body.line.nozzles.length, 6);
  assert.equal(body.pods.length, 2); // sync-bottle6 + level-ibc (FlowGuard sensors)
  assert.equal(body.topics.podTelemetry, 'flowguard/pod/{podId}/telemetry');
  assert.equal(body.provenance.line.recipe.tag, 'hmi');
});

test('GET /api/integrations/status', async () => {
  const { status, body } = await get('/api/integrations/status');
  assert.equal(status, 200);
  assert.equal(body.iot.enabled, false);
  assert.equal(body.twin.connected, false);
  assert.equal(body.iot.pods.online, 2);
  assert.deepEqual(body.connections.map((c) => c.id), ["sync-bottle6", "level-ibc", "broker", "twin"]);
});

test('errors keep the stable JSON shape', async () => {
  const ack = await fetch(`${base}/api/alerts/NOPE/ack`, { method: 'POST' });
  assert.equal(ack.status, 404);
  assert.deepEqual(await ack.json(), { error: 'ALERT_NOT_FOUND', id: 'NOPE' });
  const unknown = await get('/api/nope');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error, 'NOT_FOUND');
});

const send = (method, path, body) => fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('GET /api/schedule: day plan shape; PUT validates (400 BAD_SCHEDULE with fields)', async () => {
  const { status, body } = await get('/api/schedule');
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body), ['firstId', 'secondId', 'changeAt', 'drainMin', 'first', 'second', 'now', 'updatedAt', 'updatedBy']);
  assert.ok(['FIRST', 'DRAIN', 'SECOND'].includes(body.now.step));
  const res = await send('PUT', '/api/schedule', { by: 't', firstId: 'standard-650', secondId: 'standard-650', changeAt: '9h' });
  assert.equal(res.status, 400);
  const err = await res.json();
  assert.equal(err.error, 'BAD_SCHEDULE');
  assert.ok(err.fields.secondId && err.fields.changeAt);
});

test('POST /api/sim/cmd PRODUCT_CHANGE starts the drain (planned CHANGEOVER)', async () => {
  const before = await get('/api/state');
  const res = await send('POST', '/api/sim/cmd', { cmd: 'INJECT_FAULT', arg: 'PRODUCT_CHANGE' });
  // if the day plan already started the drain (test run between 12:00 and 13:00), the command answers 400
  if (before.body.line.changeover) assert.equal(res.status, 400);
  else assert.equal(res.status, 200);
  const { body } = await get('/api/state');
  assert.equal(body.line.state, 'CHANGEOVER');
  assert.equal(body.line.stopReason, 'CHANGEOVER');
  assert.equal(typeof body.line.changeover.leftMin, 'number');
});
