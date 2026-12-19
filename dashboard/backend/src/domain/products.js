// Product catalogue (recipes). One row per product the line fills: bottle size, nozzles used, the HMI
// setpoints the operator must enter, and the expected cycle. Pure data + validation, no I/O.
//
// Read-only rule: this catalogue is a REFERENCE for the operator and for FlowGuard's checks.
// Nothing here is written to the Delta PLC; the operator still enters the recipe on the HMI.

import { LINE, val } from './line-profile.js';
import { ibcPlan } from './ibc-plan.js';

export const IBC_LITRES = val('ibcLitres');
export const MAX_NOZZLES = 6;
export const STANDARD_VOLUMES_ML = [350, 500, 650, 1000];
export const PRODUCT_SOURCES = ['hmi', 'site', 'assumption'];
/** Bottle forms used by the digital twin (round = STANDARD, oval = dish soap / gel, jerrycan = 2–5 L). */
export const BOTTLE_SHAPES = ['round', 'oval', 'jerrycan'];

const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);

/** Field rules: [min, max, integer?, required?] */
const RULES = {
  volumeMl: [50, 5000, true, true],
  nozzlesUsed: [1, MAX_NOZZLES, true, true],
  cycleS: [5, 120, false, true],
  pumpSpeed: [0, 100, false, false],
  pumpSlowSpeed: [0, 100, false, false],
  fillSlowPct: [0, 100, true, false],
  conveyorSpeed: [0, 100, false, false],
  bottleDiameterMm: [20, 200, false, false],
  bottlesPerCarton: [1, 48, true, false],
};

/**
 * Validate and normalise a product body. Returns { product } or { errors: {field: message} }.
 * @param {Record<string, unknown>} body
 * @param {{ partial?: boolean }} [opts] partial = PATCH-style (only given fields checked)
 */
export function validateProduct(body, { partial = false } = {}) {
  const errors = {};
  const out = {};
  const b = body && typeof body === 'object' ? body : {};

  if (!partial || 'name' in b) {
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (name.length < 2 || name.length > 40) errors.name = 'Name must be 2 to 40 characters.';
    else out.name = name;
  }
  for (const [k, [min, max, int, required]] of Object.entries(RULES)) {
    if (partial && !(k in b)) continue;
    const raw = b[k];
    if (raw === null || raw === undefined || raw === '') {
      if (required) errors[k] = 'Required.';
      else out[k] = null;
      continue;
    }
    const n = num(raw);
    if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) {
      errors[k] = `${int ? 'Whole number' : 'Number'} between ${min} and ${max}.`;
    } else out[k] = n;
  }
  if (!partial || 'setpoints' in b) {
    const sp = b.setpoints;
    if (sp === null || sp === undefined) out.setpoints = null;
    else if (!Array.isArray(sp) || sp.length !== MAX_NOZZLES || sp.some((x) => !Number.isFinite(num(x)) || num(x) < 0 || num(x) > 5000)) {
      errors.setpoints = `Six HMI setpoints between 0 and 5000, or leave empty.`;
    } else out.setpoints = sp.map(num);
  }
  if (!partial || 'source' in b) {
    out.source = PRODUCT_SOURCES.includes(/** @type {string} */ (b.source)) ? b.source : 'assumption';
  }
  if (!partial || 'bottleShape' in b) {
    if (b.bottleShape === undefined || b.bottleShape === null || b.bottleShape === '') out.bottleShape = 'round';
    else if (BOTTLE_SHAPES.includes(/** @type {string} */ (b.bottleShape))) out.bottleShape = b.bottleShape;
    else errors.bottleShape = `One of: ${BOTTLE_SHAPES.join(', ')}.`;
  }
  if (!partial || 'notes' in b) out.notes = typeof b.notes === 'string' ? b.notes.slice(0, 200) : '';
  if (out.fillSlowPct === undefined && !partial) out.fillSlowPct = null;
  return Object.keys(errors).length ? { errors } : { product: out };
}

/** Figures derived from a product. Every one is plain arithmetic on the product fields. */
export function derive(p) {
  const litresPerBatch = (p.nozzlesUsed * p.volumeMl) / 1000;
  const bottlesPerIbc = Math.floor((IBC_LITRES * 1000) / p.volumeMl);
  // a full IBC, minus the product the pump cannot pick up (assumption): full rows + a short last row
  const plan = ibcPlan({ litres: IBC_LITRES, bottleMl: p.volumeMl, nozzles: p.nozzlesUsed });
  return {
    fullCyclesPerIbc: plan.fullCyclesLeft,
    lastCycleBottles: plan.lastCycleBottles,
    ibcLeftoverL: plan.leftoverL,
    litresPerBatch: Math.round(litresPerBatch * 1000) / 1000,
    bottlesPerHourIdeal: Math.round((p.nozzlesUsed * 3600) / p.cycleS),
    bottlesPerMinIdeal: Math.round(((p.nozzlesUsed * 60) / p.cycleS) * 10) / 10,
    bottlesPerIbc,
    batchesPerIbc: Math.floor(bottlesPerIbc / p.nozzlesUsed),
    cartonsPerIbc: p.bottlesPerCarton ? Math.floor(bottlesPerIbc / p.bottlesPerCarton) : null,
    ibcEmptyAfterMin: Math.round(((bottlesPerIbc / p.nozzlesUsed) * p.cycleS) / 60),
  };
}

/** Recipe the simulator runs (falls back to the HMI line profile for missing setpoints). */
export function recipeOf(p) {
  const n = p.nozzlesUsed;
  const scale = p.volumeMl / val('bottleMl');
  const setpoints = p.setpoints ?? val('setpoints').map((s) => Math.round(s * scale));
  return {
    name: p.name,
    bottleMl: p.volumeMl,
    nozzles: n,
    setpoints: setpoints.map((s, i) => (i < n ? s : 0)),
    cycleS: p.cycleS,
    pumpSpeed: p.pumpSpeed ?? val('pumpSpeed'),
    pumpSlowSpeed: p.pumpSlowSpeed ?? val('pumpSlowSpeed'),
    fillSlowPct: p.fillSlowPct ?? val('fillSlowPct'),
    litresPerBatch: (n * p.volumeMl) / 1000,
  };
}

/** The 16 recipes registered on the HMI RECIPES page, in HMI order. */
export const HMI_RECIPES = [
  'DETERGENT 3L', 'CLEANER 700 ML', 'POLISH 150 ML', 'SPRAY 500', 'DISH SOAP 600 ML', 'DISH SOAP 900 ML',
  'CLEANER 600 ML', 'CLEANER 300 ML', 'CLEANER 2 L', 'CLEANER 5L', 'GEL 400 ML', 'GEL 1 L', 'STANDARD 650 ML', 'SOAP 750 ML',
  '250 ML', 'SPRAY 500 NEW',
];

/** Volume written in a recipe name: "CLEANER 2 L" → 2000, "SPRAY 500" → 500 (no unit = ml). */
export function volumeFromName(name) {
  const m = /(\d+(?:[.,]\d+)?)\s*(ML|L)?\b/i.exec(name);
  if (!m) return null;
  const v = Number(m[1].replace(',', '.'));
  return (m[2] || '').toUpperCase() === 'L' ? v * 1000 : v;
}

/** Same rule as the digital twin (Recipes.cs): dish soap / gel = oval, laundry or ≥ 2 L = jerrycan, else round. */
export function shapeFromName(name) {
  const n = name.toUpperCase();
  if (n.includes('DISH SOAP') || n.startsWith('GEL')) return 'oval';
  if (n.includes('DETERGENT') || (volumeFromName(n) ?? 0) >= 2000) return 'jerrycan';
  return 'round';
}

const STANDARD = {
  id: 'standard-650',
  name: LINE.recipe.value,
  volumeMl: 650,
  nozzlesUsed: 6,
  cycleS: val('cycleS'),
  pumpSpeed: val('pumpSpeed'),
  pumpSlowSpeed: val('pumpSlowSpeed'),
  fillSlowPct: val('fillSlowPct'),
  conveyorSpeed: null,
  bottleDiameterMm: null,
  bottlesPerCarton: 12,
  setpoints: val('setpoints'),
  bottleShape: 'round',
  source: 'hmi',
  notes: 'HMI recipe no. 13. Seen on the HMI and the line. Conveyor speed and bottle diameter still to measure.',
};

/** Estimated recipe for a name on the HMI list: same pump settings as STANDARD, fill time ∝ volume. */
function estimated(name, no) {
  const volumeMl = volumeFromName(name);
  const fillS = 12 * (volumeMl / 650); // STANDARD: 12 s of filling for 650 ml at the same pump speed
  return {
    id: slug(name),
    name,
    volumeMl,
    nozzlesUsed: 6,
    cycleS: Math.round((val('cycleS') - 12 + fillS) * 10) / 10,
    pumpSpeed: val('pumpSpeed'),
    pumpSlowSpeed: val('pumpSlowSpeed'),
    fillSlowPct: val('fillSlowPct'),
    conveyorSpeed: null,
    bottleDiameterMm: null,
    bottlesPerCarton: null,
    setpoints: null,
    bottleShape: shapeFromName(name),
    source: 'assumption',
    notes: `HMI recipe no. ${no}. Name from the HMI; volume from the name; cycle and bottle form estimated.`,
  };
}

/** STANDARD (measured) first, then the other 15 HMI recipes with estimated figures. */
export const SEED_PRODUCTS = [
  STANDARD,
  ...HMI_RECIPES.map((name, i) => (name === STANDARD.name ? null : estimated(name, i + 1))).filter(Boolean),
];

// function declaration (hoisted): SEED_PRODUCTS above uses it at load time
export function slug(name) {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'product'
  );
}
