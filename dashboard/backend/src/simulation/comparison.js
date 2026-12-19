// Headless baseline vs FlowGuard runs: the simulator in both modes with the same seed, N shifts each.
// Deterministic for a given (seed, shifts), so results are cached in memory (CPU-bound, ~100 ms per shift).
import { LineSimulator, SIM_SHIFT_S } from './engine.js';
import { summarizeShifts } from '../domain/impact.js';

const RUN_START_MS = Date.UTC(2026, 10, 2, 6, 0, 0); // fixed start → identical timestamps run to run
const cache = new Map();

function runMode(mode, seed, shifts) {
  const sim = new LineSimulator({ seed, mode, startMs: RUN_START_MS });
  for (let i = 0; i < shifts; i++) {
    sim.advance(SIM_SHIFT_S);
    sim.drain();
  }
  return summarizeShifts(mode, sim.shiftHistory, shifts);
}

/** @returns {{seed:number, shifts:number, modes:{AS_IS:object, TO_BE:object}}} */
export function runComparison({ seed = 1407, shifts = 10 } = {}) {
  const key = `${seed}:${shifts}`;
  if (cache.has(key)) return cache.get(key);
  const result = { seed, shifts, modes: { AS_IS: runMode('AS_IS', seed, shifts), TO_BE: runMode('TO_BE', seed, shifts) } };
  cache.set(key, result);
  return result;
}
