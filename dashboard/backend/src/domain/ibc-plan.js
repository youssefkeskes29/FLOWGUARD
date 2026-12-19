// Last cycle of an IBC (pure arithmetic, no I/O).
// A 1000 L IBC almost never holds a whole number of 6-bottle rows: STANDARD 650 ML gives 1533 bottles = 255 rows + 3.
// Running all nozzles on the last row under-fills every bottle and lets the pump suck air. FlowGuard knows the litres
// left (level sensor + fills counted) and tells the operator, one row ahead: "last cycle: N bottles, switch nozzles
// N+1..6 OFF on the HMI" (FILLING SETTING page, one ON/OFF switch per nozzle.
import { val } from './line-profile.js';

/**
 * @param {object} a
 * @param {number} a.litres     product in the IBC now
 * @param {number} a.bottleMl   bottle volume
 * @param {number} a.nozzles    nozzles used by the recipe (a full row)
 * @param {number} [a.deadL]    product the pump cannot pick up (assumption)
 * @returns {{ remainingL:number, usableL:number, fillableBottles:number, fullCyclesLeft:number, lastCycleBottles:number,
 *   nActive:number, nDeactivated:number, leftoverL:number }}
 *   Tank logic: h_liquid = H_tank - d_measured ; V_remaining = 1000 x h_liquid / H_tank (the level sensor gives it
 *   as `litres`) ; V_usable = V_remaining - V_dead (3 L, assumption) ; N_remaining = floor(V_usable x 1000 / V_bottle) ;
 *   R_complete = floor(N_remaining / 6) ; B_final = N_remaining mod 6 ; N_active = 6 if B_final = 0 else B_final ;
 *   N_deactivated = 6 - N_active.
 *   remainingL       = V_remaining
 *   usableL          = V_usable
 *   fillableBottles  = N_remaining
 *   fullCyclesLeft   = R_complete (full rows still possible)
 *   lastCycleBottles = B_final (bottles in the short row after them, 0 = none: change the IBC after the last full row)
 *   nActive / nDeactivated = nozzles ON / OFF on the HMI for the final cycle
 *   leftoverL        = product left in the IBC after the short row (dead volume included)
 */
export function ibcPlan({ litres, bottleMl, nozzles, deadL = val('ibcDeadLitres') }) {
  const usableL = Math.max(0, litres - deadL);
  const bottles = bottleMl > 0 ? Math.floor((usableL * 1000 + 1e-6) / bottleMl) : 0;
  const n = Math.max(1, nozzles);
  const fullCyclesLeft = Math.floor(bottles / n);
  const lastCycleBottles = bottles % n;
  const leftoverL = Math.max(0, litres - bottles * (bottleMl / 1000));
  const nActive = lastCycleBottles === 0 ? n : lastCycleBottles;
  return {
    remainingL: r1(Math.max(0, litres)), usableL: r1(usableL), fillableBottles: bottles, fullCyclesLeft, lastCycleBottles,
    nActive, nDeactivated: n - nActive, leftoverL: r1(leftoverL),
  };
}

/** "Nozzles 4–6" / "nozzle 6": the nozzles to switch OFF for a short row of n bottles. */
export function nozzlesOffLabel(n, nozzles = 6) {
  if (n >= nozzles) return '';
  return n + 1 === nozzles ? `nozzle ${nozzles}` : `nozzles ${n + 1}–${nozzles}`;
}

const r1 = (x) => Math.round(x * 10) / 10;

/**
 * Final-cycle early alert (FlowGuard): raised while the rows before the short one are still running, when
 * R_complete <= finalAlertRows (assumption). Returns null when there is nothing to announce.
 * bottles = B_final (0 = the last row is a full one).
 */
export function finalCycleAlert(plan, nozzles = 6, alertRows = val('finalAlertRows')) {
  if (!plan || plan.fullCyclesLeft > alertRows || (plan.fullCyclesLeft < 1 && plan.lastCycleBottles < 1)) return null;   // 0 full rows + a short row = the next row is the final one
  const b = plan.lastCycleBottles;
  return { rowsLeft: plan.fullCyclesLeft, bottles: b, nozzles, offLabel: b > 0 ? nozzlesOffLabel(b, nozzles) : '' };
}

/** Alert text (the twin writes the same sentence). */
export function finalCycleMessage({ rowsLeft, bottles, offLabel }) {
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (bottles <= 0) return `Last full row in ${plural(rowsLeft, 'row')}: prepare the next mixture or the tank refill.`;
  const head = rowsLeft > 0 ? `Final filling cycle after ${plural(rowsLeft, 'full row')}` : 'Final filling cycle is the next row';
  return `${head}: ${bottles} bottle${bottles === 1 ? '' : 's'} left for the last row. Keep ${plural(bottles, 'nozzle')} active, switch ${offLabel} OFF on the HMI before the final cycle, and prepare the next mixture.`;
}
