// Fake FlowGuard prototype: publishes the two FlowGuard sensors exactly as the ESP32 must,
// so the gateway → backend → dashboard → twin path can be tested before the hardware exists.
//
// Usage:
//   node tools/fake-pod.js [--url mqtt://localhost:1883] [--rate 1] [--scenario normal|bottle6|ibc-low]
// Publishes, with src "pod":
//   flowguard/pod/sync-bottle6/telemetry  { present: 0|1, blocked: 0|1, fills: <count>, missing: <count> }
//   flowguard/pod/level-ibc/telemetry     { distanceCm, levelPct, litres, tempC }   (tempC = DS18B20 probe in the IBC)
// The pump, conveyor and air pressure are fixed machine settings: nothing is published for them.
import mqtt from 'mqtt';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]?.startsWith('--') || arr[i + 1] === undefined ? 'true' : arr[i + 1]]] : acc), []),
);
const url = args.url || process.env.MQTT_URL || 'mqtt://localhost:1883';
const rate = Math.max(0.2, Math.min(10, Number(args.rate || 1)));
const scenario = args.scenario || 'normal';
const CYCLE_S = 18; // owner configuration for STANDARD 650 ML
const LITRES_PER_FILL = 3.9; // 6 × 650 ml

const client = mqtt.connect(url, { clientId: `fake-proto-${Math.random().toString(16).slice(2, 8)}`, reconnectPeriod: 2000 });
const g = () => (Math.random() + Math.random() + Math.random() - 1.5) * 0.8;

let t = 0;
let litres = scenario === 'ibc-low' ? 160 : 950;
let fills = 0;
let missing = 0;
let blockedUntil = -1;
let tempC = 22;

function tick() {
  const prev = t;
  t += 1 / rate;
  const inCycle = t % CYCLE_S;
  // row complete at 4 s: the sync sensor sees bottle 6 (or, scenario bottle6, sees nothing every 5th row)
  const rowDone = prev % CYCLE_S < 4 && inCycle >= 4;
  if (rowDone) {
    const row = Math.floor(t / CYCLE_S);
    if (scenario === 'bottle6' && row % 5 === 4) {
      missing += 1;
      blockedUntil = t + 5; // filling held for 5 s, then bottle 6 arrives
    }
  }
  const blocked = t < blockedUntil;
  // a fill is confirmed when the nozzles go down with bottle 6 in place
  const fillNow = (rowDone && !blocked) || (blockedUntil > 0 && prev < blockedUntil && t >= blockedUntil);
  if (fillNow) {
    fills += 1;
    litres = Math.max(0, litres - LITRES_PER_FILL);
    if (litres < 5) litres = 1000; // IBC changed
  }
  const present = !blocked && inCycle >= 4 && inCycle < 16.5 ? 1 : 0;
  const ts = new Date().toISOString();
  const pub = (podId, values, unit) =>
    client.publish(`flowguard/pod/${podId}/telemetry`, JSON.stringify({ ts, src: 'pod', podId, values, unit, rssi: -60 + Math.round(g() * 5) }));
  pub('sync-bottle6', { present, blocked: blocked ? 1 : 0, fills, missing }, { present: 'bool', blocked: 'bool', fills: 'count', missing: 'count' });
  tempC += (22 - tempC) / 3600 / rate; // slowly towards the workshop temperature
  pub('level-ibc', { distanceCm: r(12 + (100 - litres / 10), 1), levelPct: r(litres / 10, 1), litres: r(litres, 1), tempC: r(tempC + g() * 0.1, 1) }, { distanceCm: 'cm', levelPct: '%', litres: 'L', tempC: '°C' });
}

client.on('connect', () => {
  console.log(`fake prototype → ${url}: sync-bottle6 + level-ibc at ${rate} Hz, scenario ${scenario}`);
  setInterval(tick, 1000 / rate);
});
client.on('error', (e) => console.error('mqtt error', e.message));
process.on('SIGINT', () => client.end(true, () => process.exit(0)));

function r(x, d) {
  return Math.round(x * 10 ** d) / 10 ** d;
}
