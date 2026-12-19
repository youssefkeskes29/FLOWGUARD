// FlowGuard line simulator: 6-nozzle filler fed from a 1000 L IBC.
//
// Same model as the Unity twin (digital-twin/unity-project/Assets/FlowGuard/Scripts/LineSimulation.cs):
//  * No neck misalignment on this line: the bottles touch each other and the nozzles are fixed.
//  * The bottle-6 problem: the entry verrin closes as soon as the entry cell has counted the row and can
//    clamp bottle 6, so slot 6 stays empty and nozzle 6 doses onto the conveyor (baseline).
//  * (final approach): FlowGuard never blocks the machine. FlowGuard adds two sensors: a sensor at slot 6 that
//    DETECTS a missing bottle 6 (alarm after expected time + tolerance; the operator stops the machine by hand
//    before the fill starts, scenario assumption) and an IBC level sensor (10 % warning, planned IBC change).
//    The verrin holds bottle 6 exactly like baseline. Mode is switchable (SET_MODE).
//  * Scenarios (RUN_SCENARIO IBC_END | BOTTLE6): a fixed start state, then steps driven by the real engine events.
//  * The transfer pump is existing equipment in both modes.
//  * The pump, conveyor and air pressure are fixed machine settings, not measured.
//  * Last cycle (FlowGuard: when less than one full row is left in the IBC, the operator switches the
//    unused nozzles OFF on the HMI and fills only the bottles the product allows, then changes the IBC.
//    baseline: nobody knows the level, all nozzles fire on the last row → under-filled bottles + pump runs dry.
//  * Product temperature (FlowGuard): a probe in the IBC, on the level-sensor board. Model = assumption: the product
//    slowly follows the workshop temperature; a new IBC arrives at storage temperature. Measured and shown only:
//    no allowed range, no alarm.
//  * Product change: two products per day; between them the machine is drained and rinsed for 1 h
//    (site). startProductChange() = a PLANNED CHANGEOVER stop, then the new recipe with a full IBC of it.
//
// The two modes draw the same disturbances from the same seeded stream, so baseline and FlowGuard can run side by
// side as a comparison. Durations not observed on site come from domain/line-profile.js and are tagged there.

import { createRng } from './rng.js';
import { val } from '../domain/line-profile.js';
import { lineKpi } from '../domain/kpi.js';
import { ibcPlan, nozzlesOffLabel, finalCycleAlert } from '../domain/ibc-plan.js';
import { SIM_SCENARIOS } from '../domain/contract.js';

const SHIFT_S = 8 * 3600; // assumption: one 8 h filling shift
const INDEX_S = 4.0; // estimated (row enters + verrins)
const RELEASE_S = 2.0;

// Disturbances (assumption until measured on site)
export const DISTURBANCE = {
  // baseline: chance per batch that the entry verrin clamps bottle 6. Derived from the reference figure of
  // 6 spilled bottles per day: 6 ÷ ≈ 1 500 batches in one 8 h filling shift ≈ 0.004.
  bottle6HeldProb: 0.004,
  microStopMeanS: 20 * 60, // no bottles at infeed, operator away: unchanged by FlowGuard
  microStopMinS: 60,
  microStopMaxS: 240,
  tempTauS: 4 * 3600, // product temperature follows the workshop with a 4 h time constant
  tempDayAmpC: 3, // workshop: ± 3 °C over the day
  newIbcDeltaC: [-6, 2], // a new IBC comes from storage 6 °C colder to 2 °C warmer than the workshop
};

/** Recipe of the line profile (STANDARD 650 ML), used until the dashboard selects a product. */
export const defaultRecipe = () => ({
  name: val('recipe'),
  bottleMl: val('bottleMl'),
  nozzles: val('nozzles'),
  setpoints: val('setpoints').slice(),
  cycleS: val('cycleS'),
  pumpSpeed: val('pumpSpeed'),
  pumpSlowSpeed: val('pumpSlowSpeed'),
  fillSlowPct: val('fillSlowPct'),
  litresPerBatch: val('litresPerBatch'),
});

// Scenario steps per mode, one short note per step.
const SCENARIOS = {
  IBC_END: {
    title: 'Case 1: end of the IBC',
    steps: {
      TO_BE: ['RUNNING', 'IBC_LOW', 'LAST_CYCLE', 'LAST_ROW', 'IBC_CHANGE', 'DONE'],
      AS_IS: ['RUNNING', 'DRY', 'IBC_CHANGE', 'DONE'],
    },
    notes: {
      TO_BE: {
        RUNNING: 'The line fills normally, the IBC is nearly empty.',
        IBC_LOW: 'The level sensor warns: less than 10 % left in the IBC.',
        LAST_CYCLE: 'Final filling cycle: the operator switches nozzles 4 to 6 OFF on the HMI.',
        LAST_ROW: 'The short last row is filled on nozzles 1 to 3 only.',
        IBC_CHANGE: 'Planned IBC change, the next mixture is ready.',
        DONE: 'IBC changed without a dry run. The line goes on.',
      },
      AS_IS: {
        RUNNING: 'The line fills normally. Nobody knows the IBC level.',
        DRY: 'No level sensor: all 6 nozzles run, the bottles are under-filled and the pump sucks air.',
        IBC_CHANGE: 'Unplanned IBC change after the fault.',
        DONE: 'IBC changed after a dry run. The line goes on.',
      },
    },
  },
  BOTTLE6: {
    title: 'Case 2: sixth bottle alarm',
    steps: {
      TO_BE: ['RUNNING', 'ALARM', 'OPERATOR_STOP', 'CLEANING', 'RESTART', 'DONE'],
      AS_IS: ['RUNNING', 'HELD', 'SPILL', 'CLEANING', 'DONE'],
    },
    notes: {
      TO_BE: {
        RUNNING: 'The line fills normally. The entry verrin will hold bottle 6 on the next row.',
        ALARM: 'Bottle 6 is late: critical alarm.',
        OPERATOR_STOP: 'The operator presses stop. The machine timing is unchanged, so some product may spill.',
        CLEANING: 'Brief cleaning, proportional to the spilled volume.',
        RESTART: 'Bottle 6 is placed and the machine restarts.',
        DONE: 'The row is finished. The alarm reduced the spill. The line goes on.',
      },
      AS_IS: {
        RUNNING: 'The line fills normally. The entry verrin will hold bottle 6 on the next row.',
        HELD: 'Bottle 6 is held back by the verrin. Nobody knows.',
        SPILL: 'Nozzle 6 fills the conveyor.',
        CLEANING: 'The line stops and the conveyor is cleaned.',
        DONE: 'Back to production after the spill.',
      },
    },
  },
};

// engine flag that lets a step start (see scenarioStep)
const STEP_FLAG = {
  IBC_LOW: 'batch', LAST_CYCLE: 'lastCycle', LAST_ROW: 'lastRow', DRY: 'dryIbc', IBC_CHANGE: 'ibcStop',
  ALARM: 'bottle6Alarm', OPERATOR_STOP: 'opStop', RESTART: 'restart', HELD: 'held', SPILL: 'spillFill', CLEANING: 'cleaning',
};

const DONE_FLAG = { IBC_END: { TO_BE: 'ibcChanged', AS_IS: 'ibcChanged' }, BOTTLE6: { TO_BE: 'rowDone', AS_IS: 'cleaningEnded' } };

export const PHASES = ['INDEXING', 'FILL_FAST', 'FILL_SLOW', 'RELEASING'];

export class LineSimulator {
  constructor({ seed = 1407, mode = 'TO_BE', startMs = Date.now(), recipe = null } = {}) {
    this.seed = seed;
    this.mode = mode;
    this.recipe = recipe ?? defaultRecipe();
    this.reset(startMs);
  }

  get toBe() {
    return this.mode === 'TO_BE';
  }

  reset(startMs = Date.now()) {
    this.rngEv = createRng(this.seed);
    this.rngNz = createRng(this.seed ^ 0x9e3779b9);
    this.rngT = createRng(this.seed ^ 0x51ed270b); // temperature: own stream, the line events stay the same
    this.rngOp = createRng(this.seed ^ 0x2c1b3a77); // operator reaction time: own stream, the line events stay the same
    this.tempC = val('ambientC');
    this.lastCycleN = 0; // FlowGuard: bottles in the planned short row (0 = none planned)
    this.scenario = null;
    this.startMs = startMs;
    this.t = 0;
    this.shiftNo = 1;
    this.shiftStartT = 0;
    this.paused = false;
    this.events = [];
    this.batchId = 0;
    this.forceHeld = 0; // scenario: bottle 6 held / missing for the next N batches
    this.ibcLitres = val('ibcLitres');
    this.stopQueue = [];
    this.stop = null;
    this.pendingMicro = 0;
    this.ibcChangePlanned = false;
    this.productChange = null; // { recipe, productId, drainS } while the drain between products is queued / running
    this.nextMicro = this.rngEv.exp(DISTURBANCE.microStopMeanS);
    this.cycle = null;
    this.hmiTotal = val('hmiCounterStart');
    this.syncTotals = { fills: 0, missing: 0 };
    this.newShiftCounters();
    this.shiftHistory = [];
    this.startCycle();
  }

  newShiftCounters() {
    this.c = {
      runS: 0,
      plannedS: 0,
      batches: 0,
      bottles: 0,
      good: 0,
      spills: 0,
      underfills: 0,
      syncBlocks: 0, // FlowGuard: bottle-6 alarms (the operator stops the machine and reduces the spill)
      lostMl: 0, // product spilled this shift (both modes)
      ibcChanges: 0,
      dryRuns: 0,
      lastCycles: 0, // FlowGuard: short last rows filled
      ibcLeftoverL: 0, // product left in the IBCs that were changed
      productChanges: 0, // drains between two products
      energyWh: 0,
      downtime: {},
      stops: [],
      recentOut: [],
      litres: 0,
    };
  }

  // time
  get ts() {
    return new Date(this.startMs + this.t * 1000).toISOString();
  }

  advance(simSeconds) {
    if (this.paused) return;
    let left = simSeconds;
    while (left > 1e-9) {
      const dt = Math.min(0.25, left);
      this.tick(dt);
      left -= dt;
    }
  }

  tick(dt) {
    this.t += dt;
    this.c.plannedS += dt;
    // product temperature relaxes towards the workshop temperature
    const ambient = val('ambientC') + DISTURBANCE.tempDayAmpC * Math.sin((2 * Math.PI * (this.t - 3 * 3600)) / 86400);
    this.tempC += ((ambient - this.tempC) * dt) / DISTURBANCE.tempTauS;
    if (this.t >= this.nextMicro) {
      this.pendingMicro += 1;
      this.nextMicro = this.t + this.rngEv.exp(DISTURBANCE.microStopMeanS);
    }
    if (!this.stop && this.stopQueue.length) this.beginStop();
    if (this.stop) {
      this.stop.left -= dt;
      this.c.downtime[this.stop.reason] = (this.c.downtime[this.stop.reason] || 0) + dt;
      if (this.stop.reason === 'BOTTLE6_MISSING' && this.cycle.alarmed) this.cycle.lateS += dt;
      if (this.stop.left <= 0) this.endStop();
    } else {
      this.c.runS += dt;
      this.runCycle(dt);
    }
    if (this.t - this.shiftStartT >= SHIFT_S) this.rollShift();
    if (this.scenario) this.scenarioStep();
  }

  // stops
  queueStop(seg) {
    this.stopQueue.push(seg);
  }

  beginStop() {
    const seg = this.stopQueue.shift();
    this.stop = { ...seg, left: seg.durS, startT: this.t };
    this.emit('stopStarted', { reason: seg.reason, state: seg.state, label: seg.label, planned: !!seg.planned, durS: Math.round(seg.durS) });
  }

  endStop() {
    const s = this.stop;
    const rec = { startTs: new Date(this.startMs + s.startT * 1000).toISOString(), endTs: this.ts, reason: s.reason, state: s.state, durS: Math.round(s.durS), planned: !!s.planned, label: s.label };
    this.c.stops.push(rec);
    if (this.c.stops.length > 400) this.c.stops.shift();
    this.stop = null;
    if (s.reason === 'CLEANING') this.scenario?.f.add('cleaningEnded');
    if (s.onEnd) s.onEnd.call(this);
    this.emit('stopEnded', rec);
  }

  // batch cycle
  /** New row: index → fill fast → fill slow → release. Bottle 6 is decided when the row arrives. */
  startCycle() {
    const r = this.recipe;
    const fillS = Math.max(2, r.cycleS - INDEX_S - RELEASE_S);
    const fastShare = (r.fillSlowPct / r.pumpSpeed) / (r.fillSlowPct / r.pumpSpeed + (100 - r.fillSlowPct) / r.pumpSlowSpeed) || 0.5;
    const idx = INDEX_S + Math.abs(this.rngNz.normal(0, 0.3));
    // FlowGuard last cycle: only the bottles the IBC can still fill; slot 6 is empty on purpose (no verrin clamp, no alarm)
    const lastCycle = this.toBe && this.lastCycleN > 0 && this.lastCycleN < r.nozzles;
    const rowBottles = lastCycle ? this.lastCycleN : r.nozzles;
    this.lastCycleN = 0;
    const forced = this.forceHeld > 0 && !lastCycle;
    if (forced) this.forceHeld -= 1;
    const clamp = this.rngNz.chance(DISTURBANCE.bottle6HeldProb);
    //  the verrin can clamp bottle 6 in both modes (FlowGuard never blocks the machine)
    const held = !lastCycle && (clamp || forced);
    //  the machine timing is the same in both modes (FlowGuard never delays the fill). On a held row the verrin
    // closes fillWindowS before the fill starts (HMI down delay + dive); the FlowGuard alarm comes bottle6TolS after that.
    const durs = [idx, fillS * fastShare, fillS * (1 - fastShare), RELEASE_S];
    this.batchId += 1;
    this.cycle = { phase: 0, left: durs[0], durs, elapsed: 0, idx, held, forced, alarmed: false, opStopAt: null, opStopped: false, placed: false, lateS: 0, filled: false, volumes: [0, 0, 0, 0, 0, 0], underfilled: false, rowBottles, lastCycle };
  }

  runCycle(dt) {
    const cy = this.cycle;
    cy.left -= dt;
    cy.elapsed += dt;
    // energy: fixed transfer pump + filler while filling (assumption: 0.75 kW pump, 0.33 kW base)
    this.c.energyWh += (((cy.phase === 1 || cy.phase === 2) ? 750 : 0) + 330) * dt / 3600;
    const closeT = cy.idx - val('fillWindowS'); // the entry verrin closes on the row (and on the held bottle 6)
    if (this.toBe && cy.held && !cy.opStopped && cy.elapsed > closeT) cy.lateS = cy.elapsed - closeT;
    // FlowGuard: bottle 6 not seen bottle6TolS after the verrin closed -> alarm; the operator presses stop reactionS later
    if (this.toBe && cy.held && !cy.alarmed && cy.elapsed >= closeT + val('bottle6TolS')) {
      cy.alarmed = true;
      cy.opStopAt = closeT + val('bottle6TolS') + this.reactionS(cy);
      this.c.syncBlocks += 1;
      this.syncTotals.missing += 1;
      this.emit('bottle6Alarm', { batchId: this.batchId, lateS: Math.round(cy.lateS * 10) / 10 });
    }
    if (cy.alarmed && !cy.opStopped && cy.elapsed >= cy.opStopAt) {
      this.operatorStop(cy);
      return;
    }
    if (cy.left > 1e-9) return;
    const leaving = cy.phase;
    cy.phase += 1;
    if (leaving === 0) this.onFillStart();
    if (cy.phase < 4) {
      cy.left += cy.durs[cy.phase];
      return;
    }
    this.onBatchEnd();
    if (!this.stop && this.stopQueue.length === 0 && this.pendingMicro > 0) {
      // micro-stops (no bottles at the infeed, operator away) start between two rows
      this.pendingMicro -= 1;
      const r = this.rngEv;
      const durS = r.uniform(DISTURBANCE.microStopMinS, DISTURBANCE.microStopMaxS);
      const reason = r.chance(0.7) ? 'NO_BOTTLES' : r.chance(0.5) ? 'BREAK' : 'OTHER';
      this.queueStop({ state: 'IDLE', reason, durS, label: reason === 'NO_BOTTLES' ? 'No bottles at infeed' : reason === 'BREAK' ? 'Operator away' : 'Minor stop', planned: false });
    }
    this.startCycle();
  }

  /** Operator reaction after the alarm: scenario value, else uniform min..max from the seeded operator stream. */
  reactionS(cy) {
    const sc = this.scenario;
    if (sc?.id === 'BOTTLE6' && cy.forced) return sc.reactionS;
    return this.rngOp.uniform(val('reactionMinS'), val('reactionMaxS'));
  }

  /** Product nozzle 6 delivered `t` s after the fill started: fast phase then slow phase (recipe flow). */
  spilledAt(cy, t) {
    const r = this.recipe;
    if (t <= 0) return 0;
    const v6 = (r.bottleMl * (r.setpoints[5] ?? r.setpoints[0])) / (r.setpoints[0] || 1);
    const fast = (r.fillSlowPct / 100) * v6;
    const inFast = Math.min(1, t / cy.durs[1]);
    const inSlow = Math.min(1, Math.max(0, t - cy.durs[1]) / cy.durs[2]);
    return Math.min(v6, fast * inFast + (v6 - fast) * inSlow);
  }

  /** The operator presses stop: spill so far, then STOPPED, brief CLEANING (if spilled), RESTART. */
  operatorStop(cy) {
    cy.opStopped = true;
    const spilledMl = Math.round(this.spilledAt(cy, cy.opStopAt - cy.idx));
    const cleaningS = spilledMl > 0 ? Math.max(val('cleaningMinS'), (val('cleaningStopS') * spilledMl) / this.recipe.bottleMl) : 0;
    if (spilledMl > 0) {
      this.c.spills += 1;
      this.c.lostMl += spilledMl;
      this.emit('spill', { nozzles: [6], ml: spilledMl });
    }
    if (cy.forced && this.scenario) {
      const sc = this.scenario;
      sc.result = { spilledMl, cleaningS: Math.round(cleaningS * 10) / 10, stoppedInTime: spilledMl === 0 };
      if (spilledMl === 0) sc.steps = sc.steps.filter((x, i) => x !== 'CLEANING' || i <= sc.i);
    }
    const label = spilledMl > 0 ? `Operator stopped the filling: ${spilledMl} ml spilled` : 'Operator stopped in time: no spill';
    this.queueStop({ state: 'STOPPED', reason: 'BOTTLE6_MISSING', durS: val('opStopHoldS'), label, planned: false });
    if (spilledMl > 0) this.queueStop({ state: 'CLEANING', reason: 'CLEANING', durS: cleaningS, label: `Brief cleaning (${spilledMl} ml)`, planned: false });
    this.queueStop({ state: 'STOPPED', reason: 'BOTTLE6_MISSING', durS: val('restartS'), label: 'Bottle 6 placed, machine restarted', planned: false, restart: true, onEnd: this.placeBottle6 });
  }

  /** End of the restart stop: bottle 6 is in place, the row finishes normally (bottle 6 volume detail not modelled). */
  placeBottle6() {
    const cy = this.cycle;
    cy.held = false;
    cy.placed = true;
    if (cy.filled) cy.volumes[5] = this.recipe.bottleMl;
    this.emit('bottle6Placed', { batchId: this.batchId });
  }

  onFillStart() {
    const cy = this.cycle;
    const r = this.recipe;
    const need = (cy.rowBottles * r.bottleMl) / 1000;
    cy.underfilled = this.ibcLitres < need;
    const ref = r.setpoints[0] || 1;
    cy.volumes = r.setpoints.map((sp, i) => {
      if (i >= cy.rowBottles) return 0;
      let v = (r.bottleMl * sp) / ref + this.rngNz.normal(0, 1.6);
      if (cy.underfilled) v *= Math.max(0, this.ibcLitres / need) * this.rngNz.uniform(0.85, 1);
      return Math.round(v * 10) / 10;
    });
    if (cy.held) cy.volumes[5] = 0; // full dose onto the conveyor
    const used = Math.min(this.ibcLitres, need + this.rngNz.normal(0, 0.03));
    this.ibcLitres = Math.max(0, this.ibcLitres - used);
    this.c.litres += used;
    cy.filled = true;
    if (this.toBe) this.syncTotals.fills += 1;
    if (cy.underfilled) {
      this.c.dryRuns += 1;
      this.queueStop({ state: 'FAULT', reason: 'IBC_CHANGE', durS: val('dryIbcStopS'), label: 'IBC ran dry: pump dry-running, re-prime', planned: false });
      this.queueStop({ state: 'CHANGEOVER', reason: 'IBC_CHANGE', durS: val('plannedIbcChangeS'), label: 'IBC change', planned: false, ibcChange: true, onEnd: this.refillIbc });
      this.emit('dryIbc', {});
    }
  }

  refillIbc() {
    this.c.ibcLeftoverL += this.ibcLitres;
    this.ibcLitres = val('ibcLitres');
    this.c.ibcChanges += 1;
    this.ibcChangePlanned = false;
    // the new IBC comes from storage at its own temperature
    const [lo, hi] = DISTURBANCE.newIbcDeltaC;
    this.tempC = val('ambientC') + this.rngT.uniform(lo, hi);
    this.emit('ibcChanged', {});
  }

  /** FlowGuard: product plan for what is left in the IBC (level sensor). */
  plan() {
    const r = this.recipe;
    return ibcPlan({ litres: this.ibcLitres, bottleMl: r.bottleMl, nozzles: r.nozzles });
  }

  onBatchEnd() {
    const cy = this.cycle;
    const per = cy.rowBottles;
    const spilled = cy.held && per >= 6 ? [6] : [];
    const bad = cy.underfilled ? per : spilled.length;
    this.c.batches += 1;
    this.c.bottles += per - (cy.held ? 1 : 0);
    this.c.good += per - bad;
    this.c.spills += spilled.length;
    if (spilled.length) this.c.lostMl += this.recipe.bottleMl; // baseline: the full dose goes onto the conveyor
    if (cy.underfilled) this.c.underfills += per;
    this.hmiTotal += per;
    if (cy.placed) this.scenario?.f.add('rowDone');
    this.c.recentOut.push([this.t, per - bad]);
    while (this.c.recentOut.length && this.c.recentOut[0][0] < this.t - 600) this.c.recentOut.shift();
    this.emit('batch', {
      ts: this.ts,
      src: this.src,
      batchId: this.batchId,
      cycleS: Math.round((cy.durs[0] + cy.durs[1] + cy.durs[2] + cy.durs[3]) * 10) / 10,
      volumesMl: cy.volumes.slice(),
      spilledNozzles: spilled,
      syncBlocked: cy.alarmed,
      ok: bad === 0,
    });
    if (spilled.length) {
      this.emit('spill', { nozzles: spilled, ml: this.recipe.bottleMl });
      if (cy.forced && this.scenario) this.scenario.result = { spilledMl: this.recipe.bottleMl, cleaningS: val('cleaningStopS'), stoppedInTime: false };
      this.queueStop({ state: 'FAULT', reason: 'SPILL', durS: val('alarmStopS'), label: 'Bottle 6 held by the entry verrin: nozzle 6 filled the conveyor', planned: false });
      this.queueStop({ state: 'CLEANING', reason: 'CLEANING', durS: val('cleaningStopS'), label: 'Cleaning the conveyor and the drip tray', planned: false });
    }
    if (cy.lastCycle) this.c.lastCycles += 1;
    // FlowGuard: the level sensor knows what is left. Less than one full row → a short last row with the nozzles that
    // can be filled (operator switches the others OFF on the HMI), then the IBC change.
    if (this.toBe) {
      if (cy.lastCycle) {
        this.queueStop({ state: 'CHANGEOVER', reason: 'IBC_CHANGE', durS: val('plannedIbcChangeS'), label: 'IBC change, then all nozzles back ON on the HMI', planned: true, ibcChange: true, onEnd: this.refillIbc });
      } else if (!this.ibcChangePlanned) {
        const plan = this.plan();
        if (plan.fullCyclesLeft === 0) {
          this.ibcChangePlanned = true;
          const n = plan.lastCycleBottles;
          if (n > 0) {
            this.lastCycleN = n;
            this.emit('lastCycle', { bottles: n });
            this.queueStop({ state: 'CHANGEOVER', reason: 'IBC_CHANGE', durS: val('lastCycleSetupS'), label: `Last cycle: ${n} bottle${n > 1 ? 's' : ''} left in the IBC. Switch ${nozzlesOffLabel(n, this.recipe.nozzles)} OFF on the HMI`, planned: true });
          } else {
            this.queueStop({ state: 'CHANGEOVER', reason: 'IBC_CHANGE', durS: val('plannedIbcChangeS'), label: 'Planned IBC change (level sensor)', planned: true, ibcChange: true, onEnd: this.refillIbc });
          }
        }
      }
    }
  }

  rollShift() {
    this.shiftHistory.push(this.shiftSummary());
    if (this.shiftHistory.length > 30) this.shiftHistory.shift();
    this.shiftNo += 1;
    this.shiftStartT = this.t;
    this.newShiftCounters();
    this.emit('shiftRolled', { shiftNo: this.shiftNo });
  }

  /** Change product: takes effect from the next row (operator choice on the Products page, no drain). */
  setRecipe(recipe) {
    this.recipe = recipe;
  }

  /**
   * Planned product change (day plan or demo): a PLANNED CHANGEOVER stop of `drainS` (drain + rinse, 1 h site data),
   * then the line restarts on `recipe` with a fresh full IBC of that product (1000 L, assumption).
   * KPIs: the drain counts like every other planned stop of this simulator (planned: true): its time stays in the
   * planned time (c.plannedS), is recorded under downtime.CHANGEOVER and lowers availability; `planned` only marks
   * the stop record as expected (not a fault). Returns false when a product change is already queued or running.
   * @param {object} recipe recipeOf(product)
   * @param {number} [drainS]
   * @param {string|null} [productId] reported back in the `productChanged` event
   */
  startProductChange(recipe, drainS = val('productDrainS'), productId = null) {
    if (this.productChange) return false;
    this.productChange = { recipe, productId, drainS };
    // the new product comes in its own IBC: the IBC change planned for the old product is dropped
    this.stopQueue = this.stopQueue.filter((s) => s.reason !== 'IBC_CHANGE');
    this.lastCycleN = 0;
    this.queueStop({
      state: 'CHANGEOVER', reason: 'CHANGEOVER', durS: drainS, planned: true, productChange: true,
      label: `Drain and rinse between products (${fmtDur(drainS)}), then ${recipe.name}`,
      onEnd: this.endProductChange,
    });
    if (!this.stop) this.beginStop(); // starts now (same as the next tick would), so the next LineState shows it
    this.emit('productChangeStarted', { from: this.recipe.name, to: recipe.name, productId, drainS });
    return true;
  }

  endProductChange() {
    const pc = this.productChange;
    this.productChange = null;
    if (!pc) return;
    this.recipe = pc.recipe;
    this.ibcLitres = val('ibcLitres'); // full IBC of the new product (assumption)
    this.ibcChangePlanned = false;
    this.lastCycleN = 0;
    const [lo, hi] = DISTURBANCE.newIbcDeltaC;
    this.tempC = val('ambientC') + this.rngT.uniform(lo, hi);
    this.c.productChanges += 1;
    this.startCycle(); // the row in progress was drained with the machine: start a fresh one
    this.emit('productChanged', { recipe: pc.recipe.name, productId: pc.productId });
  }

  /** Drain between products: queued / running, or null. */
  changeoverInfo() {
    const pc = this.productChange;
    if (!pc) return null;
    const active = !!this.stop?.productChange;
    return { active, nextProduct: pc.recipe.name, leftMin: Math.ceil((active ? Math.max(0, this.stop.left) : pc.drainS) / 60) };
  }

  get src() {
    return this.toBe ? 'sim' : 'sim-asis';
  }

  // commands
  command(cmd, arg) {
    switch (cmd) {
      case 'PAUSE':
        this.paused = true;
        return 'paused';
      case 'RESUME':
        this.paused = false;
        return 'resumed';
      case 'RESET':
        this.reset(Date.now());
        return 'reset';
      case 'INJECT_FAULT':
        return this.inject(arg);
      case 'SET_MODE':
        return this.setMode(arg);
      case 'RUN_SCENARIO':
        return this.runScenario(arg);
      case 'STOP_SCENARIO':
        this.scenario = null;
        return 'scenario cleared';
      default:
        throw new Error(`unknown sim command ${cmd}`);
    }
  }

  // mode and scenarios
  /** SET_MODE AS_IS | TO_BE: new line in that mode, any scenario cleared. */
  setMode(arg) {
    if (arg !== 'AS_IS' && arg !== 'TO_BE') throw new Error('SET_MODE arg must be AS_IS | TO_BE');
    this.mode = arg;
    this.reset(Date.now());
    return `mode ${arg}`;
  }

  /** RUN_SCENARIO IBC_END | BOTTLE6: reset to the start state of the case and run it in the current mode. */
  runScenario(id) {
    if (!SIM_SCENARIOS.includes(id)) throw new Error(`RUN_SCENARIO arg must be ${SIM_SCENARIOS.join(' | ')}`);
    this.reset(Date.now());
    if (id === 'IBC_END') {
      // under 10 %: the dead volume + N full rows + the short row (+ 0.2 L margin so the rounding keeps the same count)
      const r = this.recipe;
      const short = Math.min(val('scenarioLastRowBottles'), r.nozzles - 1);
      const bottles = val('scenarioFullRows') * r.nozzles + short;
      this.ibcLitres = Math.round((val('ibcDeadLitres') + (bottles * r.bottleMl) / 1000 + 0.2) * 100) / 100;
    } else {
      this.forceHeld = 1; // the row after the one running now
    }
    // BOTTLE6_INTIME is case 2 with a fast operator (the scenario id stays BOTTLE6)
    const sid = id === 'BOTTLE6_INTIME' ? 'BOTTLE6' : id;
    const steps = SCENARIOS[sid].steps[this.mode];
    this.scenario = { id: sid, mode: this.mode, steps, i: 0, stepT: this.t, f: new Set(), result: null, reactionS: val(id === 'BOTTLE6_INTIME' ? 'reactionInTimeS' : 'reactionTypicalS') };
    return `scenario ${id} started in ${this.mode}`;
  }

  /** Move to the next step when its engine event / state has happened and the current one was on screen long enough. */
  scenarioStep() {
    const sc = this.scenario;
    if (sc.i >= sc.steps.length - 1) return;
    const cy = this.cycle;
    // state-based flags (events are added by emit)
    if (this.stop?.ibcChange) sc.f.add('ibcStop');
    if (this.stop?.reason === 'BOTTLE6_MISSING') sc.f.add(this.stop.restart ? 'restart' : 'opStop');
    if (this.stop?.reason === 'CLEANING') sc.f.add('cleaning');
    if (cy.lastCycle && !this.stop && cy.phase >= 1) sc.f.add('lastRow');
    if (cy.held && !this.stop && cy.phase >= 1) sc.f.add('spillFill');
    if (cy.held && !this.toBe) sc.f.add('held');
    const next = sc.steps[sc.i + 1];
    const flag = next === 'DONE' ? DONE_FLAG[sc.id][sc.mode] : STEP_FLAG[next];
    if (!sc.f.has(flag) || this.t - sc.stepT < val('scenarioStepMinS')) return;
    sc.i += 1;
    sc.stepT = this.t;
  }

  /** LineState `scenario` block. */
  scenarioInfo() {
    const sc = this.scenario;
    if (!sc) return null;
    const step = sc.steps[sc.i];
    const def = SCENARIOS[sc.id];
    return { id: sc.id, mode: sc.mode, step, title: def.title, note: def.notes[sc.mode][step], done: step === 'DONE', result: sc.result ?? null };
  }

  inject(kind) {
    switch (kind) {
      case 'BOTTLE6_HELD':
        this.forceHeld = 3;
        return this.toBe ? 'entry verrin holds bottle 6 for 3 rows: the sensor raises the alarm each time' : 'entry verrin holds bottle 6 for 3 rows';
      case 'IBC_EMPTY':
        this.ibcLitres = Math.min(this.ibcLitres, 22);
        this.ibcChangePlanned = false;
        return 'IBC level set to ~22 L';
      case 'NO_BOTTLES':
        this.queueStop({ state: 'IDLE', reason: 'NO_BOTTLES', durS: 120, label: 'No bottles at infeed (scenario)', planned: false });
        return 'no bottles for 2 min';
      case 'CLEANING':
        this.queueStop({ state: 'CLEANING', reason: 'CLEANING', durS: val('cleaningScenarioS'), label: 'Cleaning stop (scenario)', planned: true });
        return 'cleaning stop queued';
      case 'PRODUCT_CHANGE':
        // needs the day plan (which product comes next): handled by SimRunner, which calls startProductChange()
        throw new Error('PRODUCT_CHANGE needs the day plan (send it to the dashboard backend)');
      default:
        throw new Error('INJECT_FAULT arg must be BOTTLE6_HELD | IBC_EMPTY | NO_BOTTLES | CLEANING | PRODUCT_CHANGE');
    }
  }

  emit(type, payload) {
    this.scenario?.f.add(type); // events are the scenario's sticky flags
    this.events.push({ type, payload });
    if (this.events.length > 2000) this.events.shift();
  }

  drain() {
    const e = this.events;
    this.events = [];
    return e;
  }

  // outputs (contract shapes)
  kpi() {
    return lineKpi(this.c, Math.min(600, this.t - this.shiftStartT), this.recipe.cycleS);
  }

  /** Sensor picture of the current row (same rules as the Unity twin). */
  sensors() {
    const cy = this.cycle;
    const running = !this.stop && !this.paused;
    const s = { entry: false, exit: false, entryCount: 0, syncFitted: this.toBe, sync: false, syncFault: false };
    const stoppers = { input: true, middle: true, output: true };
    if (!running) {
      s.entry = this.stop?.reason !== 'NO_BOTTLES';
      return { s, stoppers };
    }
    const f = 1 - cy.left / cy.durs[cy.phase];
    const rowMax = Math.min(cy.rowBottles, cy.held ? 5 : 6);
    // last cycle: slot 6 is empty on purpose and the row closes on the bottles counted
    const syncCheck = this.toBe && !cy.lastCycle;
    if (cy.phase === 0) {
      const fi = Math.min(1, cy.elapsed / cy.idx);
      const cnt = Math.min(rowMax, Math.floor(fi * 7));
      s.entryCount = cnt;
      s.entry = cnt < rowMax && (fi * 7) % 1 < 0.6;
      s.exit = fi >= 0.8;
      let close = cnt >= rowMax;
      if (cy.lastCycle) close = cnt >= rowMax && fi >= 0.93;
      else if (syncCheck) {
        s.sync = cnt >= 6;
        s.syncFault = cy.alarmed && cy.held;
      }
      stoppers.input = close;
      stoppers.middle = close;
      stoppers.output = cnt >= 1;
    } else if (cy.phase === 3) {
      s.entry = true;
      s.exit = f < 0.5;
      s.sync = syncCheck && f < 0.15;
      stoppers.output = false;
    } else {
      s.entryCount = rowMax;
      s.entry = true;
      s.exit = true;
      s.sync = syncCheck;
    }
    return { s, stoppers };
  }

  lineState() {
    const cy = this.cycle;
    const r = this.recipe;
    const running = !this.stop && !this.paused;
    const phase = PHASES[cy.phase] ?? 'RELEASING';
    const f = 1 - cy.left / cy.durs[cy.phase];
    const phaseFrac = f;
    const fillFrac = cy.phase === 1 ? f * (r.fillSlowPct / 100) : cy.phase === 2 ? r.fillSlowPct / 100 + f * (1 - r.fillSlowPct / 100) : cy.phase === 3 ? 1 : 0;
    const state = this.paused ? 'IDLE' : this.stop ? this.stop.state : 'RUNNING';
    const { s: sensors, stoppers } = this.sensors();
    const ibcPct = (this.ibcLitres / val('ibcLitres')) * 100;
    const runShare = Math.max(0.3, this.c.plannedS > 600 ? this.c.runS / this.c.plannedS : 1);
    // only FlowGuard knows the level (sensor); baseline: unknown
    const minutesToEmpty = this.toBe ? Math.round((((this.ibcLitres / r.litresPerBatch) * r.cycleS) / 60 / runShare) * 10) / 10 : null;
    const cycleS = cy.durs[0] + cy.durs[1] + cy.durs[2] + cy.durs[3];
    return {
      ts: this.ts,
      src: this.src,
      mode: this.mode,
      recipe: r.name,
      state,
      stopReason: this.stop ? this.stop.reason : undefined,
      stopLabel: this.stop ? this.stop.label : undefined,
      stopRemainingS: this.stop ? Math.max(0, Math.round(this.stop.left)) : undefined,
      phase: running ? phase : 'INDEXING',
      phaseProgress: Math.round(Math.min(1, cy.elapsed / cycleS) * 1000) / 1000,
      phaseFrac: Math.round(Math.max(0, Math.min(1, phaseFrac)) * 1000) / 1000,
      pumpSpeed: r.pumpSpeed,
      pumpSlowSpeed: r.pumpSlowSpeed,
      fillSlowPct: r.fillSlowPct,
      bottleMl: r.bottleMl,
      nozzles: r.setpoints.map((sp, i) => {
        // last cycle: the nozzles past the short row are OFF on the HMI and have no bottle under them
        const inRow = i < cy.rowBottles;
        const on = i < r.nozzles && inRow;
        const held = i === 5 && cy.held;
        const spill = running && held && cy.phase >= 1 && cy.phase <= 2;
        return {
          id: i + 1,
          on,
          setpointMl: sp,
          fillPct: !on || !running ? 0 : Math.round(fillFrac * (cy.underfilled ? 0.6 : 1) * 1000) / 10,
          offsetMm: 0,
          spill,
          bottle: inRow && !held,
        };
      }),
      bottle6: this.bottle6Info(),
      scenario: this.scenarioInfo(),
      lastCycle: this.lastCycleInfo(),
      changeover: this.changeoverInfo(),
      stoppers,
      sensors,
      counters: { input: sensors.entryCount, output: this.c.good, shift: this.hmiTotal, total: this.hmiTotal, spillsShift: this.c.spills, productLostMlShift: Math.round(this.c.lostMl), syncBlocksShift: this.c.syncBlocks },
      ibc: { levelPct: Math.round(ibcPct * 10) / 10, litres: Math.round(this.ibcLitres * 10) / 10, minutesToEmpty, ...this.ibcExtras() },
      kpi: this.kpi(),
      consumption: { energyWh: Math.round(this.c.energyWh), productLitres: Math.round(this.c.litres * 10) / 10, ibcChanges: this.c.ibcChanges, lastCycles: this.c.lastCycles },
      sim: { paused: this.paused, shiftNo: this.shiftNo, shiftElapsedS: Math.round(this.t - this.shiftStartT), seed: this.seed, batchId: this.batchId },
    };
  }

  /** FlowGuard only (added sensor at the 6th position): bottle seen for this row? late? alarm active? baseline: null. */
  bottle6Info() {
    if (!this.toBe) return null;
    const cy = this.cycle;
    const arrived = cy.lastCycle || cy.phase > 0 || cy.elapsed >= cy.idx;
    return { expected: 6, detected: arrived && !cy.held, lateS: Math.round(cy.lateS * 10) / 10, alarm: cy.alarmed && cy.held };
  }

  /** FlowGuard: the short last row, planned (waiting for the operator) or running. baseline: nobody knows → null. */
  lastCycleInfo() {
    if (!this.toBe) return null;
    const cy = this.cycle;
    const nozzles = this.recipe.nozzles;
    if (cy.lastCycle) return { planned: true, active: true, alert: true, rowsLeft: 0, bottles: cy.rowBottles, nozzles, offLabel: nozzlesOffLabel(cy.rowBottles, nozzles) };
    if (this.lastCycleN > 0) return { planned: true, active: false, alert: true, rowsLeft: 0, bottles: this.lastCycleN, nozzles, offLabel: nozzlesOffLabel(this.lastCycleN, nozzles) };
    // early alert: the rows before the short one are still running
    const early = finalCycleAlert(this.plan(), nozzles);
    if (early) return { planned: false, active: false, alert: true, ...early };
    return { planned: false, active: false, alert: false, rowsLeft: 0, bottles: 0, nozzles, offLabel: '' };
  }

  /** IBC figures only the FlowGuard sensors know: rows left, short last row, product temperature (measured only). */
  ibcExtras() {
    if (!this.toBe) return { tempC: null, remainingL: null, usableL: null, fillableBottles: null, fullCyclesLeft: null, lastCycleBottles: null, activeNozzles: null, leftoverL: null };
    const p = this.plan();
    return { tempC: r1(this.tempC), remainingL: p.remainingL, usableL: p.usableL, fillableBottles: p.fillableBottles, fullCyclesLeft: p.fullCyclesLeft, lastCycleBottles: p.lastCycleBottles, activeNozzles: p.nActive, leftoverL: p.leftoverL };
  }

  /** FlowGuard sensor telemetry (FlowGuard only: the baseline line has no sensors). Same shape the ESP32 will send. */
  pods() {
    if (!this.toBe) return [];
    const ts = this.ts;
    const n = this.rngNz;
    const { s } = this.sensors();
    const levelPct = (this.ibcLitres / val('ibcLitres')) * 100;
    const mk = (podId, values, unit) => ({ ts, src: 'sim', podId, values, unit, rssi: Math.round(-58 + n.normal(0, 3)) });
    return [
      mk('sync-bottle6', { present: s.sync ? 1 : 0, blocked: s.syncFault ? 1 : 0, fills: this.syncTotals.fills, missing: this.syncTotals.missing }, { present: 'bool', blocked: 'bool', fills: 'count', missing: 'count' }),
      // level + product temperature: one ESP32 on the IBC (ultrasonic sensor on the lid + DS18B20 probe in the product)
      mk('level-ibc', { distanceCm: r1(12 + (100 - levelPct) * 1.0), levelPct: r1(levelPct), litres: r1(this.ibcLitres), tempC: r1(this.tempC + this.rngT.normal(0, 0.08)) }, { distanceCm: 'cm', levelPct: '%', litres: 'L', tempC: '°C' }),
    ];
  }

  shiftSummary() {
    const c = this.c;
    return {
      shiftNo: this.shiftNo,
      mode: this.mode,
      startTs: new Date(this.startMs + this.shiftStartT * 1000).toISOString(),
      elapsedS: Math.round(c.plannedS),
      runS: Math.round(c.runS),
      downtimeS: Math.round(c.plannedS - c.runS),
      downtimeByReason: Object.fromEntries(Object.entries(c.downtime).map(([k2, v]) => [k2, Math.round(v)])),
      batches: c.batches,
      bottles: c.bottles,
      good: c.good,
      spills: c.spills,
      syncBlocks: c.syncBlocks,
      underfills: c.underfills,
      ibcChanges: c.ibcChanges,
      dryRuns: c.dryRuns,
      lastCycles: c.lastCycles,
      ibcLeftoverL: r1(c.ibcLeftoverL),
      productChanges: c.productChanges,
      litres: Math.round(c.litres),
      lostLitres: Math.round(c.lostMl / 100) / 10,
      lostMl: Math.round(c.lostMl),
      energyWh: Math.round(c.energyWh),
      kpi: this.kpi(),
      stops: c.stops.slice(-60),
    };
  }
}

const r1 = (x) => Math.round(x * 10) / 10;
const fmtDur = (s) => (s % 3600 === 0 ? `${s / 3600} h` : `${Math.round(s / 60)} min`);

export const SIM_SHIFT_S = SHIFT_S;
export const SIM_ASSUMPTIONS = { DISTURBANCE };
