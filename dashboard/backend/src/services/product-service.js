// Product catalogue + active product. Stored in one JSON file (data/products.json), written atomically.
// The active product is chosen in the dashboard by the operator (it mirrors what they selected on the HMI);
// it drives the simulator recipe and the per-product production log. Nothing is sent to the PLC.
import fs from 'node:fs';
import path from 'node:path';
import { derive, SEED_PRODUCTS, slug, validateProduct } from '../domain/products.js';
import { badRequest, conflict, notFound } from '../shared/errors.js';

export const PRODUCT_TOPIC = 'flowguard/product/active';
export const MAX_PRODUCTS = 40;

export class ProductService {
  /**
   * @param {{ file: string|null, bus: import('../shared/event-bus.js').EventBus, logger: object }} deps
   * file = null keeps everything in memory (tests).
   */
  constructor({ file, bus, logger }) {
    this.file = file;
    this.bus = bus;
    this.logger = logger;
    this.listeners = [];
    const loaded = this.load();
    this.products = loaded.products;
    this.activeId = loaded.activeId;
  }

  load() {
    const seed = { products: SEED_PRODUCTS.map((p) => ({ ...p })), activeId: SEED_PRODUCTS[0].id };
    if (!this.file || !fs.existsSync(this.file)) return seed;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      // tempMinC / tempMaxC were removed: old files may still carry them
      const products = (raw.products || []).filter((p) => p && p.id && !validateProduct(p).errors).map(({ tempMinC, tempMaxC, ...p }) => p);
      if (!products.length) return seed;
      const activeId = products.some((p) => p.id === raw.activeId) ? raw.activeId : products[0].id;
      return { products, activeId };
    } catch (err) {
      this.logger.warn('products file unreadable, using the seed', { file: this.file, error: String(err) });
      return seed;
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ activeId: this.activeId, products: this.products }, null, 2));
    fs.renameSync(tmp, this.file);
  }

  view(p) {
    return { ...p, derived: derive(p), active: p.id === this.activeId };
  }

  list() {
    return { activeId: this.activeId, products: this.products.map((p) => this.view(p)) };
  }

  active() {
    return this.products.find((p) => p.id === this.activeId) ?? this.products[0];
  }

  get(id) {
    const p = this.products.find((x) => x.id === id);
    if (!p) throw notFound('PRODUCT_NOT_FOUND', `No product "${id}".`);
    return p;
  }

  create(body) {
    if (this.products.length >= MAX_PRODUCTS) throw conflict('TOO_MANY_PRODUCTS', `At most ${MAX_PRODUCTS} products.`);
    const { product, errors } = validateProduct(body);
    if (errors) throw badRequest('BAD_PRODUCT', 'Some fields are not valid.', { fields: errors });
    this.assertUniqueName(product.name);
    let id = slug(product.name);
    for (let i = 2; this.products.some((p) => p.id === id); i++) id = `${slug(product.name)}-${i}`;
    const p = { id, ...product };
    this.products.push(p);
    this.save();
    return this.view(p);
  }

  update(id, body) {
    const cur = this.get(id);
    const { product, errors } = validateProduct({ ...cur, ...body });
    if (errors) throw badRequest('BAD_PRODUCT', 'Some fields are not valid.', { fields: errors });
    if (product.name !== cur.name) this.assertUniqueName(product.name, id);
    Object.assign(cur, product);
    this.save();
    if (id === this.activeId) this.notify();
    return this.view(cur);
  }

  remove(id) {
    this.get(id);
    if (id === this.activeId) throw conflict('PRODUCT_ACTIVE', 'This product is running. Select another product first.');
    this.products = this.products.filter((p) => p.id !== id);
    this.save();
  }

  setActive(id) {
    this.get(id);
    if (id !== this.activeId) {
      this.activeId = id;
      this.save();
      this.notify();
    }
    return this.view(this.active());
  }

  assertUniqueName(name, exceptId) {
    if (this.products.some((p) => p.id !== exceptId && p.name.toLowerCase() === name.toLowerCase())) {
      throw conflict('PRODUCT_EXISTS', `A product called "${name}" already exists.`);
    }
  }

  /** @param {(p: object) => void} fn called when the active product (or its recipe) changes */
  onActiveChange(fn) {
    this.listeners.push(fn);
  }

  notify() {
    const p = this.active();
    for (const fn of this.listeners) fn(p);
    this.bus.publish(PRODUCT_TOPIC, { ts: new Date().toISOString(), src: 'dashboard', product: this.view(p) });
  }
}
