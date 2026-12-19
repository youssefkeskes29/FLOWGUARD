// POST /api/sim/cmd: SimCommand { cmd, arg }. 409 SIM_DISABLED when SOURCE=mqtt, 400 BAD_SIM_COMMAND.
// Executed commands are relayed on flowguard/sim/cmd so a STANDALONE twin can follow them.
import { Router } from 'express';
import { conflict } from '../../../shared/errors.js';

/** @param {import('../../../app.js').RouteContext} ctx */
export function simRouter(ctx) {
  const r = Router();
  r.post('/api/sim/cmd', (req, res) => {
    if (!ctx.sim) throw conflict('SIM_DISABLED', 'SOURCE=mqtt: the simulator is off; commands are ignored.');
    const { cmd, arg } = req.body || {};
    const result = ctx.sim.command(String(cmd || ''), arg); // throws AppError 400 BAD_SIM_COMMAND
    ctx.logger.info('sim command', { cmd, arg, result });
    ctx.twin.relaySimCommand(cmd, arg, result);
    res.json({ ok: true, result, source: ctx.sourceInfo() });
  });
  return r;
}
