// POST /api/operator/stop-reason: { reason, operator } from the dashboard buttons.
// Recorded, broadcast, and published to MQTT when connected (same path as the ESP32 button pod).
import { Router } from 'express';
import { STOP_REASONS } from '../../../domain/contract.js';
import { badRequest } from '../../../shared/errors.js';

/** @param {import('../../../app.js').RouteContext} ctx */
export function stopReasonRouter(ctx) {
  const r = Router();
  r.post('/api/operator/stop-reason', (req, res) => {
    const reason = String(req.body?.reason || '');
    if (!STOP_REASONS.includes(reason)) throw badRequest('BAD_REASON', undefined, { allowed: STOP_REASONS });
    const stop = ctx.recordStopReason({ reason, operator: String(req.body?.operator || 'dashboard').slice(0, 40), src: 'pod' });
    res.json({ ok: true, stopReason: stop });
  });
  return r;
}
