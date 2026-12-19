import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ibcPlan, nozzlesOffLabel } from '../src/domain/ibc-plan.js';
import { LineSimulator } from '../src/simulation/engine.js';
import { evaluateAlarmRules } from '../src/domain/alarm-rules.js';
import { derive, SEED_PRODUCTS, validateProduct } from '../src/domain/products.js';

const START = Date.UTC(2026, 10, 2, 6, 0, 0);

test('IBC plan: full rows + short last row (3 L dead volume, assumption)', () => {
  // STANDARD 650 ML: 997 L usable → 1533 bottles = 255 rows of 6 + 3
  assert.deepEqual(ibcPlan({ litres: 1000, bottleMl: 650, nozzles: 6, deadL: 3 }), { remainingL: 1000, usableL: 997, fillableBottles: 1533, fullCyclesLeft: 255, lastCycleBottles: 3, nActive: 3, nDeactivated: 3, leftoverL: 3.5 });
  // DETERGENT 3L: 332 bottles = 55 rows + 2
  const l = ibcPlan({ litres: 1000, bottleMl: 3000, nozzles: 6, deadL: 3 });
  assert.equal(l.fullCyclesLeft, 55);
  assert.equal(l.lastCycleBottles, 2);
  assert.equal(nozzlesOffLabel(3), 'nozzles 4–6');
  assert.equal(nozzlesOffLabel(5), 'nozzle 6');
});

test('FlowGuard: the last row fills only the bottles left, nozzles past it OFF, then the IBC is changed', () => {
  const s = new LineSimulator({ seed: 5, mode: 'TO_BE', startMs: START });
  s.inject('IBC_EMPTY'); // 22 L left → 19 L usable → 29 bottles = 4 rows + 5
  let seenPlan = false;
  let seenActive = false;
  let dryAlarm = false;
  for (let i = 0; i < 2400 && s.c.ibcChanges === 0; i++) {
    s.advance(1);
    const ls = s.lineState();
    if (ls.lastCycle?.planned) seenPlan = true;
    const { conditions } = evaluateAlarmRules({ line: ls, podValues: () => undefined, lastBatch: undefined, lastBatchId: null });
    if (conditions.find((c) => c.code === 'IBC_EMPTY')?.raise) dryAlarm = true;
    if (ls.lastCycle?.active && ls.state === 'RUNNING') {
      seenActive = true;
      assert.equal(ls.lastCycle.bottles, 5);
      assert.deepEqual(ls.nozzles.map((n) => n.on), [true, true, true, true, true, false]);
      assert.equal(ls.nozzles[5].bottle, false);
    }
  }
  assert.ok(seenPlan && seenActive, 'last cycle planned and filled');
  assert.ok(!dryAlarm, 'no IBC_EMPTY critical alarm on a planned last cycle');
  assert.equal(s.c.lastCycles, 1);
  assert.equal(s.c.ibcChanges, 1);
  assert.equal(s.c.dryRuns, 0, 'no dry run, no under-filled bottles');
  assert.equal(s.c.underfills, 0);
  assert.ok(s.c.ibcLeftoverL < 4, `left in the old IBC: ${s.c.ibcLeftoverL} L`);
});

test('baseline has no level or temperature sensor: no last-cycle plan, no temperature', () => {
  const a = new LineSimulator({ seed: 5, mode: 'AS_IS', startMs: START });
  const ls = a.lineState();
  assert.equal(ls.lastCycle, null);
  assert.equal(ls.ibc.tempC, null);
});

test('product temperature: measured and published by level-ibc, no range and no alarm', () => {
  const s = new LineSimulator({ seed: 2, mode: 'TO_BE', startMs: START });
  const pod = s.pods().find((p) => p.podId === 'level-ibc');
  assert.equal(typeof pod.values.tempC, 'number');
  s.tempC = 9;
  const line = s.lineState();
  assert.equal(line.ibc.tempC, 9);
  assert.ok(!('tempMinC' in line.ibc) && !('tempMaxC' in line.ibc));
  const { conditions } = evaluateAlarmRules({ line, podValues: () => undefined, lastBatchId: null });
  assert.equal(conditions.find((c) => c.code === 'PRODUCT_TEMP'), undefined);
  assert.throws(() => s.inject('PRODUCT_COLD'));
});

test('products: no temperature range any more, last row per IBC derived', () => {
  const v = validateProduct({ ...SEED_PRODUCTS[0], tempMinC: 30, tempMaxC: 20 });
  assert.equal(v.errors, undefined);
  assert.ok(!('tempMinC' in v.product));
  const d = derive(SEED_PRODUCTS[0]);
  assert.equal(d.lastCycleBottles, 3);
  assert.ok(!('tempMinC' in d));
});

test('early alert: IBC_LAST_CYCLE while 1-3 full rows remain, text from the contract', async () => {
  const { finalCycleAlert, finalCycleMessage } = await import('../src/domain/ibc-plan.js');
  const plan = (litres) => ibcPlan({ litres, bottleMl: 650, nozzles: 6, deadL: 3 });
  assert.equal(finalCycleAlert(plan(3 + 0.65 * (4 * 6 + 3))), null, '4 rows: too early');
  const a = finalCycleAlert(plan(3 + 0.65 * (3 * 6 + 3) + 0.1));
  assert.deepEqual(a, { rowsLeft: 3, bottles: 3, nozzles: 6, offLabel: 'nozzles 4–6' });
  assert.equal(finalCycleMessage(a), 'Final filling cycle after 3 full rows: 3 bottles left for the last row. Keep 3 nozzles active, switch nozzles 4–6 OFF on the HMI before the final cycle, and prepare the next mixture.');
  const b = finalCycleAlert(plan(3 + 0.65 * 12 + 0.1));
  assert.equal(b.bottles, 0);
  assert.equal(finalCycleMessage(b), 'Last full row in 2 rows: prepare the next mixture or the tank refill.');
  assert.deepEqual(finalCycleAlert(plan(3 + 0.65 * 3 + 0.1)), { rowsLeft: 0, bottles: 3, nozzles: 6, offLabel: 'nozzles 4–6' }, 'short row only: the alert stays up until the final row');
  const p = plan(3 + 0.65 * 15 + 0.1);
  assert.deepEqual([p.fillableBottles, p.nActive, p.nDeactivated], [15, 3, 3]);
});
