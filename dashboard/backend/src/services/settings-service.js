// Machine settings entered by the owner: a copy of what the operator set on the Delta HMI (the PLC cannot be
// read) plus the fixed equipment of the line. Nothing here is live and nothing is written to the PLC.
// Recipe values (setpoints, pump speeds, bottle size) live in the product catalogue; this file holds the
// rest of the HMI pages. Stored in one JSON file (data/machine-settings.json), written atomically, with a
// change log (who changed what, when).
import fs from 'node:fs';
import path from 'node:path';
import { badRequest } from '../shared/errors.js';

const F = (key, label, value, unit, source, note) => ({ key, label, value, unit: unit ?? '', source, note: note ?? '' });

/** Values read on the HMIource "hmi") and fixed equipment of the line. */
export const SEED_SETTINGS = [
  {
    id: 'nozzle',
    title: 'Nozzle setting',
    fields: [
      F('waitHeightMm', 'Wait height', 232, 'mm', 'hmi'),
      F('upperHeightMm', 'Upper height', 204, 'mm', 'hmi'),
      F('bottomFilling', 'Bottom filling', 1, '', 'hmi'),
      F('autoSpeedPct', 'Auto speed', 95, '%', 'hmi'),
      F('bottomUpPct', 'Nozzle bottom up', 38, '%', 'hmi'),
      F('servoMiddle', 'Servo middle', '9 | 9', '', 'hmi'),
      F('distanceSpeed', 'Distance speed', 70, '', 'hmi'),
      F('downDelayS', 'Down delay', 0.6, 's', 'hmi'),
      F('upDelayS', 'Up delay', 0.8, 's', 'hmi'),
      F('dripS', 'Drip time', 0.5, 's', 'hmi'),
    ],
  },
  {
    id: 'capping',
    title: 'Capping',
    fields: [
      F('shutdownSensorS', 'Shutdown sensor', 1.0, 's', 'hmi'),
      F('capTightening1S', 'Cap tightening 1', 2.0, 's', 'hmi'),
      F('capTightening2S', 'Cap tightening 2', 2.0, 's', 'hmi'),
      F('capSpeeds', 'Speeds', '50 / 40 / 0', '', 'hmi'),
      F('bottleHolder', 'Bottle holder', 'ON', '', 'hmi'),
      F('capTighteningOn', 'Cap tightening', 'ON', '', 'hmi'),
    ],
  },
  {
    id: 'counters',
    title: 'Counters and service',
    fields: [
      F('totalCounter', 'Total counter', 24329, 'bottles', 'hmi', 'SHIFT = TOTAL, never reset'),
      F('outputCounter', 'Output counter', 0, 'bottles', 'hmi', 'reads 0 on the real HMI'),
      F('workingTimeMin', 'Working time', 37493, 'min', 'hmi'),
    ],
  },
  {
    id: 'fixed',
    title: 'Fixed equipment',
    fields: [
      F('nozzles', 'Nozzles', 6, '', 'measured'),
      F('ibcLitres', 'IBC capacity', 1000, 'L', 'site'),
      F('transferPump', 'Transfer pump', 'fitted', '', 'assumption', 'fixed: not linked live'),
      F('airBar', 'Air supply', 6.0, 'bar', 'assumption', 'fixed: not linked live'),
      F('conveyor', 'Conveyor', 'fixed speed', '', 'assumption', 'fixed: not linked live'),
    ],
  },
];

export class SettingsService {
  /** @param {{ file: string|null, logger: object }} deps  file = null keeps everything in memory (tests) */
  constructor({ file, logger }) {
    this.file = file;
    this.logger = logger;
    const loaded = this.load();
    this.sections = loaded.sections;
    this.updatedAt = loaded.updatedAt;
    this.updatedBy = loaded.updatedBy;
    this.log = loaded.log;
  }

  load() {
    const seed = { sections: structuredClone(SEED_SETTINGS), updatedAt: '2026-01-01T00:00:00.000Z', updatedBy: 'initial values', log: [] };
    if (!this.file || !fs.existsSync(this.file)) return seed;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!Array.isArray(raw.sections)) return seed;
      return { sections: raw.sections, updatedAt: raw.updatedAt, updatedBy: raw.updatedBy, log: raw.log || [] };
    } catch (err) {
      this.logger.warn('settings file unreadable, using the seed', { file: this.file, error: String(err) });
      return seed;
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ updatedAt: this.updatedAt, updatedBy: this.updatedBy, sections: this.sections, log: this.log }, null, 2));
    fs.renameSync(tmp, this.file);
  }

  view() {
    return { updatedAt: this.updatedAt, updatedBy: this.updatedBy, sections: this.sections, log: this.log.slice(-30).reverse() };
  }

  /**
   * Update field values. body = { by: "name", values: { "<sectionId>.<key>": value } }.
   * Numbers stay numbers, text stays text (max 40 chars). Unknown keys → 400.
   */
  update(body) {
    const by = typeof body?.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 40) : 'owner';
    const values = body?.values && typeof body.values === 'object' ? body.values : null;
    if (!values) throw badRequest('BAD_SETTINGS', 'Body must be { by, values: { "section.key": value } }.');
    const errors = {};
    const changes = [];
    for (const [k, v] of Object.entries(values)) {
      const [sid, key] = k.split('.');
      const field = this.sections.find((s) => s.id === sid)?.fields.find((f) => f.key === key);
      if (!field) {
        errors[k] = 'Unknown setting.';
        continue;
      }
      let next = v;
      if (typeof field.value === 'number') {
        next = Number(v);
        if (!Number.isFinite(next) || Math.abs(next) > 1e7) {
          errors[k] = 'Number expected.';
          continue;
        }
      } else {
        next = String(v ?? '').trim().slice(0, 40);
      }
      if (next !== field.value) changes.push({ field, from: field.value, to: next, k });
    }
    if (Object.keys(errors).length) throw badRequest('BAD_SETTINGS', 'Some settings are not valid.', { fields: errors });
    const at = new Date().toISOString();
    for (const c of changes) {
      c.field.value = c.to;
      c.field.source = 'owner';
      this.log.push({ at, by, key: c.k, label: c.field.label, from: c.from, to: c.to });
    }
    if (this.log.length > 200) this.log = this.log.slice(-200);
    if (changes.length) {
      this.updatedAt = at;
      this.updatedBy = by;
      this.save();
    }
    return { ...this.view(), changed: changes.length };
  }
}
