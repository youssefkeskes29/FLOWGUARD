// Pod registry: latest reading, short history and liveness per podId.
//   online  = a reading within `staleAfterMs` (default 5 s)
//   stale   = had readings, none recently
//   offline = never seen since start / reset
// A real reading (src != "sim") wins over the simulator for `simYieldMs` (10 s), so a clip-on pod can be
// plugged in while the simulator runs. No I/O; `sweep()` reports status transitions for logging.
import { RingBuffer } from '../../shared/ring-buffer.js';

export class PodRegistry {
  /**
   * @param {object} opts
   * @param {readonly string[]} opts.podIds pods listed even before they report
   * @param {number} [opts.staleAfterMs]
   * @param {number} [opts.simYieldMs]
   * @param {number} [opts.historyCap]
   */
  constructor({ podIds, staleAfterMs = 5000, simYieldMs = 10000, historyCap = 180 }) {
    this.staleAfterMs = staleAfterMs;
    this.simYieldMs = simYieldMs;
    this.historyCap = historyCap;
    this.pods = new Map(); // podId -> { latest, history, lastWallMs, src, lastStatus }
    for (const id of podIds) this.pods.set(id, this.empty());
  }

  empty() {
    return { latest: null, history: new RingBuffer(this.historyCap), lastWallMs: 0, src: null, lastStatus: 'offline' };
  }

  /**
   * Record a telemetry message. Returns false when it was ignored (simulated reading while a real pod is live).
   * @param {import('../../domain/contract.js').PodTelemetry} t
   */
  accept(t, now = Date.now()) {
    let p = this.pods.get(t.podId);
    if (!p) {
      p = this.empty();
      this.pods.set(t.podId, p);
    }
    if (t.src === 'sim' && p.src && p.src !== 'sim' && now - p.lastWallMs < this.simYieldMs) return false;
    p.latest = t;
    p.src = t.src;
    p.lastWallMs = now;
    p.history.push({ ts: t.ts, values: t.values });
    return true;
  }

  status(p, now = Date.now()) {
    return !p.latest ? 'offline' : now - p.lastWallMs < this.staleAfterMs ? 'online' : 'stale';
  }

  /** Latest values of a pod, or undefined. */
  values(podId) {
    return this.pods.get(podId)?.latest?.values;
  }

  /** True when the pod reported within the stale timeout. */
  isFresh(podId, now = Date.now()) {
    const p = this.pods.get(podId);
    return !!p?.latest && now - p.lastWallMs < this.staleAfterMs;
  }

  /** Newest `n` history points ({ ts, values }) of a pod. */
  history(podId, n) {
    return this.pods.get(podId)?.history.last(n) ?? [];
  }

  /** Shape served under `pods` by GET /api/state. */
  view({ history = 60 } = {}, now = Date.now()) {
    return [...this.pods.entries()].map(([podId, p]) => ({
      podId,
      src: p.src,
      status: this.status(p, now),
      ageS: p.latest ? Math.round((now - p.lastWallMs) / 1000) : null,
      latest: p.latest,
      history: p.history.last(history),
    }));
  }

  /** Counts per status. */
  summary(now = Date.now()) {
    const s = { online: 0, stale: 0, offline: 0 };
    for (const p of this.pods.values()) s[this.status(p, now)] += 1;
    return s;
  }

  /** Status changes since the previous sweep: [{ podId, from, to, src }]. */
  sweep(now = Date.now()) {
    const changes = [];
    for (const [podId, p] of this.pods) {
      const to = this.status(p, now);
      if (to !== p.lastStatus) changes.push({ podId, from: p.lastStatus, to, src: p.src });
      p.lastStatus = to;
    }
    return changes;
  }

  reset() {
    for (const p of this.pods.values()) {
      p.latest = null;
      p.history.clear();
      p.lastWallMs = 0;
      p.lastStatus = 'offline';
    }
  }
}
