import test from 'node:test';
import assert from 'node:assert/strict';
import { derive, recipeOf, validateProduct, SEED_PRODUCTS } from '../src/domain/products.js';
import { loadConfig } from '../src/config/index.js';
import { createBackend } from '../src/container.js';

const silentLogger = { child: () => silentLogger, debug() {}, info() {}, warn() {}, error() {} };

test('derived figures are plain arithmetic on the product', () => {
  const d = derive({ volumeMl: 1000, nozzlesUsed: 4, cycleS: 20, bottlesPerCarton: 6 });
  assert.equal(d.litresPerBatch, 4);
  assert.equal(d.bottlesPerHourIdeal, 720);
  assert.equal(d.bottlesPerIbc, 1000);
  assert.equal(d.batchesPerIbc, 250);
  assert.equal(d.cartonsPerIbc, 166);
});

test('validation rejects out-of-range values and keeps optional ones null', () => {
  assert.ok(validateProduct({ name: 'X', volumeMl: 650, nozzlesUsed: 6, cycleS: 18 }).errors.name);
  assert.ok(validateProduct({ name: 'Bad', volumeMl: 650, nozzlesUsed: 7, cycleS: 18 }).errors.nozzlesUsed);
  const ok = validateProduct({ name: 'Javel 1 L', volumeMl: '1000', nozzlesUsed: 4, cycleS: 22 });
  assert.equal(ok.product.volumeMl, 1000);
  assert.equal(ok.product.conveyorSpeed, null);
  assert.equal(ok.product.source, 'assumption');
});

test('recipe switches off unused nozzles', () => {
  const r = recipeOf({ ...SEED_PRODUCTS[0], nozzlesUsed: 4, setpoints: null, volumeMl: 1000 });
  assert.deepEqual(r.setpoints.slice(4), [0, 0]);
  assert.equal(r.litresPerBatch, 4);
});

test('product API: create, select, the simulator follows, cannot delete the active one', async () => {
  const { config } = loadConfig({ SOURCE: 'sim', PORT: '0', SIM_SEED: '7', PRODUCTS_FILE: 'memory' });
  const backend = createBackend(config, { logger: silentLogger });
  const http = await import('node:http');
  const server = http.createServer(backend.app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, body) =>
    fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    const bad = await call('POST', '/api/products', { name: 'Bad', volumeMl: 10, nozzlesUsed: 6, cycleS: 18 });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.fields.volumeMl);

    const made = await call('POST', '/api/products', { name: 'Javel 1 L', volumeMl: 1000, nozzlesUsed: 4, cycleS: 22, bottlesPerCarton: 6 });
    assert.equal(made.status, 201);
    const id = made.body.product.id;
    assert.equal((await call('POST', '/api/products', { name: 'javel 1 l', volumeMl: 1000, nozzlesUsed: 4, cycleS: 22 })).status, 409);

    const sel = await call('PUT', '/api/products/active', { id });
    assert.equal(sel.body.product.active, true);
    const line = backend.ctx.sim.sim.lineState();
    assert.equal(line.recipe, 'Javel 1 L');
    assert.equal(line.nozzles.filter((n) => n.on).length, 4);

    assert.equal((await call('DELETE', `/api/products/${id}`)).status, 409);
    const list = await call('GET', '/api/products');
    assert.equal(list.body.activeId, id);
    const prod = await call('GET', '/api/production');
    assert.equal(prod.status, 200);
  } finally {
    server.close();
    backend.stop();
  }
});
