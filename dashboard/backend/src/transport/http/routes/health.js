// GET /api/health: liveness plus the state of each input (source, MQTT, twin build).
import { Router } from 'express';

/** @param {import('../../../app.js').RouteContext} ctx */
export function healthRouter(ctx) {
  const r = Router();
  r.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'flowguard-backend',
      uptimeS: Math.round(process.uptime()),
      source: ctx.sourceInfo(),
      lastLineTs: ctx.line.line?.ts ?? null,
      lineAgeS: ctx.line.lineWallMs ? Math.round((Date.now() - ctx.line.lineWallMs) / 1000) : null,
      wsClients: ctx.wsClients(),
      stats: ctx.bus.stats,
      twin: { available: ctx.twinBuild.available(), kind: ctx.twinBuild.kind(), dir: ctx.twinBuild.dir },
      readOnly: true,
    });
  });
  return r;
}
