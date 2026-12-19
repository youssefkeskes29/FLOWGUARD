// Owner inputs (the PLC / HMI cannot be read, so these are entered by hand).
//   GET  /api/settings              machine settings copied from the HMI + fixed equipment, change log
//   PUT  /api/settings {by, values} update values ("section.key": value)          400 BAD_SETTINGS
//   GET  /api/schedule              day plan (two products, 1 h drain between them) + where the day is now
//   PUT  /api/schedule {by, firstId, secondId, changeAt}  replace the day plan     400 BAD_SCHEDULE {fields}
import { Router } from 'express';

/** @param {import('../../../app.js').RouteContext} ctx */
export function ownerRouter(ctx) {
  const r = Router();
  r.get('/api/settings', (_req, res) => res.json(ctx.settings.view()));
  r.put('/api/settings', (req, res) => {
    const out = ctx.settings.update(req.body);
    ctx.logger.info('machine settings updated', { by: out.updatedBy, changed: out.changed });
    res.json({ ok: true, ...out });
  });
  r.get('/api/schedule', (_req, res) => res.json(ctx.schedule.view()));
  r.put('/api/schedule', (req, res) => {
    const out = ctx.schedule.update(req.body);
    ctx.logger.info('day plan updated', { by: out.updatedBy, first: out.firstId, second: out.secondId, changeAt: out.changeAt });
    res.json({ ok: true, ...out });
  });
  return r;
}
