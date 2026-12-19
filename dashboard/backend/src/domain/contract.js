// FlowGuard data contract (shared payload shapes of backend, frontend and twin).
// Topics, enums and JSDoc typedefs shared by every layer of the backend. Pure data, no I/O.

export const TOPICS = Object.freeze({
  lineState: 'flowguard/line/state',
  podTelemetry: (podId) => `flowguard/pod/${podId}/telemetry`,
  batch: 'flowguard/batch/complete',
  alert: 'flowguard/alert',
  suggestion: 'flowguard/advice/suggestion',
  stopReason: 'flowguard/operator/stop-reason',
  simCmd: 'flowguard/sim/cmd',
  // twin → dashboard every 2 s: { ts, src: 'twin', mode: 'AS_IS'|'TO_BE', runMode: 'SHADOW'|'STANDALONE' }
  twinHeartbeat: 'flowguard/twin/heartbeat',
});

/** Backend-only envelopes on the WebSocket (not MQTT contract topics). */
export const META_TOPICS = Object.freeze({
  hello: 'flowguard/meta/hello',
  reset: 'flowguard/meta/reset',
  error: 'flowguard/meta/error',
});

// FlowGuard sensors: the only live signals (the PLC / HMI cannot be read). Pump, conveyor and air
// pressure are fixed machine settings, not linked.
export const POD_IDS = Object.freeze(['sync-bottle6', 'level-ibc']);

export const STOP_REASONS = Object.freeze(['IBC_CHANGE', 'CLEANING', 'SPILL', 'JAM', 'CHANGEOVER', 'NO_BOTTLES', 'BREAK', 'MAINTENANCE', 'BOTTLE6_MISSING', 'OTHER']);
export const MACHINE_STATES = Object.freeze(['RUNNING', 'IDLE', 'STOPPED', 'FAULT', 'CHANGEOVER', 'CLEANING']);
export const LINE_MODES = Object.freeze(['AS_IS', 'TO_BE']);
export const PHASE_NAMES = Object.freeze(['LOADING', 'INDEXING', 'FILL_FAST', 'FILL_SLOW', 'RELEASING']);
export const SEVERITIES = Object.freeze(['INFO', 'WARNING', 'ALARM', 'CRITICAL']);
// sim = FlowGuard demo (until the prototype sends), pod = prototype / ESP32, sim-asis = baseline (offline calibration only, never on the dashboard), twin = Unity
export const SOURCES = Object.freeze(['sim', 'pod', 'sim-asis', 'twin']);
export const SIM_COMMANDS = Object.freeze(['INJECT_FAULT', 'SET_SPEED', 'RESET', 'PAUSE', 'RESUME', 'SET_MODE', 'RUN_SCENARIO', 'STOP_SCENARIO']);
//  scenarios: case 1 = end of the IBC, case 2 = sixth bottle
export const SIM_SCENARIOS = Object.freeze(['IBC_END', 'BOTTLE6', 'BOTTLE6_INTIME']);
// PRODUCT_CHANGE: start the 1 h drain now, then switch to the other product of the day plan
export const SIM_FAULTS = Object.freeze(['BOTTLE6_HELD', 'IBC_EMPTY', 'NO_BOTTLES', 'CLEANING', 'PRODUCT_CHANGE']);

/** Topic pattern for pod telemetry, as listed in GET /api/state `topics`. */
export const POD_TELEMETRY_PATTERN = 'flowguard/pod/{podId}/telemetry';

/**
 * @typedef {'RUNNING'|'IDLE'|'STOPPED'|'FAULT'|'CHANGEOVER'|'CLEANING'} MachineState
 * @typedef {'sim'|'pod'|'plc'|'twin'} Source
 *
 * @typedef {object} Nozzle
 * @property {1|2|3|4|5|6} id
 * @property {boolean} on
 * @property {number} setpointMl
 * @property {number} fillPct     0..100
 * @property {number} offsetMm
 * @property {boolean} spill
 *
 * @typedef {object} Kpi
 * @property {number} availability  %
 * @property {number} performance   %
 * @property {number} quality       %
 * @property {number} oee           %
 * @property {number} bottlesPerHour
 * @property {number} energyWhPerBottle
 *
 * @typedef {object} LineState
 * @property {string} ts            ISO-8601 UTC
 * @property {string} src
 * @property {'AS_IS'|'TO_BE'} mode
 * @property {string} recipe
 * @property {MachineState} state
 * @property {string} [stopReason]
 * @property {'LOADING'|'INDEXING'|'FILL_FAST'|'FILL_SLOW'|'RELEASING'} phase
 * @property {number} phaseProgress 0..1
 * @property {number} pumpSpeed
 * @property {number} pumpSlowSpeed
 * @property {number} fillSlowPct
 * @property {Nozzle[]} nozzles
 * @property {{input:boolean, middle:boolean, output:boolean}} stoppers
 * @property {{input:number, output:number, shift:number, total:number, spillsShift:number, productLostMlShift?:number}} counters
 * @property {{levelPct:number, litres:number, minutesToEmpty:number|null, tempC?:number|null,
 *   remainingL?:number|null, usableL?:number|null, fillableBottles?:number|null,
 *   fullCyclesLeft?:number|null, lastCycleBottles?:number|null, activeNozzles?:number|null, leftoverL?:number|null}} ibc
 *   tempC = product temperature (FlowGuard probe, measured only: no range, no alarm),
 *   remainingL = V_remaining, usableL = V_remaining - 3 L dead, fillableBottles = N_remaining,
 *   fullCyclesLeft = R_complete, lastCycleBottles = B_final, activeNozzles = N_active (FlowGuard only, null in baseline)
 * @property {{planned:boolean, active:boolean, alert?:boolean, rowsLeft?:number, bottles:number, nozzles:number, offLabel:string}|null} [lastCycle]
 *   alert = IBC_LAST_CYCLE is on (early: rowsLeft full rows still before the short row)
 *   FlowGuard: short last row of the IBC (planned = operator must switch nozzles OFF on the HMI, active = being filled)
 * @property {{active:boolean, nextProduct:string, leftMin:number}|null} [changeover]
 *   drain + rinse between the two products of the day (1 h, site data); active = the drain is running,
 *   false = queued behind another stop; null = no drain
 * @property {{expected:number, detected:boolean, lateS:number, alarm:boolean}|null} [bottle6]
 *   FlowGuard only (added sensor at the 6th position), null in baseline. alarm = BOTTLE6_MISSING active
 * @property {{id:'IBC_END'|'BOTTLE6', mode:'AS_IS'|'TO_BE', step:string, title:string, note:string, done:boolean, result:{spilledMl:number, cleaningS:number, stoppedInTime:boolean}|null}|null} [scenario]
 *   running  scenario (see the scenario steps in the engine), null = none
 * @property {Kpi} kpi
 *
 * @typedef {object} PodTelemetry
 * @property {string} ts
 * @property {string} src
 * @property {string} podId
 * @property {Record<string, number>} values
 * @property {Record<string, string>} unit
 * @property {number} [rssi]
 * @property {number} [battery]
 *
 * @typedef {object} Batch
 * @property {string} ts
 * @property {string} src
 * @property {number} batchId
 * @property {number} cycleS
 * @property {number[]} volumesMl
 * @property {number[]} offsetsMm
 * @property {number[]} spilledNozzles
 * @property {boolean} ok
 *
 * @typedef {object} Alert
 * @property {string} ts
 * @property {string} src
 * @property {string} id
 * @property {'INFO'|'WARNING'|'ALARM'|'CRITICAL'} severity
 * @property {string} code
 * @property {string} message
 * @property {string} asset
 * @property {number} [value]
 * @property {number} [threshold]
 * @property {boolean} acknowledged
 * Backend extensions (ISA-18.2 lifecycle): active, isaState, raisedTs, lastTs, clearedTs, ackTs, ackBy, count.
 *
 * @typedef {object} Suggestion
 * @property {string} ts
 * @property {'rules'} src
 * @property {string} id
 * @property {string} title
 * @property {string} detail
 * @property {string} action
 * @property {number} confidence 0..1
 * @property {{minutesSaved?:number, bottlesSaved?:number, dt?:number}} [impact]
 * @property {string[]} relatedAlerts
 *
 * @typedef {object} StopReason
 * @property {string} ts
 * @property {string} src
 * @property {'IBC_CHANGE'|'CLEANING'|'SPILL'|'JAM'|'CHANGEOVER'|'NO_BOTTLES'|'BREAK'|'MAINTENANCE'|'BOTTLE6_MISSING'|'OTHER'} reason
 * @property {string} [operator]
 *
 * @typedef {object} SimCommand
 * @property {'INJECT_FAULT'|'SET_SPEED'|'RESET'|'PAUSE'|'RESUME'|'SET_MODE'|'RUN_SCENARIO'|'STOP_SCENARIO'} cmd
 * @property {any} [arg]
 */

/** Pod id from a telemetry topic, or null. */
export function podIdFromTopic(topic) {
  const m = /^flowguard\/pod\/([^/]+)\/telemetry$/.exec(topic);
  return m ? m[1] : null;
}
