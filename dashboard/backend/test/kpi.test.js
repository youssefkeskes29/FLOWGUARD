import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availabilityPct, performancePct, qualityPct, lineKpi, podKpi } from '../src/domain/kpi.js';

test('availability is run / planned, with a default before any planned time', () => {
  assert.equal(availabilityPct(62, 100), 62);
  assert.equal(availabilityPct(0, 0), 100);
  assert.equal(availabilityPct(0, 0, 0), 0);
});

test('performance uses the 18 s nominal cycle, capped at 100, neutral in the first 30 s', () => {
  assert.equal(performancePct(10, 360), 50); // 10 batches × 18 s = 180 s ideal over 360 s
  assert.equal(performancePct(100, 360), 100);
  assert.equal(performancePct(0, 20), 100);
});

test('quality is good / bottles', () => {
  assert.equal(qualityPct(594, 600), 99);
  assert.equal(qualityPct(0, 0), 100);
});

test('lineKpi rounds to 0.1 % and computes OEE = A × P × Q', () => {
  const k = lineKpi({ plannedS: 1000, runS: 800, batches: 40, bottles: 240, good: 228, energyWh: 120, recentOut: [[0, 120], [1, 120]] }, 600);
  assert.equal(k.availability, 80);
  assert.equal(k.performance, 90);
  assert.equal(k.quality, 95);
  assert.equal(k.oee, 68.4);
  assert.equal(k.bottlesPerHour, 1440);
  assert.equal(k.energyWhPerBottle, 0.5);
});

test('lineKpi reports 0 bottles/h until the window exceeds 60 s', () => {
  const k = lineKpi({ plannedS: 10, runS: 10, batches: 0, bottles: 0, good: 0, energyWh: 0, recentOut: [[0, 6]] }, 30);
  assert.equal(k.bottlesPerHour, 0);
  assert.equal(k.energyWhPerBottle, 0);
});

test('podKpi assumes 100 % quality and derives batches from the outfeed count', () => {
  const k = podKpi({ runS: 360, plannedS: 400, bottlesOut: 60, bottlesPerHour: 600.4 });
  assert.equal(k.availability, 90);
  assert.equal(k.performance, 50);
  assert.equal(k.quality, 100);
  assert.equal(k.oee, 45);
  assert.equal(k.bottlesPerHour, 600);
});
