import type { MachineState, ProvTag, Severity } from '../api/contract';

export const fmt = (x: number | null | undefined, d = 0) =>
  x === null || x === undefined || Number.isNaN(x) ? '–' : x.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });

export const signed = (x: number, d = 1) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}`;

export const clock = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour12: false }) : '–');

export const duration = (s: number) => {
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${Math.round(s % 60)
    .toString()
    .padStart(2, '0')} s`;
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)
    .toString()
    .padStart(2, '0')} min`;
};

export const STATE_LABEL: Record<MachineState, string> = {
  RUNNING: 'Running',
  IDLE: 'Idle',
  STOPPED: 'Stopped',
  FAULT: 'Fault',
  CHANGEOVER: 'Changeover',
  CLEANING: 'Cleaning',
};

// HMI colour language: green running, red off/fault; amber for planned / non-fault stops.
export const stateTone = (s?: MachineState) =>
  s === 'RUNNING' ? 'run' : s === 'FAULT' ? 'fault' : s === 'CLEANING' || s === 'CHANGEOVER' ? 'warn' : 'idle';

export const SEVERITY_ORDER: Record<Severity, number> = { CRITICAL: 3, ALARM: 2, WARNING: 1, INFO: 0 };

export const REASON_LABEL: Record<string, string> = {
  IBC_CHANGE: 'IBC change',
  CLEANING: 'Cleaning',
  SPILL: 'Spill alarm',
  JAM: 'Jam',
  CHANGEOVER: 'Rail re-setup',
  PRODUCT_CHANGE: 'Drain between products',
  NO_BOTTLES: 'No bottles',
  BOTTLE6_MISSING: 'Sixth bottle missing',
  BREAK: 'Break',
  MAINTENANCE: 'Maintenance',
  OTHER: 'Other / near-miss',
};

export const PROV_TEXT: Record<ProvTag, string> = {
  measured: 'Measured on site',
  hmi: 'Read from the Delta HMI',
  site: 'From site data / reference baseline',
  assumption: 'Assumption, to be confirmed on site',
  derived: 'Derived from tagged inputs',
  sim: 'Computed by the FlowGuard simulator',
  pod: 'Measured by a FlowGuard IoT pod',
  live: 'Live data stream',
};

// FlowGuard sensors: the only live signals (pump, conveyor and air pressure are fixed settings).
export const POD_META: Record<string, { name: string; where: string; primary: string; unit: string; digits: number }> = {
  'sync-bottle6': { name: 'Bottle 6 sensor', where: 'Between the entry and exit cells, aimed at bottle 6', primary: 'present', unit: '(1 = bottle in place)', digits: 0 },
  'level-ibc': { name: 'IBC level sensor', where: 'Ultrasonic sensor on the IBC lid, temperature probe in the product', primary: 'levelPct', unit: '%', digits: 1 },
};
