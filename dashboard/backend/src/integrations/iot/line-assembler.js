// SOURCE=mqtt (prototype connected, no simulator): assembles a FlowGuard LineState (src "pod", derived: true)
// from the only live signals, once per second:
//   sync-bottle6 → fills (each confirmed fill = one row of `nozzles` bottles), bottle 6 present / blocked
//   level-ibc    → litres, %, minutes to empty from the level trend, product temperature (tempC),
//                  rows left and the short last row (domain/ibc-plan.js)
// Everything else (recipe, setpoints, pump speeds) is the owner's configuration, not measured.
// Running = a fill was confirmed in the last 2 cycles; stopped otherwise (reason from the last stop record).
import { val } from '../../domain/line-profile.js';
import { availabilityPct } from '../../domain/kpi.js';
import { ibcPlan, nozzlesOffLabel, finalCycleAlert } from '../../domain/ibc-plan.js';

const WINDOW_MS = 600000; // 10 min for the IBC trend

export class LineAssembler {
  /**
   * @param {import('./pod-registry.js').PodRegistry} pods
   * @param {() => object|undefined} lastStopReason newest StopReason
   * @param {() => {name:string, nozzles:number, cycleS:number, setpoints:number[], pumpSpeed:number, pumpSlowSpeed:number, fillSlowPct:number}} [recipe]
   */
  constructor(pods, lastStopReason, recipe) {
    this.pods = pods;
    this.lastStopReason = lastStopReason;
    this.recipe = recipe ?? (() => ({ name: val('recipe'), nozzles: val('nozzles'), cycleS: val('cycleS'), setpoints: val('setpoints'), pumpSpeed: val('pumpSpeed'), pumpSlowSpeed: val('pumpSlowSpeed'), fillSlowPct: val('fillSlowPct') }));
    const now = Date.now();
    this.a = { startMs: now, runMs: 0, lastMs: now, firstFills: null, lastFills: null, lastFillMs: 0, firstMissing: null, levels: [] };
  }

  /** @returns {import('../../domain/contract.js').LineState} */
  assemble(now = Date.now()) {
    const a = this.a;
    const r = this.recipe();
    const sync = this.pods.values('sync-bottle6');
    const fills = typeof sync?.fills === 'number' ? sync.fills : null;
    if (fills !== null) {
      if (a.firstFills === null || fills < a.firstFills) a.firstFills = fills;
      if (a.lastFills !== null && fills > a.lastFills) a.lastFillMs = now;
      a.lastFills = fills;
      if (a.firstMissing === null || sync.missing < a.firstMissing) a.firstMissing = sync.missing ?? 0;
    }
    const running = now - a.lastFillMs < 2 * r.cycleS * 1000;
    if (running) a.runMs += now - a.lastMs;
    a.lastMs = now;
    const batches = fills !== null ? fills - a.firstFills : 0;
    const out = batches * r.nozzles;

    const lvl = this.pods.values('level-ibc');
    if (lvl?.litres != null) a.levels.push([now, lvl.litres]);
    a.levels = a.levels.filter(([t]) => t > now - WINDOW_MS);
    let mte = null;
    if (a.levels.length > 5) {
      const dL = a.levels[0][1] - a.levels.at(-1)[1];
      const dtMin = (a.levels.at(-1)[0] - a.levels[0][0]) / 60000;
      if (dL > 0.5 && dtMin > 0) mte = Math.round((a.levels.at(-1)[1] / (dL / dtMin)) * 10) / 10;
    }
    // short last row: from the litres the level sensor reports (the operator acts on the HMI)
    const bottleMl = r.bottleMl ?? val('bottleMl');
    const plan = lvl?.litres != null ? ibcPlan({ litres: lvl.litres, bottleMl, nozzles: r.nozzles }) : null;
    const lcN = plan && plan.fullCyclesLeft === 0 ? plan.lastCycleBottles : 0;
    const early = finalCycleAlert(plan, r.nozzles);
    const lastCycle = early
      ? { planned: false, active: false, alert: true, ...early }
      : { planned: lcN > 0, active: false, alert: lcN > 0, rowsLeft: 0, bottles: lcN, nozzles: r.nozzles, offLabel: lcN > 0 ? nozzlesOffLabel(lcN, r.nozzles) : '' };
    const lastReason = this.lastStopReason();
    const avail = availabilityPct(a.runMs / 1000, (now - a.startMs) / 1000, 0);
    return {
      ts: new Date(now).toISOString(),
      src: 'pod',
      mode: 'TO_BE',
      recipe: r.name,
      state: running ? 'RUNNING' : lastReason && now - Date.parse(lastReason.ts) < 15 * 60000 ? 'STOPPED' : 'IDLE',
      stopReason: running ? undefined : lastReason?.reason,
      phase: running ? 'FILL_FAST' : 'INDEXING',
      phaseProgress: 0,
      pumpSpeed: r.pumpSpeed,
      pumpSlowSpeed: r.pumpSlowSpeed,
      fillSlowPct: r.fillSlowPct,
      nozzles: (r.setpoints || []).map((s, i) => ({ id: i + 1, on: i < r.nozzles, setpointMl: s, fillPct: 0, offsetMm: 0, spill: false, bottle: !(i === 5 && sync?.blocked === 1) })),
      stoppers: { input: true, middle: true, output: true },
      sensors: { entry: false, exit: false, entryCount: 0, syncFitted: true, sync: sync?.present === 1, syncFault: sync?.blocked === 1 },
      counters: { input: 0, output: out, shift: val('hmiCounterStart'), total: val('hmiCounterStart'), spillsShift: 0, syncBlocksShift: fills !== null ? (sync.missing ?? 0) - a.firstMissing : 0 },
      ibc: {
        levelPct: lvl?.levelPct ?? 0, litres: lvl?.litres ?? 0, minutesToEmpty: mte,
        tempC: typeof lvl?.tempC === 'number' ? lvl.tempC : null, // measured only: no range, no alarm
        remainingL: plan ? plan.remainingL : null, usableL: plan ? plan.usableL : null, fillableBottles: plan ? plan.fillableBottles : null,
        fullCyclesLeft: plan ? plan.fullCyclesLeft : null, lastCycleBottles: plan ? plan.lastCycleBottles : null, activeNozzles: plan ? plan.nActive : null, leftoverL: plan ? plan.leftoverL : null,
      },
      bottle6: sync ? { expected: 6, detected: sync.present === 1, lateS: 0, alarm: sync.blocked === 1 } : null,
      scenario: null,
      lastCycle,
      // real sensors: the drain between products is not simulated; the day plan (GET /api/schedule) shows it
      changeover: null,
      bottleMl,
      kpi: { availability: Math.round(avail * 10) / 10, performance: 100, quality: 100, oee: Math.round(avail * 10) / 10, bottlesPerHour: 0, energyWhPerBottle: 0 },
      derived: true,
    };
  }
}
