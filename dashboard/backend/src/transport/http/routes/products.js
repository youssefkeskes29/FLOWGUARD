// Product catalogue (recipes) and the per-product production log.
//   GET    /api/products                list + derived figures + activeId
//   POST   /api/products                create            400 BAD_PRODUCT {fields}, 409 PRODUCT_EXISTS
//   PUT    /api/products/:id            update
//   DELETE /api/products/:id            remove            409 PRODUCT_ACTIVE
//   PUT    /api/products/active {id}    select the product running now (dashboard only, never the PLC)
//   GET    /api/production              time, bottles, litres per product since start
import { Router } from 'express';

/** @param {import('../../../app.js').RouteContext} ctx */
export function productsRouter(ctx) {
  const r = Router();
  r.get('/api/products', (_req, res) => res.json(ctx.products.list()));
  r.put('/api/products/active', (req, res) => {
    const product = ctx.products.setActive(String(req.body?.id || ''));
    ctx.logger.info('active product changed', { id: product.id });
    res.json({ ok: true, product });
  });
  r.post('/api/products', (req, res) => res.status(201).json({ ok: true, product: ctx.products.create(req.body) }));
  r.put('/api/products/:id', (req, res) => res.json({ ok: true, product: ctx.products.update(req.params.id, req.body) }));
  r.delete('/api/products/:id', (req, res) => {
    ctx.products.remove(req.params.id);
    res.json({ ok: true });
  });
  r.get('/api/production', (_req, res) => res.json(ctx.production.summary()));
  return r;
}
