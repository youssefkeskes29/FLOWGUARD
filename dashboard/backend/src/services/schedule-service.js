// Day plan set by the owner: the line fills two products per day. The first product runs in the
// morning; at `changeAt` the machine is drained and rinsed between products for `drainMin` (1 h, site data:
// "il existe une pause de vidange de la machine entre les produits, 1 hour"), then the second product runs.
// Replaces the weekly slot planner (the Planning page is gone, so the planned-vs-done stats went with it).
//
// What it is used for:
//  * "now": which step of the day we are in (FIRST / DRAIN / SECOND), what comes next, minutes left;
//  * the product being filled follows the plan:
//      - start of the day (or server start before changeAt): the first product is selected directly (the line
//        starts the day clean, no drain is simulated);
//      - at changeAt, SOURCE=sim: the simulator runs the drain as a PLANNED CHANGEOVER stop and only switches the
//        recipe (with a full IBC of the new product) when the drain ends (engine.startProductChange);
//      - at changeAt, SOURCE=mqtt (real sensors): nothing is simulated, the drain is shown as planned info only;
//        the active product switches to the second one when the drain window ends (the operator loads its recipe).
// Stored in data/schedule.json (written atomically). Times "HH:MM", local wall-clock time.
import fs from 'node:fs';
import path from 'node:path';
import { badRequest } from '../shared/errors.js';
import { val } from '../domain/line-profile.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Drain + rinse between the two products, minutes (site). */
export const DRAIN_MIN = val('productDrainS') / 60;

/** Example day plan (seed): STANDARD 650 ML in the morning, DISH SOAP 900 ML after the 12:00 drain. */
export const SEED_PLAN = Object.freeze({ firstId: 'standard-650', secondId: 'dish-soap-900-ml', changeAt: '12:00' });

export class ScheduleService {
  /**
   * @param {object} deps
   * @param {string|null} deps.file
   * @param {import('./product-service.js').ProductService} deps.products
   * @param {object} deps.logger
   * @param {() => Date} [deps.clock]
   * @param {() => ({active:boolean, nextProduct:string, leftMin:number}|null|undefined)} [deps.live]
   *   LineState.changeover of the line (a drain started by the demo command shows up in `now`)
   * @param {((productId: string, drainMin: number) => boolean)|null} [deps.startChange]
   *   simulator hook: starts the drain, returns true when it is simulated (SOURCE=sim)
   */
  constructor({ file, products, logger, clock = () => new Date(), live = () => null, startChange = null }) {
    this.file = file;
    this.products = products;
    this.logger = logger;
    this.clock = clock;
    this.live = live;
    this.startChange = startChange;
    const loaded = this.load();
    Object.assign(this, loaded);
    this.drainMin = DRAIN_MIN;
    this.dayKey = null; // day the plan was last applied
    this.changeDone = false; // today's change already started / applied
  }

  load() {
    const seed = { ...SEED_PLAN, updatedAt: null, updatedBy: 'example plan' };
    if (!this.file || !fs.existsSync(this.file)) return seed;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const v = this.validate(raw); // old weekly-slot files have no firstId → seed
      if (v.errors) return seed;
      return { ...v.plan, updatedAt: raw.updatedAt ?? null, updatedBy: raw.updatedBy ?? 'owner' };
    } catch (err) {
      this.logger.warn('schedule file unreadable, using the example plan', { file: this.file, error: String(err) });
      return seed;
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    const { firstId, secondId, changeAt, drainMin, updatedAt, updatedBy } = this;
    fs.writeFileSync(tmp, JSON.stringify({ firstId, secondId, changeAt, drainMin, updatedAt, updatedBy }, null, 2));
    fs.renameSync(tmp, this.file);
  }

  known(id) {
    return this.products.products.some((p) => p.id === id);
  }

  /** Validate { firstId, secondId|null, changeAt } → { plan } or { errors: {field: message} }. */
  validate(body) {
    const b = body && typeof body === 'object' ? body : {};
    const errors = {};
    const firstId = typeof b.firstId === 'string' ? b.firstId : '';
    const secondId = b.secondId === null || b.secondId === undefined || b.secondId === '' ? null : String(b.secondId);
    const changeAt = b.changeAt === undefined || b.changeAt === null || b.changeAt === '' ? SEED_PLAN.changeAt : String(b.changeAt);
    if (!this.known(firstId)) errors.firstId = 'Unknown product.';
    if (secondId !== null) {
      if (!this.known(secondId)) errors.secondId = 'Unknown product.';
      else if (secondId === firstId) errors.secondId = 'Choose a different product from the first one.';
    }
    if (!HHMM.test(changeAt)) errors.changeAt = 'Time as HH:MM.';
    else if (toMin(changeAt) + DRAIN_MIN >= 24 * 60) errors.changeAt = `The ${DRAIN_MIN} min drain must end before midnight.`;
    return Object.keys(errors).length ? { errors } : { plan: { firstId, secondId, changeAt } };
  }

  /** Replace the plan. body = { by, firstId, secondId, changeAt } */
  update(body) {
    const v = this.validate(body);
    if (v.errors) throw badRequest('BAD_SCHEDULE', 'The day plan is not valid.', { fields: v.errors });
    Object.assign(this, v.plan);
    this.updatedAt = new Date().toISOString();
    this.updatedBy = typeof body?.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 40) : 'owner';
    this.save();
    this.dayKey = null; // re-apply the new plan to today
    this.tick();
    return this.view();
  }

  name(productId) {
    return this.products.products.find((p) => p.id === productId)?.name ?? productId;
  }

  /** Where the day is now: FIRST product, DRAIN between products, SECOND product. */
  now() {
    const d = this.clock();
    const m = d.getHours() * 60 + d.getMinutes();
    const c = toMin(this.changeAt);
    const first = this.name(this.firstId);
    const second = this.secondId ? this.name(this.secondId) : null;
    // a drain running on the line (demo command, or the plan in the simulator) wins over the clock
    const live = this.live?.();
    if (live && live.active) {
      return { step: 'DRAIN', product: this.products.active()?.name ?? first, nextProduct: live.nextProduct, drainLeftMin: live.leftMin, changeInMin: null };
    }
    if (!second) return { step: 'FIRST', product: first, nextProduct: null, drainLeftMin: null, changeInMin: null };
    if (m < c) return { step: 'FIRST', product: first, nextProduct: second, drainLeftMin: null, changeInMin: c - m };
    // the simulator (speed > 1) may finish the drain before the wall clock: the line already fills the second product
    if (m < c + this.drainMin && this.products.activeId === this.secondId) return { step: 'SECOND', product: second, nextProduct: null, drainLeftMin: null, changeInMin: null };
    if (m < c + this.drainMin) return { step: 'DRAIN', product: first, nextProduct: second, drainLeftMin: c + this.drainMin - m, changeInMin: null };
    return { step: 'SECOND', product: second, nextProduct: null, drainLeftMin: null, changeInMin: null };
  }

  setActive(id, why) {
    if (id && id !== this.products.activeId && this.known(id)) {
      this.products.setActive(id);
      this.logger.info('product changed by the day plan', { product: id, why });
    }
  }

  /** Apply the plan to the line (called every 15 s and after an update). */
  tick() {
    const d = this.clock();
    const key = dateKey(d);
    const m = d.getHours() * 60 + d.getMinutes();
    const c = toMin(this.changeAt);
    if (this.dayKey !== key) {
      // new day (or server start / new plan): pick the product of the current step directly, no drain simulated
      this.dayKey = key;
      this.changeDone = false;
      if (!this.secondId || m < c) this.setActive(this.firstId, 'start of the day');
      else if (m >= c + this.drainMin) {
        this.setActive(this.secondId, 'after the change time');
        this.changeDone = true;
      }
    }
    if (!this.secondId || this.changeDone || m < c) return;
    if (m < c + this.drainMin) {
      // the drain window: the simulator runs the drain (the recipe switches when it ends)
      if (this.startChange && this.products.activeId !== this.secondId) {
        if (this.startChange(this.secondId, c + this.drainMin - m)) this.logger.info('product change started by the day plan', { to: this.secondId });
        this.changeDone = true;
      }
      return; // real sensors: shown as planned info only
    }
    // drain window over (SOURCE=mqtt): the operator has loaded the second recipe
    this.setActive(this.secondId, 'drain over');
    this.changeDone = true;
  }

  /** The other product of the day (demo PRODUCT_CHANGE): first → second, second → first. Null when none. */
  otherProduct(activeId = this.products.activeId) {
    if (activeId === this.secondId) return this.firstId;
    if (this.secondId) return this.secondId;
    return activeId !== this.firstId ? this.firstId : null;
  }

  view() {
    return {
      firstId: this.firstId,
      secondId: this.secondId,
      changeAt: this.changeAt,
      drainMin: this.drainMin,
      first: { id: this.firstId, name: this.name(this.firstId) },
      second: this.secondId ? { id: this.secondId, name: this.name(this.secondId) } : null,
      now: this.now(),
      updatedAt: this.updatedAt,
      updatedBy: this.updatedBy,
    };
  }
}
