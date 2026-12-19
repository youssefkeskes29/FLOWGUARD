// FlowGuard data contract + forward-compatible extras the backend adds.
export type MachineState = 'RUNNING' | 'IDLE' | 'STOPPED' | 'FAULT' | 'CHANGEOVER' | 'CLEANING';
export type Phase = 'LOADING' | 'INDEXING' | 'FILL_FAST' | 'FILL_SLOW' | 'RELEASING';
export type Mode = 'AS_IS' | 'TO_BE';
/** sim = FlowGuard demo, pod = prototype (ESP32), sim-asis = baseline comparison, twin = Unity */
export type Src = 'sim' | 'pod' | 'sim-asis' | 'twin' | string;

export interface Nozzle {
  id: 1 | 2 | 3 | 4 | 5 | 6;
  on: boolean;
  setpointMl: number;
  fillPct: number;
  offsetMm: number;
  spill: boolean;
  volumeMl?: number;
  /** false = slot empty (bottle 6 held back / missing) */
  bottle?: boolean;
}

/** Photo-cells: entry counts the row, exit sees the first bottle; FlowGuard sync sensor watches slot 6. */
export interface Sensors { entry: boolean; exit: boolean; entryCount: number; syncFitted: boolean; sync: boolean; syncFault: boolean }

export interface LineState {
  ts: string;
  src: Src;
  mode: Mode;
  recipe: string;
  state: MachineState;
  stopReason?: string;
  stopLabel?: string;
  stopRemainingS?: number;
  phase: Phase;
  phaseProgress: number;
  pumpSpeed: number;
  pumpSlowSpeed: number;
  fillSlowPct: number;
  nozzles: Nozzle[];
  stoppers: { input: boolean; middle: boolean; output: boolean };
  counters: { input: number; output: number; shift: number; total: number; spillsShift: number; syncBlocksShift?: number; productLostMlShift?: number };
  sensors?: Sensors;
  phaseFrac?: number;
  hmi?: { outputCounter: number; pcsPerMin: number; pcsPerHour: number };
  ibc: {
    levelPct: number;
    litres: number;
    minutesToEmpty: number | null;
    /** product temperature from the probe in the IBC (FlowGuard); null = no sensor */
    tempC?: number | null;
    /** full rows of the recipe still in the IBC, and the bottles of the short row after them */
    /** FlowGuard: V_remaining (L), V_usable (L), N_remaining (bottles), R_complete, B_final, N_active */
    remainingL?: number | null;
    usableL?: number | null;
    fillableBottles?: number | null;
    fullCyclesLeft?: number | null;
    lastCycleBottles?: number | null;
    activeNozzles?: number | null;
    leftoverL?: number | null;
  };
  /** FlowGuard: short last row of the IBC. planned = the operator must switch nozzles OFF on the HMI; active = being filled */
  lastCycle?: { planned: boolean; active: boolean; alert?: boolean; rowsLeft?: number; bottles: number; nozzles: number; offLabel: string } | null;
  /** drain and rinse between the two products of the day */
  changeover?: { active: boolean; nextProduct: string; leftMin: number } | null;
  kpi: { availability: number; performance: number; quality: number; oee: number; bottlesPerHour: number; energyWhPerBottle: number };
  sim?: { paused: boolean; shiftNo: number; shiftElapsedS: number; seed: number; batchId: number };
  bottleMl?: number;
  cycleS?: number;
  consumption?: { energyWh: number; productLitres: number; ibcChanges: number; lastCycles?: number };
  derived?: boolean;
  /**  running scenario (null when none) */
  scenario?: Scenario | null;
  /**  FlowGuard sensor at the sixth position (null in baseline) */
  bottle6?: Bottle6 | null;
}

export type ScenarioId = 'IBC_END' | 'BOTTLE6';
export interface Scenario {
  id: ScenarioId;
  mode: Mode;
  step: string;
  title: string;
  note: string;
  done: boolean;
  /**  outcome of the bottle 6 event (null until the stop happens) */
  result?: { spilledMl: number; cleaningS: number; stoppedInTime: boolean } | null;
}
export interface Bottle6 { expected: number; detected: boolean; lateS: number; alarm: boolean }

export interface PodTelemetry {
  ts: string;
  src: Src;
  podId: string;
  values: Record<string, number>;
  unit: Record<string, string>;
  rssi?: number;
  battery?: number;
}

export interface PodView {
  podId: string;
  src: Src | null;
  status: 'online' | 'stale' | 'offline';
  ageS: number | null;
  latest: PodTelemetry | null;
  history: { ts: string; values: Record<string, number> }[];
  lastWallMs?: number;
}

export interface Batch {
  ts: string;
  src: Src;
  batchId: number;
  cycleS: number;
  volumesMl: number[];
  offsetsMm: number[];
  spilledNozzles: number[];
  ok: boolean;
}

export type Severity = 'INFO' | 'WARNING' | 'ALARM' | 'CRITICAL';
export type IsaState = 'ACTIVE_UNACK' | 'ACTIVE_ACK' | 'RTN_UNACK' | 'CLEARED';

export interface Alert {
  ts: string;
  src: Src;
  id: string;
  severity: Severity;
  code: string;
  message: string;
  asset: string;
  value?: number;
  threshold?: number;
  acknowledged: boolean;
  active?: boolean;
  isaState?: IsaState;
  raisedTs?: string;
  clearedTs?: string;
  ackTs?: string;
  count?: number;
}

export type StopReasonCode = 'IBC_CHANGE' | 'CLEANING' | 'SPILL' | 'JAM' | 'CHANGEOVER' | 'PRODUCT_CHANGE' | 'NO_BOTTLES' | 'BREAK' | 'MAINTENANCE' | 'OTHER';

export interface StopReason {
  ts: string;
  src: Src;
  reason: StopReasonCode;
  operator?: string;
  label?: string;
  planned?: boolean;
  durS?: number;
}

export interface Tagged<T = number> {
  value: T;
  tag: ProvTag;
  note?: string;
  unit?: string;
}

export type ProvTag = 'measured' | 'hmi' | 'site' | 'assumption' | 'derived' | 'sim' | 'pod' | 'live';

export interface SourceInfo {
  source: 'sim' | 'mqtt';
  label: string;
  kind?: string;
  mode?: Mode;
  speed?: number;
  seed?: number;
  paused?: boolean;
  mqtt?: { kind: string; url: string; connected: boolean } | null;
}

export interface HistoryPoint {
  ts: string;
  state: MachineState;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  bph: number;
  ibcPct: number;
  offsets: number[];
  currentA?: number;
  rmsG?: number;
  bar?: number;
  output?: number;
  spills?: number;
  whPerBottle?: number;
  energyWh?: number;
  productL?: number;
  ibcL?: number;
  tempC?: number;
  cycleS?: number;
}

export interface ShiftSummary {
  shiftNo: number;
  mode: Mode;
  elapsedS: number;
  runS: number;
  downtimeS: number;
  downtimeByReason: Record<string, number>;
  batches: number;
  bottles: number;
  good: number;
  spills: number;
  ibcChanges: number;
  dryRuns: number;
  kpi: LineState['kpi'];
  stops: { startTs: string; endTs: string; reason: string; state: string; durS: number; planned: boolean; label: string }[];
}

// REST response shapes (dashboard backend)
export interface Health {
  ok: boolean;
  source: SourceInfo;
  lastLineTs: string | null;
  lineAgeS: number | null;
  twin: { available: boolean; kind?: 'unity' | 'preview' | null; dir?: string };
  readOnly: boolean;
}

export type Provenance = Record<string, { value: unknown; tag: string; note?: string }>;

export interface StateSnapshot {
  source: SourceInfo;
  line: LineState | null;
  pods: PodView[];
  alerts: Alert[];
  batches: Batch[];
  stopReasons: StopReason[];
  provenance: { line: Provenance; reference: Provenance } | null;
  twin?: { available: boolean };
}

export interface SimCommandResult { ok: boolean; result?: string; message?: string; source?: SourceInfo }

export type SimCommandName = 'INJECT_FAULT' | 'SET_SPEED' | 'RESET' | 'PAUSE' | 'RESUME' | 'SET_MODE' | 'RUN_SCENARIO' | 'STOP_SCENARIO';
export type FaultName = 'BOTTLE6_HELD' | 'IBC_EMPTY' | 'NO_BOTTLES' | 'CLEANING' | 'PRODUCT_CHANGE';

/** GET /api/integrations/status (additive; older backends answer 404). Unknown fields are ignored. */
export type IntegrationHealth = 'ok' | 'degraded' | 'down' | 'off' | 'unknown';
export interface IntegrationsStatus {
  ts?: string;
  source?: 'sim' | 'mqtt' | string;
  iot?: {
    enabled: boolean;
    broker: { kind?: string; url?: string; connected: boolean; lastError?: string | null; lastMessageAgeS?: number | null } | null;
    pods?: { staleAfterS?: number; online?: number; stale?: number; offline?: number; list?: { podId: string; src: string | null; status: string; ageS: number | null }[] };
  };
  twin?: {
    connected?: boolean;
    lastMessage?: { topic: string; ts?: string; via?: string; ageS: number | null } | null;
    build?: { available: boolean; url?: string };
  };
  connections?: Connection[];
  [k: string]: unknown;
}

/** WebSocket envelope, per DATA-CONTRACT.md */
export interface Envelope<T = unknown> { topic: string; payload: T }

export const TOPICS = {
  line: 'flowguard/line/state',
  podPrefix: 'flowguard/pod/',
  batch: 'flowguard/batch/complete',
  alert: 'flowguard/alert',
  stopReason: 'flowguard/operator/stop-reason',
  simCmd: 'flowguard/sim/cmd',
  metaReset: 'flowguard/meta/reset',
  metaHello: 'flowguard/meta/hello',
} as const;

// products (recipes) and production log
export type ProductSource = 'hmi' | 'site' | 'assumption';
/** Bottle form, same as the digital twin: round (STANDARD), oval (dish soap / gel), jerrycan (2–5 L). */
export type BottleShape = 'round' | 'oval' | 'jerrycan';

/** Editable fields of a product. Optional figures are null until measured. */
export interface ProductInput {
  name: string;
  volumeMl: number;
  nozzlesUsed: number;
  cycleS: number;
  pumpSpeed: number | null;
  pumpSlowSpeed: number | null;
  fillSlowPct: number | null;
  conveyorSpeed: number | null;
  bottleDiameterMm: number | null;
  bottlesPerCarton: number | null;
  setpoints: number[] | null;
  bottleShape: BottleShape;
  source: ProductSource;
  notes: string;
}

export interface Product extends ProductInput {
  id: string;
  active: boolean;
  derived: {
    litresPerBatch: number;
    bottlesPerHourIdeal: number;
    bottlesPerMinIdeal: number;
    bottlesPerIbc: number;
    batchesPerIbc: number;
    cartonsPerIbc: number | null;
    ibcEmptyAfterMin: number;
    fullCyclesPerIbc?: number;
    lastCycleBottles?: number;
    ibcLeftoverL?: number;
  };
}

export interface ProductionRow {
  productId: string;
  name: string;
  volumeMl: number | null;
  runS: number;
  stopS: number;
  bottles: number;
  batches: number;
  spills: number;
  litres: number | null;
  bottlesPerHour: number;
  avgCycleS: number | null;
  firstTs: string | null;
  lastTs: string | null;
}

export interface Production {
  activeId: string;
  rows: ProductionRow[];
  runs: { productId: string; fromTs: string; toTs: string | null }[];
}

// owner inputs + comparison
/** One link of the real twin (GET /api/integrations/status → connections). */
export interface Connection { id: string; label: string; status: 'online' | 'stale' | 'offline' | 'off' | string; via: string | null; ageS: number | null }

export interface SettingField { key: string; label: string; value: number | string; unit: string; source: string; note: string }
export interface SettingSection { id: string; title: string; fields: SettingField[] }
export interface SettingsView {
  updatedAt: string | null;
  updatedBy: string;
  sections: SettingSection[];
  log: { at: string; by: string; key: string; label: string; from: unknown; to: unknown }[];
}

/** Day plan (GET/PUT /api/schedule): two products a day, with a drain and rinse between them (1 h, site data). */
export type DayStep = 'FIRST' | 'DRAIN' | 'SECOND';
export interface DayPlan {
  firstId: string;
  secondId: string | null;
  /** "HH:MM": end of the first product, start of the drain */
  changeAt: string;
  drainMin: number;
  first: { id: string; name: string };
  second: { id: string; name: string } | null;
  now: { step: DayStep; product: string; nextProduct: string | null; drainLeftMin: number | null; changeInMin: number | null };
  updatedAt: string | null;
  updatedBy: string;
}
export interface DayPlanInput { by: string; firstId: string; secondId: string | null; changeAt: string }
