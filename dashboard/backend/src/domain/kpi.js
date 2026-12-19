// OEE-style KPIs for the filler. Pure functions; the expressions are kept exactly as calibrated
// (changing the order of float operations would move rounded results).
import { r1 } from '../shared/time.js';

export const NOMINAL_CYCLE_S = 18; // measured: 6 bottles per ≈ 18 s batch

/** Availability % = run time / planned time. `whenNoPlan` is returned before any planned time exists. */
export const availabilityPct = (runS, plannedS, whenNoPlan = 100) => (plannedS > 0 ? (runS / plannedS) * 100 : whenNoPlan);

/** Performance % = ideal time for the batches made / run time, capped at 100. 100 during the first 30 s of running. */
export const performancePct = (batches, runS, idealCycleS = NOMINAL_CYCLE_S) => (runS > 30 ? Math.min(100, ((batches * idealCycleS) / runS) * 100) : 100);

/** Quality % = good bottles / bottles (100 before the first bottle). */
export const qualityPct = (good, bottles) => (bottles > 0 ? (good / bottles) * 100 : 100);

/**
 * KPI block of a simulated LineState.
 * @param {{plannedS:number, runS:number, batches:number, bottles:number, good:number, energyWh:number, recentOut:[number, number][]}} c shift counters
 * @param {number} windowS seconds covered by `recentOut` (rolling bottles/h window)
 * @returns {import('./contract.js').Kpi}
 */
export function lineKpi(c, windowS, idealCycleS = NOMINAL_CYCLE_S) {
  const avail = availabilityPct(c.runS, c.plannedS);
  const perf = performancePct(c.batches, c.runS, idealCycleS);
  const qual = qualityPct(c.good, c.bottles);
  const recent = c.recentOut.reduce((s, [, n]) => s + n, 0);
  const bph = windowS > 60 ? (recent / windowS) * 3600 : 0;
  return {
    availability: r1(avail),
    performance: r1(perf),
    quality: r1(qual),
    oee: r1((avail * perf * qual) / 10000),
    bottlesPerHour: Math.round(bph),
    energyWhPerBottle: c.bottles ? Math.round((c.energyWh / c.bottles) * 100) / 100 : 0,
  };
}

/**
 * KPI block assembled from pods only (no gateway LineState): quality is unknown → 100 %.
 * @param {{runS:number, plannedS:number, bottlesOut:number, bottlesPerHour:number}} x
 * @returns {import('./contract.js').Kpi}
 */
export function podKpi({ runS, plannedS, bottlesOut, bottlesPerHour }) {
  const avail = availabilityPct(runS, plannedS, 0);
  const perf = performancePct(bottlesOut / 6, runS);
  return { availability: r1(avail), performance: r1(perf), quality: 100, oee: r1((avail * perf) / 100), bottlesPerHour: Math.round(bottlesPerHour), energyWhPerBottle: 0 };
}
