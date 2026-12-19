// Time and number helpers shared across layers. Wall-clock reads go through `nowMs()` so tests can see them.

export const nowMs = () => Date.now();
export const nowIso = () => new Date().toISOString();

/** Whole seconds since `wallMs`, or null when it never happened (0 / null). */
export const ageS = (wallMs, now = Date.now()) => (wallMs ? Math.round((now - wallMs) / 1000) : null);

/** Parse a query/body number and clamp it; fall back to `dflt` when it is not a finite number. */
export function clampNum(v, lo, hi, dflt) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
}

export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(x) ? x : lo));
export const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
export const r1 = (x) => Math.round(x * 10) / 10;
export const r2 = (x) => Math.round(x * 100) / 100;
export const r3 = (x) => Math.round(x * 1000) / 1000;
