// GET /api/state: everything the dashboard needs on first load.
// GET /api/history?minutes=30&max=600: down-sampled KPI / offsets / sensor history.
import { Router } from 'express';
import { TOPICS, POD_IDS, POD_TELEMETRY_PATTERN } from '../../../domain/contract.js';
import { LINE, REFERENCE } from '../../../domain/line-profile.js';
import { clampNum } from '../../../shared/time.js';

/** @param {import('../../../app.js').RouteContext} ctx */
export function stateRouter(ctx) {
  const r = Router();
  r.get('/api/state', (_req, res) => {
    res.json({
      source: ctx.sourceInfo(),
      line: ctx.line.line,
      pods: ctx.line.pods.view({ history: 60 }),
      alerts: ctx.alerts.view({ all: true }).slice(0, 150),
      suggestions: { active: ctx.suggestions.active(), feed: ctx.suggestions.feed.last(40).reverse() },
      batches: ctx.line.batches.last(30),
      stopReasons: ctx.line.stopReasons.last(30).reverse(),
      provenance: { line: LINE, reference: REFERENCE },
      twin: { available: ctx.twinBuild.available() },
      topics: { ...TOPICS, podTelemetry: POD_TELEMETRY_PATTERN },
      podIds: POD_IDS,
    });
  });
  return r;
}

/** @param {import('../../../app.js').RouteContext} ctx */
export function historyRouter(ctx) {
  const r = Router();
  r.get('/api/history', (req, res) => {
    const minutes = clampNum(req.query.minutes, 1, 24 * 60, 30);
    if (!ctx.line.history.size) return res.json({ minutes, points: [] });
    const max = clampNum(req.query.max, 10, 2000, 600);
    res.json({ minutes, points: ctx.line.historyWindow(minutes, max), batches: ctx.line.batches.last(60) });
  });
  return r;
}
