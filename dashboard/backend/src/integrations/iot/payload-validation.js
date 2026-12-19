// Validation of incoming contract payloads at the IoT / twin boundary.
// Checks only the fields the backend relies on. Unknown fields are ignored and passed through untouched
// (forward compatible); a payload missing or mistyping a required field is rejected.
import { MACHINE_STATES, LINE_MODES, SEVERITIES, STOP_REASONS } from '../../domain/contract.js';

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string' && x.length > 0;
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const isTs = (x) => isStr(x) && !Number.isNaN(Date.parse(x));

function check(rules) {
  const errors = rules.filter(([ok]) => !ok).map(([, msg]) => msg);
  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}

const envelope = (p) => [
  [isTs(p.ts), 'ts must be an ISO-8601 timestamp'],
  [isStr(p.src), 'src must be a non-empty string'],
];

/** @returns {{ok: boolean, errors: string[]}} */
export function validateLineState(p) {
  return check([
    ...envelope(p),
    [MACHINE_STATES.includes(p.state), `state must be one of ${MACHINE_STATES.join('|')}`],
    [p.mode === undefined || LINE_MODES.includes(p.mode), `mode must be one of ${LINE_MODES.join('|')}`],
    [Array.isArray(p.nozzles), 'nozzles must be an array'],
    [isObj(p.kpi), 'kpi must be an object'],
  ]);
}

export function validatePodTelemetry(p) {
  const values = p.values;
  return check([
    ...envelope(p),
    [isStr(p.podId), 'podId must be a non-empty string'],
    [isObj(values), 'values must be an object'],
    [!isObj(values) || Object.values(values).every(isNum), 'every values entry must be a finite number'],
  ]);
}

export function validateBatch(p) {
  return check([
    ...envelope(p),
    [isNum(p.batchId), 'batchId must be a number'],
    [Array.isArray(p.offsetsMm) && p.offsetsMm.every(isNum), 'offsetsMm must be an array of numbers'],
    [Array.isArray(p.spilledNozzles), 'spilledNozzles must be an array'],
    [typeof p.ok === 'boolean', 'ok must be a boolean'],
  ]);
}

export function validateStopReason(p) {
  return check([...envelope(p), [STOP_REASONS.includes(p.reason), `reason must be one of ${STOP_REASONS.join('|')}`]]);
}

export function validateAlert(p) {
  return check([
    ...envelope(p),
    [isStr(p.id), 'id must be a non-empty string'],
    [isStr(p.code), 'code must be a non-empty string'],
    [SEVERITIES.includes(p.severity), `severity must be one of ${SEVERITIES.join('|')}`],
    [typeof p.message === 'string', 'message must be a string'],
  ]);
}

export function validateSuggestion(p) {
  return check([...envelope(p), [isStr(p.id), 'id must be a non-empty string'], [typeof p.title === 'string', 'title must be a string']]);
}

const VALIDATORS = {
  lineState: validateLineState,
  podTelemetry: validatePodTelemetry,
  batch: validateBatch,
  stopReason: validateStopReason,
  alert: validateAlert,
  suggestion: validateSuggestion,
};

/**
 * Validate a payload by message kind (see topics.js). Kinds without a validator pass.
 * @param {string} kind
 * @param {unknown} payload
 */
export function validatePayload(kind, payload) {
  if (!isObj(payload)) return { ok: false, errors: ['payload must be a JSON object'] };
  const v = VALIDATORS[kind];
  return v ? v(payload) : { ok: true, errors: [] };
}
