// Line profile: the STANDARD 650 ML line as seen on the Delta HMI, and in site data.
// Every constant carries a provenance tag: measured | hmi | site data | assumption | derived.
// Honesty rule: never invent factory figures; anything not observed is `assumption`.
// Pure data, no I/O. Served verbatim under `provenance` by GET /api/state.

const p = (value, tag, note) => ({ value, tag, note });

// The line as seen on the Delta HMI.
export const LINE = {
  recipe: p('STANDARD 650 ML', 'hmi', 'Active recipe on every HMI page'),
  pumpSpeed: p(30.0, 'hmi', 'WORKSHEET: PUMP SPEED'),
  pumpSlowSpeed: p(12.0, 'hmi', 'WORKSHEET: PUMP SLOW SPEED'),
  fillSlowPct: p(70, 'hmi', 'WORKSHEET: FILLING SLOW = switch to slow at 70 %'),
  setpoints: p([610, 603, 610, 600, 602, 605], 'hmi', 'FILLING SETTING PAGE, nozzle 1..6 (HMI units, ml-equivalent)'),
  hmiCounterStart: p(24213, 'hmi', 'SHIFT = TOTAL = 24213, never reset'),
  hmiOutputCounter: p(0, 'hmi', 'OUTPUT COUNTER, PCS/MIN and PCS/HOUR read 0 on the real HMI'),
  bottleMl: p(650, 'hmi', 'Recipe name: 650 ml bottle'),
  nozzles: p(6, 'measured', '6 bottom-up diving nozzles'),
  cycleS: p(18, 'measured', '≈ 18 s per 6-bottle batch (≈ 12 s fill + 6 s index)'),
  bottlesPerHourIdeal: p(1200, 'measured', '6 bottles / 18 s'),
  ibcLitres: p(1000, 'site', 'IBC tank 1000 L'),
  litresPerBatch: p(3.9, 'derived', '6 × 650 ml'),
  operators: p(3, 'measured', 'operators on the line'),
  // Alignment geometry: not measured yet → assumption.
  nozzlePitchMm: p(80.0, 'assumption', 'nozzle pitch, to be measured with a calliper'),
  bottleDiameterMm: p(79.6, 'assumption', 'nominal bottle diameter for this lot'),
  neckToleranceMm: p(4.5, 'assumption', 'max |offset| before the nozzle misses the neck → spill'),
  alignWarnMm: p(3.0, 'assumption', 'FlowGuard early-warning band'),
  nearMissMm: p(3.4, 'assumption', 'nozzle touches the bottle shoulder, no spill yet'),
  nearMissStopS: p(45, 'assumption', 'baseline: operator stops to straighten bottles by hand'),
  // Stop durations: placeholders to be confirmed on site.
  cleaningStopS: p(900, 'site', 'baseline: cleaning after a spill = 15 min (nobody is alerted, the product spreads); FlowGuard brief cleaning scales it'),
  cleaningScenarioS: p(60, 'assumption', 'planned "Cleaning stop" scenario / CLEANING inject (not a spill cleaning)'),
  alarmStopS: p(12, 'assumption', 'placeholder: alarm acknowledge stop'),
  dryIbcStopS: p(240, 'assumption', 'placeholder: IBC runs dry, detect + re-prime'),
  plannedIbcChangeS: p(90, 'assumption', 'placeholder: planned IBC swap'),
  // Last cycle of an IBC: when less than one full row of product is left, fill only as
  // many bottles as the product allows. The HMI FILLING SETTING page has an ON/OFF switch per nozzle.
  ibcDeadLitres: p(3, 'assumption', 'product the transfer pump cannot pick up from the bottom of the IBC, to measure'),
  finalAlertRows: p(3, 'assumption', 'FlowGuard: IBC_LAST_CYCLE is raised when at most this many full rows are left before the short row'),
  lastCycleSetupS: p(20, 'assumption', 'operator switches the unused nozzles OFF on the HMI before the last cycle'),
  //  bottle 6 detection. FlowGuard only detects and alarms, it never blocks.
  // The machine timing never changes, the operator stop is realistic.
  hmiDownDelayS: p(0.6, 'hmi', 'HMI nozzle down delay: verrin closes, nozzles wait this long before diving'),
  nozzleDiveS: p(0.5, 'assumption', 'nozzle dive time before the product flows, to measure'),
  fillWindowS: p(1.1, 'derived', 'verrin close to fill start = HMI down delay 0.6 s (hmi) + dive 0.5 s (assumption)'),
  bottle6TolS: p(0.3, 'assumption', 'FlowGuard: alarm this long after the verrin closes on a held bottle 6 (sensor counts one by one, buzzer at the machine)'),
  reactionTypicalS: p(2.5, 'assumption', 'typical operator reaction: alarm to stop button (scenario BOTTLE6)'),
  reactionInTimeS: p(0.5, 'assumption', 'fast operator reaction: stops before the fill (scenario BOTTLE6_INTIME)'),
  reactionMinS: p(0.6, 'assumption', 'random clamps outside scenarios: operator reaction, uniform min'),
  reactionMaxS: p(3.5, 'assumption', 'random clamps outside scenarios: operator reaction, uniform max'),
  opStopHoldS: p(5, 'assumption', 'operator confirms the stop and looks at the row (STOPPED step)'),
  cleaningMinS: p(20, 'assumption', 'FlowGuard brief cleaning: cleaningS = max(this, 900 s x spilledMl / bottleMl)'),
  restartS: p(20, 'assumption', 'operator places bottle 6 and restarts the machine'),
  scenarioStepMinS: p(3, 'assumption', 'a scenario step stays on screen at least this long (display only)'),
  scenarioFullRows: p(3, 'assumption', 'IBC-end scenario: full rows left in the IBC when the scenario starts'),
  scenarioLastRowBottles: p(3, 'assumption', 'IBC-end scenario: short last row of 3 bottles (STANDARD 650 ML ends with 3, see ibc-plan.js)'),
  // Product temperature in the IBC (FlowGuard: probe on the level sensor board). Measured and shown only: no allowed
  // range, no alarm.
  ambientC: p(22, 'assumption', 'workshop temperature, to measure'),
  // Day plan: two products per day, the machine is drained and rinsed between them.
  productDrainS: p(3600, 'site', 'planned drain and rinse between the two products, 1 hour'),
  manualRealignS: p(300, 'assumption', 'baseline unmeasured manual re-setup of guide rail after a spill'),
  guidedRealignS: p(45, 'assumption', 'FlowGuard guided rail correction at batch end, using measured offsets'),
  jamStopS: p(240, 'assumption', 'bottle jam / stopper misfire after air-pressure drop (baseline)'),
  airCheckS: p(30, 'assumption', 'FlowGuard regulator check after low-pressure warning'),
  pumpFaultS: p(1200, 'assumption', 'baseline unplanned pump coupling failure'),
  pumpPlannedS: p(240, 'assumption', 'FlowGuard planned coupling inspection after vibration trend'),
  dtPerBottle: p(4.7, 'site', 'DT value of one 650 ml bottle (reference)'),
  productionDaysYear: p(240, 'derived', 'reference: 1,440 bottles/yr ÷ 6 bottles/day'),
  plannedFillingHoursMonth: p(78.9, 'derived', 'reference: 30 h downtime ÷ (1 − 0.62)'),
};

export const REFERENCE = {
  availabilityAsIs: p(62, 'site', 'reference baseline'),
  availabilityToBe: p(83, 'site', 'reference target'),
  downtimeAsIs: p(30, 'site', 'h/month, reference baseline'),
  downtimeToBe: p(20, 'site', 'h/month, reference target (10 h recovered)'),
  spillsPerDayAsIs: p(6, 'site', 'bottles/day spilled'),
  bottlesSavedYear: p(1440, 'site', 'reference'),
  dtSavedYear: p(6768, 'site', 'reference: 1,440 × 4.7 DT'),
  litresSavedYear: p(936, 'site', 'reference: 1,440 × 0.65 L'),
};

export const val = (k) => LINE[k].value;
