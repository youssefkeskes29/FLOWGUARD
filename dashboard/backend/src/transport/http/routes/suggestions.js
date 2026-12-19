// GET /api/suggestions: active rules suggestions + feed.
import { Router } from 'express';

/** @param {import('../../../app.js').RouteContext} ctx */
export function suggestionsRouter(ctx) {
  const r = Router();
  r.get('/api/suggestions', (_req, res) => {
    res.json({ active: ctx.suggestions.active(), feed: ctx.suggestions.feed.last(60).reverse() });
  });
  return r;
}

