// Small domain helpers shared by several views.
import type { Alert, IsaState, LineState } from '../api/contract';
import { SEVERITY_ORDER } from './format';

/** Provenance tag for live values: simulator or real pods. */
export const liveTag = (line: LineState | null) => (line?.src === 'sim' ? 'sim' : 'pod');

export const isa = (a: Alert): IsaState =>
  a.isaState ?? (a.active ? (a.acknowledged ? 'ACTIVE_ACK' : 'ACTIVE_UNACK') : a.acknowledged ? 'CLEARED' : 'RTN_UNACK');

export const ISA_LABEL: Record<IsaState, string> = {
  ACTIVE_UNACK: 'Active, not acknowledged',
  ACTIVE_ACK: 'Active, acknowledged',
  RTN_UNACK: 'Cleared, not acknowledged',
  CLEARED: 'Cleared',
};

/** Unacknowledged first, then severity, then newest. */
export const byPriority = (a: Alert, b: Alert) => {
  const ua = isa(a) === 'ACTIVE_UNACK' ? 1 : 0;
  const ub = isa(b) === 'ACTIVE_UNACK' ? 1 : 0;
  if (ua !== ub) return ub - ua;
  if (SEVERITY_ORDER[b.severity] !== SEVERITY_ORDER[a.severity]) return SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity];
  return Date.parse(b.ts) - Date.parse(a.ts);
};

/** Open = still needs attention (active, or cleared but not acknowledged). */
export const isOpen = (a: Alert) => isa(a) !== 'CLEARED';

/** The one alarm to put in front of the operator: most urgent first. */
export function topAlarm(alerts: Record<string, Alert>): Alert | undefined {
  return Object.values(alerts).filter((a) => a.active && isShown(a)).sort(byPriority)[0];
}

/** The only alerts the dashboard shows: the IBC (level sensor) and a FlowGuard sensor that stopped reporting. */
export const SHOWN_CODES = ['IBC_LOW', 'IBC_EMPTY', 'IBC_LAST_CYCLE', 'BOTTLE6_MISSING', 'SENSOR_OFFLINE_SYNC', 'SENSOR_OFFLINE_LEVEL'] as const;
export const isShown = (a: Alert) => (SHOWN_CODES as readonly string[]).includes(a.code);
