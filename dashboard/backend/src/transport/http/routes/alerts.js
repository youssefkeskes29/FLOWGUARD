// GET /api/alerts?state=active, POST /api/alerts/:id/ack, POST /api/alerts/ack-all (idempotent).
import { Router } from 'express';
import { notFound } from '../../../shared/errors.js';

/** @param {import('../../../app.js').RouteContext} ctx */
export function alertsRouter(ctx) {
  const r = Router();
  r.get('/api/alerts', (req, res) => {
    res.json({ alerts: ctx.alerts.view({ all: req.query.state !== 'active' }) });
  });
  // registered before /:id/ack so "ack-all" is never read as an id
  r.post('/api/alerts/ack-all', (_req, res) => {
    res.json({ acked: ctx.alerts.ackAll() });
  });
  r.post('/api/alerts/:id/ack', (req, res) => {
    const a = ctx.alerts.ack(req.params.id, String(req.body?.by || 'operator').slice(0, 40));
    if (!a) throw notFound('ALERT_NOT_FOUND', undefined, { id: req.params.id });
    res.json({ alert: a });
  });
  return r;
}
