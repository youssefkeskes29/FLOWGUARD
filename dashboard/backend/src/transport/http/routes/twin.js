// GET /api/twin/status, the static Unity WebGL build at /twin (headers in integrations/twin/twin-static.js),
// and the desktop twin: GET /api/twin/desktop (built? open?) and POST /api/twin/desktop/launch (this PC only).
import { Router } from 'express';
import { twinStaticRouter } from '../../../integrations/twin/twin-static.js';
import { isLocalRequest, twinDesktop } from '../../../integrations/twin/twin-desktop.js';

/** @param {import('../../../app.js').RouteContext} ctx */
export function twinRouter(ctx) {
  const r = Router();
  const desktop = ctx.twinDesktop ?? twinDesktop(ctx.config.twin.exe, { logger: ctx.logger });
  r.get('/api/twin/status', (_req, res) => res.json({ available: ctx.twinBuild.available(), dir: ctx.twinBuild.dir, url: '/twin/index.html' }));
  r.get('/api/twin/desktop', async (req, res) => {
    res.json({ available: desktop.available(), running: await desktop.running(), local: isLocalRequest(req) });
  });
  r.post('/api/twin/desktop/launch', async (req, res) => {
    if (!isLocalRequest(req)) return res.status(403).json({ error: 'The twin can only be started from the computer it is installed on.' });
    const out = await desktop.launch();
    res.status(out.launched ? 202 : out.reason === 'not-built' ? 404 : 200).json(out);
  });
  r.use('/twin', twinStaticRouter(ctx.twinBuild));
  return r;
}
