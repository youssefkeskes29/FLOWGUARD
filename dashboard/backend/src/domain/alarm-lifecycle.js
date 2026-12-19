// ISA-18.2-like alarm state machine (no I/O).
//
//   raise          ack                clear
//   ──────► ACTIVE_UNACK ──────► ACTIVE_ACK ──────► CLEARED
//               │ clear                ▲
//               ▼        ack           │ severity escalates / event repeats → back to ACTIVE_UNACK
//           RTN_UNACK ─────────► CLEARED
//
// Alerts are contract Alerts plus lifecycle fields (active, isaState, raisedTs, lastTs, clearedTs,
// ackTs, ackBy, count). The functions mutate the alert they are given (the same object is held by the
// alert store and republished) and report whether subscribers must be told.

export const ISA_STATES = Object.freeze(['ACTIVE_UNACK', 'ACTIVE_ACK', 'RTN_UNACK', 'CLEARED']);

const RANK = { INFO: 0, WARNING: 1, ALARM: 2, CRITICAL: 3 };
export const severityRank = (s) => RANK[s] ?? 0;

/**
 * @typedef {object} AlertSpec what a rule wants to say right now
 * @property {string} ts
 * @property {'INFO'|'WARNING'|'ALARM'|'CRITICAL'} severity
 * @property {string} asset
 * @property {string} message
 * @property {number} [value]
 * @property {number} [threshold]
 */

/** New active, unacknowledged alert instance. */
export function createAlert(code, id, spec) {
  return {
    ts: spec.ts, src: 'rules', id, severity: spec.severity, code,
    message: spec.message, asset: spec.asset, value: spec.value, threshold: spec.threshold,
    acknowledged: false, active: true, isaState: 'ACTIVE_UNACK', raisedTs: spec.ts, lastTs: spec.ts, count: 1,
  };
}

/**
 * Condition still holds: refresh value/message. Severity only escalates (and then needs a new ack);
 * an `event` alert (spills) counts repeats and needs a new ack each time.
 * @returns {boolean} true when subscribers must receive the updated alert
 */
export function updateActiveAlert(alert, spec, { event = false, quietUpdate = false } = {}) {
  const changed = alert.message !== spec.message;
  const sevUp = severityRank(spec.severity) > severityRank(alert.severity);
  alert.message = spec.message;
  alert.value = spec.value;
  alert.asset = spec.asset;
  alert.lastTs = spec.ts;
  if (sevUp) {
    alert.severity = spec.severity;
    alert.acknowledged = false;
    alert.isaState = 'ACTIVE_UNACK';
  }
  if (event) {
    alert.count = (alert.count || 1) + 1;
    alert.acknowledged = false;
    alert.isaState = 'ACTIVE_UNACK';
  }
  return sevUp || event || (changed && !quietUpdate);
}

/** Condition returned to normal. */
export function clearAlert(alert, ts) {
  alert.active = false;
  alert.clearedTs = ts;
  alert.isaState = alert.acknowledged ? 'CLEARED' : 'RTN_UNACK';
}

/**
 * Operator acknowledgement. Idempotent.
 * @returns {boolean} true when the alert changed (first ack)
 */
export function acknowledgeAlert(alert, by, ts) {
  if (alert.acknowledged) return false;
  alert.acknowledged = true;
  alert.ackTs = ts;
  alert.ackBy = by;
  alert.isaState = alert.active ? 'ACTIVE_ACK' : 'CLEARED';
  return true;
}
