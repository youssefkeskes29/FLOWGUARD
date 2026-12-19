// Rules advisor (always available, offline): turns the line picture into plain-language suggestions with a
// physical action, a confidence and an estimated impact. Pure: the caller passes a view of the current
// state; nothing here can act on the machine (the PLC is never written).
//
// Inputs are what FlowGuard can really know: the two FlowGuard sensors (sync at bottle 6, IBC level), the owner's
// configuration (products, machine settings) and the owner's day plan (two products, 1 h drain between them).
import { val } from './line-profile.js';
import { round } from '../shared/time.js';

/** Minutes lost per spill on the baseline line: alarm + cleaning (assumption-tagged in line-profile). */
export const MIN_PER_SPILL = (val('alarmStopS') + val('cleaningStopS')) / 60;

/**
 * @typedef {object} AdvisorView
 * @property {object|null} line                  current LineState
 * @property {object[]} recentBatches            newest last (up to 200)
 * @property {(podId: string) => Record<string, number>|undefined} podValues
 * @property {object[]} openAlerts               alerts that are active or unacknowledged
 * @property {object|null} [plan]                ScheduleService#now(): { step, product, nextProduct, drainLeftMin, changeInMin }
 *
 * @typedef {object} SuggestionDraft  a Suggestion without ts / src / id, plus a stable `key`
 */

/**
 * Current rules-based suggestions, one per issue key.
 * @param {AdvisorView} view
 * @returns {SuggestionDraft[]}
 */
export function computeSuggestions({ line, recentBatches, podValues, openAlerts, plan = null }) {
  if (!line) return [];
  const out = [];
  const related = (code) => openAlerts.filter((a) => a.code === code && a.active).map((a) => a.id);
  const dt = val('dtPerBottle');

  // 1. bottle 6 missing more than once: the infeed or the entry verrin timing needs a look
  const blocks = line.counters?.syncBlocksShift ?? recentBatches.filter((b) => b.syncBlocked).length;
  if (blocks >= 2) {
    out.push({
      key: 'sync',
      title: `Bottle 6 was missing ${blocks} times this shift`,
      detail: `Each time the bottle 6 alarm let the operator stop the filling and reduce the spill (a full spill and its cleaning cost about ${round(MIN_PER_SPILL, 1)} min; a quick stop shortens both). Repeated misses mean bottle 6 does not reach its place on time.`,
      action: 'Check that the infeed is full before the row closes and that the entry verrin is not set too early; clean the bottle 6 sensor lens.',
      confidence: 0.75,
      impact: { minutesSaved: Math.round(blocks * MIN_PER_SPILL), bottlesSaved: blocks, dt: round(blocks * dt, 1) },
      relatedAlerts: [], // no alert for bottle 6 any more: sensor data only
    });
  }

  // 2. IBC forecast (level sensor)
  const ibc = line.ibc || {};
  const perBatch = val('litresPerBatch');
  if (ibc.minutesToEmpty != null && ibc.minutesToEmpty < 20 && ibc.levelPct > 0.6) {
    out.push({
      key: 'ibc',
      title: `IBC empty in ≈ ${Math.round(ibc.minutesToEmpty)} min (${Math.round(ibc.litres)} L left)`,
      detail: `The level sensor shows ≈ ${Math.floor(ibc.litres / perBatch)} more batches. A planned change takes ≈ ${val('plannedIbcChangeS') / 60} min; a dry run costs ≈ ${val('dryIbcStopS') / 60} min more and 6 under-filled bottles.`,
      action: 'Bring the next IBC to the line now and change it at the next batch end.',
      confidence: 0.9,
      impact: { minutesSaved: Math.round(val('dryIbcStopS') / 60), bottlesSaved: 6, dt: round(6 * dt, 1) },
      relatedAlerts: related('IBC_LOW'),
    });
  }

  // 3. product change of the day plan coming: prepare the drain and the next product
  if (plan?.step === 'FIRST' && plan.nextProduct && plan.changeInMin != null && plan.changeInMin <= 30) {
    out.push({
      key: `plan-${plan.nextProduct}`,
      title: `Product change in ${plan.changeInMin} min: ${plan.product} → ${plan.nextProduct}`,
      detail: 'The machine is drained and rinsed for about 1 h between the two products (site data).',
      action: `Prepare the IBC of ${plan.nextProduct}, its bottles and caps; after the drain, load its recipe on the HMI (RECIPE page).`,
      confidence: 0.95,
      impact: {},
      relatedAlerts: [],
    });
  }

  // 4. spills reported by the line (the sync sensor should make this rare)
  const spills = line.counters?.spillsShift ?? 0;
  if (spills >= 1) {
    out.push({
      key: 'spills',
      title: `${spills} spill${spills > 1 ? 's' : ''} this shift`,
      detail: 'A spill means a nozzle dosed onto an empty slot. With the sync sensor fitted this should not happen at slot 6.',
      action: 'Check that the sync sensor is aligned with slot 6 and reporting (Connections card).',
      confidence: 0.7,
      impact: { bottlesSaved: spills, dt: round(spills * dt, 1) },
      relatedAlerts: [],
    });
  }

  // 5. a FlowGuard sensor is silent
  for (const [id, name] of [['sync-bottle6', 'sync sensor'], ['level-ibc', 'IBC level sensor']]) {
    const code = id === 'sync-bottle6' ? 'SENSOR_OFFLINE_SYNC' : 'SENSOR_OFFLINE_LEVEL';
    if (related(code).length) {
      out.push({
        key: `offline-${id}`,
        title: `The ${name} is not reporting`,
        detail: 'The dashboard and the digital twin keep the last value but cannot see new events on this signal.',
        action: 'Check the ESP32 power and Wi-Fi, then the sensor cable.',
        confidence: 0.9,
        impact: {},
        relatedAlerts: related(code),
      });
    }
  }
  void podValues;
  return out;
}

/**
 * Answer an operator question from the rules alone: the suggestion with the most minutes saved,
 * or "no action needed". Returns a draft (title, detail, action, confidence, impact, relatedAlerts).
 * @param {SuggestionDraft[]} suggestions output of computeSuggestions
 * @param {object|null} line current LineState
 * @param {string} question already trimmed
 */
export function rulesAnswer(suggestions, line, question) {
  const list = [...suggestions].sort((a, b) => (b.impact?.minutesSaved || 0) - (a.impact?.minutesSaved || 0));
  if (!list.length) {
    return {
      title: 'No action needed right now',
      detail: `The line is ${line?.state?.toLowerCase() ?? 'unknown'}. Bottle 6 is in place and the IBC level is fine. Question received: "${question}".`,
      action: 'Keep loading bottles; check the plan for the next product change.',
      confidence: 0.7, impact: {}, relatedAlerts: [],
    };
  }
  const top = list[0];
  return {
    title: top.title,
    detail: `${top.detail}${list.length > 1 ? ` Also open: ${list.slice(1).map((s) => s.title).join('; ')}.` : ''}`,
    action: top.action, confidence: top.confidence, impact: top.impact, relatedAlerts: top.relatedAlerts,
  };
}
