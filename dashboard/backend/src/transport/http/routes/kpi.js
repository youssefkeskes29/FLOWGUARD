// GET /api/kpi/shift: current shift summary and previous shifts (simulator), or the live KPI block.
import { Router } from 'express';

/** @param {import('../../../app.js').RouteContext} ctx */
export function kpiRouter(ctx) {
  const r = Router();
  r.get('/api/kpi/shift', (_req, res) => {
    if (ctx.sim) return res.json(ctx.sim.shiftKpi());
    const l = ctx.line.line;
    res.json({
      current: l ? { kpi: l.kpi, bottles: l.counters?.output, spills: l.counters?.spillsShift, stops: ctx.line.stopReasons.last(60) } : null,
      previous: [],
      mode: 'TO_BE',
    });
  });
  return r;
}
