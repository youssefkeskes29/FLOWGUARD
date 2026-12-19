// Alert service: the alarm store (newest 400 instances) and the rules engine that drives it.
// One alert instance per code while its condition holds; re-raised as a new instance after it clears.
// Lifecycle (ISA-18.2-like) lives in domain/alarm-lifecycle.js, conditions in domain/alarm-rules.js.
import { TOPICS } from '../domain/contract.js';
import { evaluateAlarmRules } from '../domain/alarm-rules.js';
import { createAlert, updateActiveAlert, clearAlert, acknowledgeAlert } from '../domain/alarm-lifecycle.js';

const MAX_ALERTS = 400;

export class AlertService {
  /**
   * @param {object} deps
   * @param {import('../shared/event-bus.js').EventBus} deps.bus
   * @param {import('./line-service.js').LineService} deps.line
   */
  constructor({ bus, line }) {
    this.bus = bus;
    this.lineService = line;
    this.alerts = new Map(); // id -> Alert
    this.order = []; // ids, oldest first
    this.open = new Map(); // code -> id of the open (active) instance raised by the rules
    this.seq = 0;
    this.lastBatchId = null;
  }

  /** Clears the store (line reset). */
  clearStore() {
    this.alerts.clear();
    this.order = [];
  }

  /** Forgets rule state (open instances, last evaluated batch). */
  resetRules() {
    this.open.clear();
    this.lastBatchId = null;
  }

  /** Store or replace an alert and publish it. Also used for alerts received over MQTT. */
  upsert(a) {
    if (!this.alerts.has(a.id)) {
      this.order.push(a.id);
      if (this.order.length > MAX_ALERTS) this.alerts.delete(this.order.shift());
    }
    this.alerts.set(a.id, a);
    this.bus.publish(TOPICS.alert, a);
  }

  /** Acknowledge one alert (idempotent). Returns the alert, or null when the id is unknown. */
  ack(id, by = 'operator') {
    const a = this.alerts.get(id);
    if (!a) return null;
    if (acknowledgeAlert(a, by, new Date().toISOString())) this.bus.publish(TOPICS.alert, a);
    return a;
  }

  /** Acknowledge every unacknowledged alert; returns their ids. */
  ackAll(by = 'operator') {
    return this.view({ all: true })
      .filter((a) => !a.acknowledged)
      .map((a) => this.ack(a.id, by).id);
  }

  /** Newest first. `all: false` keeps alerts that are active or still unacknowledged. */
  view({ all = true } = {}) {
    const list = this.order.map((id) => this.alerts.get(id)).filter(Boolean).reverse();
    return all ? list : list.filter((a) => a.active || !a.acknowledged);
  }

  /** Run every alarm rule against the current line and apply the results. */
  evaluate() {
    const line = this.lineService.line;
    if (!line) return;
    const pods = this.lineService.pods;
    const { conditions, lastBatchId } = evaluateAlarmRules({
      line,
      podValues: (id) => pods.values(id),
      podFresh: (id) => pods.isFresh(id),
      lastBatch: this.lineService.batches.last(1)[0],
      lastBatchId: this.lastBatchId,
    });
    this.lastBatchId = lastBatchId;
    for (const c of conditions) this.apply(c);
  }

  apply({ code, raise, clear, spec, enabled, event, quietUpdate }) {
    const openId = this.open.get(code);
    const open = openId ? this.alerts.get(openId) : null;
    if (!enabled) {
      if (open && open.active) this.clear(open);
      return;
    }
    if (raise && spec) {
      if (open && open.active) {
        if (updateActiveAlert(open, spec, { event, quietUpdate })) this.upsert(open);
        return;
      }
      this.seq += 1;
      const a = createAlert(code, `${code}-${this.seq}`, spec);
      this.open.set(code, a.id);
      this.upsert(a);
      return;
    }
    if (clear && open && open.active) this.clear(open);
  }

  clear(a) {
    clearAlert(a, this.lineService.clockTs());
    this.open.delete(a.code);
    this.upsert(a);
  }
}
