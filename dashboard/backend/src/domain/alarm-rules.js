// Alarm rules: turn LineState + FlowGuard sensor values into alarm conditions (no I/O).
// Each condition says, for one alarm code, whether to raise, whether it may clear (hysteresis), and what the
// alert would say. services/alert-service.js applies them through the ISA-18.2 lifecycle.
//
// FlowGuard detects and alarms, it never blocks the machine.
//   line.bottle6.alarm → BOTTLE6_MISSING (CRITICAL; the operator stops the machine by hand and places bottle 6)
//   level-ibc → IBC_LOW (< 10 %), IBC_EMPTY, IBC_LAST_CYCLE (short last row: switch the unused nozzles OFF on the HMI)
//   SENSOR_OFFLINE_SYNC / SENSOR_OFFLINE_LEVEL when a FlowGuard sensor stops reporting.
// baseline has no FlowGuard sensors: no BOTTLE6_MISSING, IBC_LOW or IBC_LAST_CYCLE (the dashboard is "blind").
// The product temperature is measured and published, but raises no alert. Messages: one sentence what happened,
// one what to do.
import { round } from '../shared/time.js';
import { val } from './line-profile.js';
import { finalCycleMessage } from './ibc-plan.js';

export const PREDICTIVE_CODES = Object.freeze(['IBC_LOW', 'SENSOR_OFFLINE']);

export const THRESHOLDS = Object.freeze({
  ibcLowPct: 10, //as 15; never 20)
  ibcLowClearPct: 20,
  ibcEmptyPct: 0.6,
  ibcEmptyClearPct: 50,
  ibcDryLitres: 1, // FlowGuard: below this the transfer pump sucks air
  bottle6TolS: val('bottle6TolS'), // assumption: held bottle 6 → alarm this many seconds after the verrin closes
});

// sensor id → [alarm code, operator message]
export const SENSOR_OFFLINE = Object.freeze({
  'sync-bottle6': ['SENSOR_OFFLINE_SYNC', 'Bottle 6 sensor stopped reporting. Check its power and Wi-Fi.'],
  'level-ibc': ['SENSOR_OFFLINE_LEVEL', 'IBC level sensor stopped reporting. Check its power and Wi-Fi.'],
});

/**
 * @typedef {object} AlarmCondition
 * @property {string} code
 * @property {boolean} raise
 * @property {boolean} clear
 * @property {import('./alarm-lifecycle.js').AlertSpec|null} spec
 * @property {boolean} enabled      false = muted (an open alert is cleared)
 * @property {boolean} [event]      every raise is a new occurrence (needs a new ack)
 * @property {boolean} [quietUpdate] message changes alone do not republish
 */

/**
 * Evaluate every rule once.
 * @param {object} input
 * @param {import('./contract.js').LineState} input.line
 * @param {(podId: string) => Record<string, number>|undefined} input.podValues latest values per sensor
 * @param {(podId: string) => boolean} [input.podFresh] sensor reported recently
 * @param {import('./contract.js').Batch|undefined} [input.lastBatch] unused since (no spill alert)
 * @param {number|null} input.lastBatchId passed through unchanged
 * @returns {{ conditions: AlarmCondition[], lastBatchId: number|null }}
 */
export function evaluateAlarmRules({ line, podValues, podFresh = () => true, lastBatchId = null }) {
  const out = [];
  const ts = line.ts;
  const cond = (code, raise, clear, spec, enabled, event = false, quietUpdate = false) => out.push({ code, raise, clear, spec, enabled, event, quietUpdate });

  // IBC (level sensor)
  const asIs = line.mode === 'AS_IS'; // no FlowGuard sensors
  const lvl = podValues('level-ibc');
  const level = lvl?.levelPct ?? line.ibc?.levelPct;
  const mte = line.ibc?.minutesToEmpty;
  if (typeof level === 'number') {
    cond('IBC_LOW', !asIs && level < THRESHOLDS.ibcLowPct, asIs || level > THRESHOLDS.ibcLowClearPct, {
      ts, severity: 'WARNING', asset: 'ibc',
      message: `IBC almost empty (${level.toFixed(0)} %${mte != null ? `, about ${Math.round(mte)} min left` : ''}). Bring the next IBC to the line.`,
      value: round(level, 1), threshold: THRESHOLDS.ibcLowPct,
    }, !asIs);
    // FlowGuard (last-cycle plan known): the IBC ends with the dead volume left on purpose (≈ 3 L, assumption), so "empty"
    // means below 1 L, when the pump really sucks air. baseline: the % threshold.
    const litres = line.ibc?.litres;
    const lowNow = line.lastCycle != null && typeof litres === 'number' ? litres < THRESHOLDS.ibcDryLitres : level < THRESHOLDS.ibcEmptyPct;
    const dry = lowNow || (line.state === 'FAULT' && line.stopReason === 'IBC_CHANGE');
    cond('IBC_EMPTY', !asIs && dry, asIs || level > THRESHOLDS.ibcEmptyClearPct, {
      ts, severity: 'CRITICAL', asset: 'ibc',
      message: 'IBC is empty and the pump is running dry. Stop filling and change the IBC.', value: round(level, 1), threshold: THRESHOLDS.ibcEmptyPct,
    }, !asIs);
  }

  // last cycle: less than one full row left → fill only the bottles the product allows
  const lc = line.lastCycle;
  // FlowGuard early alert: raised while the rows before the short one are still running (R_complete <= finalAlertRows)
  const lcOn = !asIs && !!lc && (lc.alert ?? (lc.planned && lc.bottles > 0));
  cond('IBC_LAST_CYCLE', lcOn, !lcOn, lcOn ? {
    ts, severity: 'WARNING', asset: 'ibc',
    message: finalCycleMessage({ rowsLeft: lc.rowsLeft ?? 0, bottles: lc.bottles, offLabel: lc.offLabel }),
    value: lc.bottles > 0 ? lc.bottles : lc.nozzles, threshold: lc.nozzles,
  } : null, true, false, true);

  // bottle 6 (FlowGuard sensor at the 6th position): one alert per missing bottle, cleared when the operator placed it
  const b6 = line.bottle6;
  const b6On = !asIs && !!b6 && b6.alarm === true;
  cond('BOTTLE6_MISSING', b6On, !b6On, b6On ? {
    ts, severity: 'CRITICAL', asset: 'sync-bottle6',
    message: 'Sixth bottle missing! Stop the filling machine manually, place bottle 6, then restart.',
    value: round(b6.lateS ?? 0, 1), threshold: THRESHOLDS.bottle6TolS,
  } : null, true, false, true);

  // sensors reporting (the real twin depends on them)
  for (const [id, [code, message]] of Object.entries(SENSOR_OFFLINE)) {
    if (podValues(id) === undefined) continue; // never seen: shown as "not connected", not as an alarm
    const fresh = podFresh(id);
    cond(code, !fresh, fresh, { ts, severity: 'WARNING', asset: id, message }, true);
  }

  return { conditions: out, lastBatchId };
}
