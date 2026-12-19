// Production log: how long each product ran and how many bottles it made, from consecutive LineStates.
// Bottles come from FlowGuard's outfeed counter (counters.output), because the HMI output counter reads 0.
// In memory only (like the rest of the history); a restart starts a new log.

export class ProductionService {
  /** @param {{ products: import('./product-service.js').ProductService }} deps */
  constructor({ products }) {
    this.products = products;
    this.reset();
  }

  reset() {
    this.rows = new Map(); // productId → { runS, stopS, bottles, spills, energyWh, litres, batches, firstTs, lastTs }
    this.prev = null;
    this.runs = []; // product changes: { productId, fromTs, toTs }
  }

  row(id) {
    if (!this.rows.has(id)) this.rows.set(id, { runS: 0, stopS: 0, bottles: 0, spills: 0, batches: 0, firstTs: null, lastTs: null });
    return this.rows.get(id);
  }

  /** Fold one LineState into the log. */
  ingest(state) {
    const id = this.products.activeId;
    const r = this.row(id);
    const prev = this.prev;
    this.prev = { ts: state.ts, output: state.counters?.output ?? 0, spills: state.counters?.spillsShift ?? 0, state: state.state, id };
    r.firstTs ??= state.ts;
    r.lastTs = state.ts;
    const last = this.runs[this.runs.length - 1];
    if (!last || last.productId !== id) {
      if (last) last.toTs = state.ts;
      this.runs.push({ productId: id, fromTs: state.ts, toTs: null });
    }
    if (!prev) return;
    const dt = (Date.parse(state.ts) - Date.parse(prev.ts)) / 1000;
    if (!(dt > 0 && dt < 600)) return;
    if (prev.state === 'RUNNING') r.runS += dt;
    else r.stopS += dt;
    // counters restart with a new shift: only count positive steps
    const dOut = this.prev.output - prev.output;
    if (dOut > 0) r.bottles += dOut;
    const dSp = this.prev.spills - prev.spills;
    if (dSp > 0) r.spills += dSp;
  }

  onBatch() {
    this.row(this.products.activeId).batches += 1;
  }

  summary() {
    const byId = new Map(this.products.products.map((p) => [p.id, p]));
    const rows = [...this.rows.entries()].map(([id, r]) => {
      const p = byId.get(id);
      const hours = r.runS / 3600;
      return {
        productId: id,
        name: p?.name ?? id,
        volumeMl: p?.volumeMl ?? null,
        runS: Math.round(r.runS),
        stopS: Math.round(r.stopS),
        bottles: r.bottles,
        batches: r.batches,
        spills: r.spills,
        litres: p ? Math.round(((r.bottles * p.volumeMl) / 1000) * 10) / 10 : null,
        bottlesPerHour: hours > 0.01 ? Math.round(r.bottles / hours) : 0,
        avgCycleS: r.batches > 0 ? Math.round((r.runS / r.batches) * 10) / 10 : null,
        firstTs: r.firstTs,
        lastTs: r.lastTs,
      };
    });
    return { activeId: this.products.activeId, rows, runs: this.runs.slice(-50) };
  }
}
