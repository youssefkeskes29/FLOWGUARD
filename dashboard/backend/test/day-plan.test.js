import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ScheduleService, DRAIN_MIN } from '../src/services/schedule-service.js';
import { ProductService } from '../src/services/product-service.js';
import { EventBus } from '../src/shared/event-bus.js';
import { LineSimulator } from '../src/simulation/engine.js';
import { SimRunner } from '../src/simulation/sim-runner.js';
import { recipeOf } from '../src/domain/products.js';

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return quiet; } };
const START = Date.UTC(2026, 10, 2, 6, 0, 0);
const at = (h, m = 0) => () => new Date(2026, 10, 2, h, m);
const mk = (clock = at(9, 30), extra = {}) => {
  const products = new ProductService({ file: null, bus: new EventBus(), logger: quiet });
  return { products, s: new ScheduleService({ file: null, products, logger: quiet, clock, ...extra }) };
};

test('day plan: seed + GET shape', () => {
  const { s } = mk();
  const v = s.view();
  assert.deepEqual(Object.keys(v), ['firstId', 'secondId', 'changeAt', 'drainMin', 'first', 'second', 'now', 'updatedAt', 'updatedBy']);
  assert.equal(v.firstId, 'standard-650');
  assert.equal(v.secondId, 'dish-soap-900-ml');
  assert.equal(v.changeAt, '12:00');
  assert.equal(v.drainMin, 60);
  assert.equal(DRAIN_MIN, 60);
  assert.deepEqual(v.first, { id: 'standard-650', name: 'STANDARD 650 ML' });
  assert.equal(v.second.id, 'dish-soap-900-ml');
  assert.deepEqual(Object.keys(v.now), ['step', 'product', 'nextProduct', 'drainLeftMin', 'changeInMin']);
  assert.deepEqual(v.now, { step: 'FIRST', product: 'STANDARD 650 ML', nextProduct: v.second.name, drainLeftMin: null, changeInMin: 150 });
});

test('day plan: steps FIRST, DRAIN, SECOND from the wall clock', () => {
  assert.equal(mk(at(12, 15)).s.now().step, 'DRAIN');
  assert.equal(mk(at(12, 15)).s.now().drainLeftMin, 45);
  const second = mk(at(13, 0)).s.now();
  assert.equal(second.step, 'SECOND');
  assert.equal(second.nextProduct, null);
});

test('day plan: validation (known products, HH:MM, second != first) gives 400 BAD_SCHEDULE with fields', () => {
  const { s } = mk();
  const bad = (body) => {
    try {
      s.update(body);
    } catch (err) {
      assert.equal(err.status, 400);
      assert.equal(err.code, 'BAD_SCHEDULE');
      return err.details.fields;
    }
    return assert.fail('expected BAD_SCHEDULE');
  };
  assert.ok(bad({ firstId: 'nope', secondId: null, changeAt: '12:00' }).firstId);
  assert.ok(bad({ firstId: 'standard-650', secondId: 'nope', changeAt: '12:00' }).secondId);
  assert.ok(bad({ firstId: 'standard-650', secondId: 'standard-650', changeAt: '12:00' }).secondId);
  assert.ok(bad({ firstId: 'standard-650', secondId: null, changeAt: '25:00' }).changeAt);
  assert.ok(bad({ firstId: 'standard-650', secondId: null, changeAt: '7:00' }).changeAt);
  const ok = s.update({ by: 'operator', firstId: 'dish-soap-900-ml', secondId: null, changeAt: '10:30' });
  assert.equal(ok.second, null);
  assert.equal(ok.updatedBy, 'operator');
  assert.equal(ok.now.step, 'FIRST');
  assert.equal(ok.now.nextProduct, null);
});

test('day plan: an old weekly-slot file falls back to the seed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-plan-'));
  const file = path.join(dir, 'schedule.json');
  fs.writeFileSync(file, JSON.stringify({ slots: [{ days: [1], start: '08:00', end: '12:00', productId: 'standard-650' }], followPlan: true }));
  const { s } = mk(at(9), { file });
  assert.equal(s.firstId, 'standard-650');
  assert.equal(s.secondId, 'dish-soap-900-ml');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('day plan: first product at the start of the day; at changeAt the sim starts the drain (no instant switch)', () => {
  let now = new Date(2026, 10, 2, 9, 0);
  const calls = [];
  const startChange = (id, min) => {
    calls.push([id, min]);
    return true;
  };
  const { s, products } = mk(() => now, { startChange });
  products.setActive('cleaner-700-ml');
  s.tick();
  assert.equal(products.activeId, 'standard-650');
  now = new Date(2026, 10, 2, 12, 0);
  s.tick();
  assert.deepEqual(calls, [['dish-soap-900-ml', 60]]);
  assert.equal(products.activeId, 'standard-650', 'the recipe switches only when the drain ends');
  s.tick();
  assert.equal(calls.length, 1, 'started once');
});

test('day plan, real sensors (no sim): the drain is info only, the product follows after the window', () => {
  let now = new Date(2026, 10, 2, 12, 10);
  const { s, products } = mk(() => now);
  s.tick();
  assert.equal(products.activeId, 'standard-650');
  assert.equal(s.now().step, 'DRAIN');
  now = new Date(2026, 10, 2, 13, 1);
  s.tick();
  assert.equal(products.activeId, 'dish-soap-900-ml');
});

test('engine: product change = PLANNED CHANGEOVER stop of 60 min, then the second recipe with a full IBC', () => {
  const sim = new LineSimulator({ seed: 4, mode: 'TO_BE', startMs: START });
  sim.advance(300);
  const products = new ProductService({ file: null, bus: new EventBus(), logger: quiet });
  const cleaner = recipeOf(products.get('dish-soap-900-ml'));
  assert.equal(sim.startProductChange(cleaner, 3600, 'dish-soap-900-ml'), true);
  assert.equal(sim.startProductChange(cleaner), false, 'one at a time');
  sim.advance(1);
  let ls = sim.lineState();
  assert.equal(ls.state, 'CHANGEOVER');
  assert.equal(ls.stopReason, 'CHANGEOVER');
  assert.match(ls.stopLabel, /Drain and rinse between products \(1 h\), then DISH SOAP 900 ML/);
  assert.deepEqual(ls.changeover, { active: true, nextProduct: 'DISH SOAP 900 ML', leftMin: 60 });
  assert.equal(ls.recipe, 'STANDARD 650 ML');
  const downBefore = sim.c.downtime.CHANGEOVER || 0;
  sim.advance(3590);
  assert.equal(sim.lineState().state, 'CHANGEOVER');
  assert.ok(sim.c.downtime.CHANGEOVER - downBefore > 3580, 'drain counted as CHANGEOVER downtime');
  sim.advance(12);
  ls = sim.lineState();
  assert.equal(ls.recipe, 'DISH SOAP 900 ML');
  assert.equal(ls.changeover, null);
  assert.ok(ls.ibc.litres > 995, `full IBC of the new product: ${ls.ibc.litres} L`);
  const stop = sim.c.stops.find((x) => x.reason === 'CHANGEOVER');
  assert.equal(stop.planned, true);
  assert.equal(stop.durS, 3600);
  const ev = sim.drain();
  assert.ok(ev.some((e) => e.type === 'productChanged' && e.payload.productId === 'dish-soap-900-ml'));
});

test('sim command INJECT_FAULT PRODUCT_CHANGE: drain now, then the other product of the day becomes active', () => {
  const products = new ProductService({ file: null, bus: new EventBus(), logger: quiet });
  const s = new ScheduleService({ file: null, products, logger: quiet, clock: at(9) });
  const line = { ingestBatch() {}, ingestStopReason() {}, ingestPod() {}, ingestLine() {} };
  const runner = new SimRunner({
    line,
    options: { seed: 3, speed: 1 },
    onTick() {},
    onReset() {},
    logger: quiet,
    recipe: recipeOf(products.active()),
    productChange: {
      next: () => {
        const id = s.otherProduct();
        return id ? { productId: id, recipe: recipeOf(products.get(id)) } : null;
      },
      done: (id) => products.setActive(id),
    },
  });
  products.onActiveChange((p) => runner.setRecipe(recipeOf(p)));
  assert.match(runner.command('INJECT_FAULT', 'PRODUCT_CHANGE'), /DISH SOAP 900 ML/);
  assert.throws(() => runner.command('INJECT_FAULT', 'PRODUCT_CHANGE'), /already running/);
  runner.sim.advance(1);
  assert.equal(runner.sim.lineState().state, 'CHANGEOVER');
  runner.sim.advance(3600);
  runner.drainEvents();
  assert.equal(products.activeId, 'dish-soap-900-ml');
  assert.equal(runner.sim.lineState().recipe, 'DISH SOAP 900 ML');
  assert.equal(s.otherProduct(), 'standard-650', 'next demo change goes back to the first product');
});
