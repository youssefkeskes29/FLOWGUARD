// Line service: the current LineState, its history ring buffer, recent batches, stop reasons and the pod
// registry. Every ingest publishes the contract envelope on the event bus. No database: ring buffers only
// (history 7200 points ≈ 2 h at 1 Hz).
import { TOPICS } from '../domain/contract.js';
import { RingBuffer } from '../shared/ring-buffer.js';

export class LineService {
  /**
   * @param {object} deps
   * @param {import('../shared/event-bus.js').EventBus} deps.bus
   * @param {import('../integrations/iot/pod-registry.js').PodRegistry} deps.pods
   */
  constructor({ bus, pods }) {
    this.bus = bus;
    this.pods = pods;
    /** @type {import('../domain/contract.js').LineState|null} */
    this.line = null;
    this.lineWallMs = 0;
    this.batches = new RingBuffer(300);
    this.history = new RingBuffer(7200);
    this.stopReasons = new RingBuffer(200);
  }

  reset() {
    this.line = null;
    this.batches.clear();
    this.history.clear();
    this.stopReasons.clear();
    this.pods.reset();
  }

  ingestLine(state) {
    this.line = state;
    this.lineWallMs = Date.now();
    this.history.push({
      ts: state.ts,
      state: state.state,
      availability: state.kpi?.availability,
      quality: state.kpi?.quality,
      oee: state.kpi?.oee,
      ibcPct: state.ibc?.levelPct,
      ibcL: state.ibc?.litres,
      tempC: state.ibc?.tempC ?? undefined,
      output: state.counters?.output,
      spills: state.counters?.spillsShift,
      syncBlocks: state.counters?.syncBlocksShift,
      productL: state.consumption?.productLitres,
    });
    this.bus.publish(TOPICS.lineState, state);
  }

  /** Pod telemetry; minimally shaped payloads are counted as rejected. */
  ingestPod(t) {
    if (!t || typeof t.podId !== 'string' || typeof t.values !== 'object') {
      this.bus.stats.rejected += 1;
      return false;
    }
    if (!this.pods.accept(t)) return false;
    this.bus.publish(TOPICS.podTelemetry(t.podId), t);
    return true;
  }

  ingestBatch(b) {
    this.batches.push(b);
    this.bus.publish(TOPICS.batch, b);
  }

  ingestStopReason(r) {
    this.stopReasons.push(r);
    this.bus.publish(TOPICS.stopReason, r);
  }

  /** Timestamp for operator events: the line's clock when known (sim time), else wall clock. */
  clockTs() {
    return this.line?.ts || new Date().toISOString();
  }

  /** History points within `minutes` of the newest one, down-sampled to at most `max`. */
  historyWindow(minutes, max) {
    const items = this.history.last();
    if (!items.length) return [];
    const end = Date.parse(items[items.length - 1].ts);
    let points = items.filter((p) => Date.parse(p.ts) >= end - minutes * 60000);
    if (points.length > max) {
      const step = points.length / max;
      points = Array.from({ length: max }, (_, i) => points[Math.floor(i * step)]);
    }
    return points;
  }
}
