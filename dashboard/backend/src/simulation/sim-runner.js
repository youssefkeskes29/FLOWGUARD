// SOURCE=sim: the simulated line in real time × speed factor, mode switchable (SET_MODE AS_IS | TO_BE).
//  * FlowGuard (DEMO): stands in for the prototype until it sends real sensor data. It feeds the line service
//    exactly like the prototype will: LineState + FlowGuard sensor telemetry (sync-bottle6, level-ibc).
//    This is the line the Unity twin mirrors.
//  * baseline: the same line without FlowGuard sensors (no pods, no bottle6 block): the dashboard is "blind".
//  * Scenarios: RUN_SCENARIO IBC_END | BOTTLE6, STOP_SCENARIO.
// Ticks every 100 ms, publishes every 1 s, then calls `onTick` (rules + suggestions).
import { LineSimulator } from './engine.js';
import { badRequest } from '../shared/errors.js';

export const SIM_SPEEDS = Object.freeze([1, 10, 60]);

export class SimRunner {
  /**
   * @param {object} deps
   * @param {import('../services/line-service.js').LineService} deps.line
   * @param {{seed:number, speed:number, mode?:'AS_IS'|'TO_BE'}} deps.options
   * @param {() => void} deps.onTick called after every 1 Hz publish
   * @param {() => void} deps.onReset called after RESET (clears services)
   * @param {object} deps.logger
   * @param {object} [deps.recipe]
   * @param {object} [deps.productChange] day-plan hooks for the drain between products
   * @param {() => ({productId:string, recipe:object})|null} [deps.productChange.next] other product of the day
   * @param {(productId: string|null) => void} [deps.productChange.done] the drain ended, the line runs this product
   */
  constructor({ line, options, onTick, onReset, logger, recipe, productChange = {} }) {
    this.line = line;
    this.productChange = productChange;
    this.onTick = onTick;
    this.onReset = onReset;
    this.logger = logger;
    this.kind = 'sim';
    this.speed = SIM_SPEEDS.includes(options.speed) ? options.speed : 1;
    this.sim = new LineSimulator({ seed: options.seed, mode: options.mode === 'AS_IS' ? 'AS_IS' : 'TO_BE', recipe });
    this.lastMs = Date.now();
    this.timers = [];
  }

  start() {
    this.lastMs = Date.now();
    this.timers.push(setInterval(() => this.guard('tick', () => this.tick()), 100));
    this.timers.push(setInterval(() => this.guard('publish', () => this.publish()), 1000));
    this.publish();
    this.logger.info('sim source started', { mode: this.sim.mode, seed: this.sim.seed, speed: this.speed });
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
  }

  // A throw inside a timer would kill the process; log it and keep the line running.
  guard(what, fn) {
    try {
      fn();
    } catch (err) {
      this.logger.error('sim step failed', { step: what, error: String(err.stack || err) });
    }
  }

  tick() {
    const now = Date.now();
    const dtReal = Math.min(1, (now - this.lastMs) / 1000);
    this.lastMs = now;
    this.sim.advance(dtReal * this.speed);
    this.drainEvents();
  }

  drainEvents() {
    for (const ev of this.sim.drain()) {
      if (ev.type === 'batch') this.line.ingestBatch(ev.payload);
      if (ev.type === 'productChanged') this.productChange.done?.(ev.payload.productId);
      if (ev.type === 'stopStarted') {
        this.line.ingestStopReason({ ts: this.sim.ts, src: 'sim', reason: ev.payload.reason, operator: 'sim', label: ev.payload.label, planned: ev.payload.planned, durS: ev.payload.durS });
      }
    }
  }

  publish() {
    for (const p of this.sim.pods()) this.line.ingestPod(p);
    this.line.ingestLine(this.sim.lineState());
    this.onTick();
  }

  /** Apply a SimCommand to the simulated line. */
  command(cmd, arg) {
    if (cmd === 'SET_SPEED') {
      const s = Number(arg);
      if (!SIM_SPEEDS.includes(s)) throw badRequest('BAD_SIM_COMMAND', 'SET_SPEED arg must be 1, 10 or 60');
      this.speed = s;
      return `speed ${s}×`;
    }
    if (cmd === 'INJECT_FAULT' && arg === 'PRODUCT_CHANGE') {
      // demo: start the drain now, then switch to the other product of the day plan
      const next = this.productChange.next?.();
      if (!next) throw badRequest('BAD_SIM_COMMAND', 'The day plan has no other product to change to.');
      if (!this.startProductChange(next.recipe, undefined, next.productId)) throw badRequest('BAD_SIM_COMMAND', 'A product change is already running.');
      return `drain between products started, then ${next.recipe.name}`;
    }
    let msg;
    try {
      msg = this.sim.command(cmd, arg);
    } catch (err) {
      throw badRequest('BAD_SIM_COMMAND', String(err.message || err));
    }
    if (cmd === 'RESET' || cmd === 'SET_MODE' || cmd === 'RUN_SCENARIO') this.onReset(); // a new line starts from an empty picture
    this.publish();
    return msg;
  }

  /**
   * Planned product change: drain (PLANNED CHANGEOVER stop) then `recipe` with a full IBC. False if one is running.
   * @param {object} recipe
   * @param {number} [drainS] default: line profile (1 h, site data)
   * @param {string|null} [productId]
   */
  startProductChange(recipe, drainS, productId = null) {
    const ok = this.sim.startProductChange(recipe, drainS, productId);
    if (ok) this.publish();
    return ok;
  }

  /** Follow the product being filled (Products page or end of a drain), from the next row. */
  setRecipe(recipe) {
    this.sim.setRecipe(recipe);
    this.publish();
  }

  shiftKpi() {
    return { current: this.sim.shiftSummary(), previous: this.sim.shiftHistory.slice(-10).reverse(), mode: this.sim.mode, seed: this.sim.seed, speed: this.speed };
  }

  info() {
    return { kind: 'sim', mode: this.sim.mode, speed: this.speed, seed: this.sim.seed, paused: this.sim.paused };
  }
}
