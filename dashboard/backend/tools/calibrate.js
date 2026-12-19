// Runs the simulator headless for N shifts in both modes with the same seed and prints the KPIs.
// Usage: node tools/calibrate.js [shifts=5] [seed=99]
import { runComparison } from '../src/simulation/comparison.js';
const shifts = Number(process.argv[2] || 5);
const seed = Number(process.argv[3] || 99);
const t0 = Date.now();
const r = runComparison({ seed, shifts });
for (const m of ['AS_IS', 'TO_BE']) {
  const s = r.modes[m];
  console.log(m, JSON.stringify({ avail: s.availability, oee: s.oee, spillsPerShift: s.spillsPerShift, bottlesPerShift: s.bottlesPerShift, ibcChanges: s.ibcChangesPerShift, dry: s.dryRunsPerShift, downtimeH: s.downtimeHoursPerShift }));
  console.log('   downtime by reason (min/shift):', JSON.stringify(s.downtimeMinByReason));
}
console.log('elapsed ms', Date.now() - t0);
