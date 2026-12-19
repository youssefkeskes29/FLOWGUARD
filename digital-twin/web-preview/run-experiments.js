#!/usr/bin/env node
/* FlowGuard experiment runner (Node, no install needed).
 * Usage:  node run-experiments.js [replications] [shiftsPerReplication]
 * Writes ../experiments/flowguard-experiments-raw.csv and -summary.csv (comma separated, dot decimals).
 * Same plan as unity-project/Assets/FlowGuard/Scripts/ExperimentRunner.cs (scenarios.json).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { Engine, defaultParams } = require('./engine.js');

const plan = JSON.parse(fs.readFileSync(path.join(__dirname, 'scenarios.json'), 'utf8'));
const R = +process.argv[2] || plan.replications;
const S = +process.argv[3] || plan.shiftsPerReplication;
const outDir = path.join(__dirname, '..', 'experiments');
fs.mkdirSync(outDir, { recursive: true });

const REASONS = ['CHANGEOVER', 'OTHER', 'JAM', 'NO_BOTTLES', 'CLEANING', 'SPILL', 'IBC_CHANGE', 'MAINTENANCE'];
const METRICS = ['availability', 'performance', 'quality', 'oee', 'bottles', 'spills', 'productLostL', 'downtimeMin', 'downtimeHPerMonth', 'energyWhPerBottle'];

function buildParams(sc) {
  const p = defaultParams();
  Object.assign(p, sc.p || {});
  Object.assign(p[sc.mode], sc.m || {});
  return p;
}

function runShift(e, fault) {
  const n = e.shiftNo;
  if (fault) { e.step(fault.atS - e.t); e.inject(fault.name); }
  let guard = 0;
  while (e.shiftNo === n && guard++ < 10) e.step(e.p.shiftS - e.t);
}

const raw = ['scenario,name,mode,replication,seed,' + METRICS.join(',') + ',' + REASONS.map(r => 'stopMin_' + r).join(',')];
const summary = ['scenario,name,mode,n,' + METRICS.map(m => m + '_mean,' + m + '_ci95').join(',')];
const f = (x) => (Math.round(x * 1000) / 1000).toString();

for (const sc of plan.scenarios) {
  const perRep = [];
  for (let r = 0; r < R; r++) {
    const seed = plan.baseSeed + r;               // common random numbers across scenarios
    const e = new Engine(buildParams(sc));
    e.reset(seed, sc.mode);
    const shifts = [];
    e.on('shift', (s) => shifts.push(s));
    for (let s = 0; s < S; s++) runShift(e, sc.fault);
    const avg = {};
    for (const m of METRICS) avg[m] = shifts.reduce((a, s) => a + s[m], 0) / shifts.length;
    const stop = {};
    for (const rs of REASONS) stop[rs] = shifts.reduce((a, s) => a + (s.stopMin[rs] || 0), 0) / shifts.length;
    perRep.push(avg);
    raw.push([sc.id, '"' + sc.name + '"', sc.mode, r, seed, ...METRICS.map(m => f(avg[m])), ...REASONS.map(rs => f(stop[rs]))].join(','));
  }
  const cells = METRICS.map((m) => {
    const xs = perRep.map((a) => a[m]);
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, xs.length - 1));
    return f(mean) + ',' + f(1.96 * sd / Math.sqrt(xs.length));
  });
  summary.push([sc.id, '"' + sc.name + '"', sc.mode, R, ...cells].join(','));
  const s0 = perRep.reduce((a, x) => a + x.availability, 0) / R;
  const sp = perRep.reduce((a, x) => a + x.spills, 0) / R;
  const dt = perRep.reduce((a, x) => a + x.downtimeHPerMonth, 0) / R;
  console.log(`${sc.id.padEnd(4)} ${sc.name.padEnd(56)} A=${s0.toFixed(1)}%  spills/day=${sp.toFixed(2)}  downtime=${dt.toFixed(1)} h/month`);
}

fs.writeFileSync(path.join(outDir, 'flowguard-experiments-raw.csv'), raw.join('\n') + '\n');
fs.writeFileSync(path.join(outDir, 'flowguard-experiments-summary.csv'), summary.join('\n') + '\n');
console.log('\nWrote ' + path.join(outDir, 'flowguard-experiments-summary.csv'));
