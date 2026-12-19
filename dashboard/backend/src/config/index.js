// Environment → validated, frozen configuration. The only module that reads process.env.
// Defaults and lenient fallbacks match the documented behaviour (dashboard/README.md); a value that cannot
// be used at all (e.g. PORT=abc) throws ConfigError so the process exits at boot with a clear message.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SIM_SPEEDS = [1, 10, 60];
const LOG_LEVELS = ['debug', 'info', 'warn', 'error'];

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

const int = (raw, name, { min, max, dflt }) => {
  if (raw === undefined || raw === '') return dflt;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new ConfigError(`${name} must be an integer in ${min}..${max} (got "${raw}")`);
  return n;
};

/**
 * @param {Record<string, string|undefined>} [env]
 * @returns {{config: Readonly<AppConfig>, warnings: string[]}}
 *
 * @typedef {object} AppConfig
 * @property {number} port
 * @property {'sim'|'mqtt'} source
 * @property {string} logLevel
 * @property {{url:string, mirror:boolean, podStaleMs:number}} mqtt
 * @property {{seed:number, speed:number}} sim
 * @property {{dir:string, exe:string}} twin
 * @property {string} frontendDist
 * @property {string} snapshotFile
 * @property {string|null} productsFile  null = in memory only
 * @property {string|null} settingsFile  machine settings entered by the owner (null = memory)
 * @property {string|null} scheduleFile  weekly plan of the owner (null = memory)
 */
export function loadConfig(env = process.env) {
  const warnings = [];
  const rawSource = (env.SOURCE || 'sim').toLowerCase();
  if (rawSource !== 'sim' && rawSource !== 'mqtt') warnings.push(`SOURCE="${env.SOURCE}" is not sim|mqtt: using sim`);
  const source = rawSource === 'mqtt' ? 'mqtt' : 'sim';

  const speed = Number(env.SIM_SPEED || 1);
  if (!SIM_SPEEDS.includes(speed)) warnings.push(`SIM_SPEED="${env.SIM_SPEED}" is not 1|10|60: starting at 1×`);

  const logLevel = (env.LOG_LEVEL || 'info').toLowerCase();
  if (!LOG_LEVELS.includes(logLevel)) throw new ConfigError(`LOG_LEVEL must be one of ${LOG_LEVELS.join('|')}`);

  const mqttUrl = env.MQTT_URL || '';
  if (source === 'mqtt' && !mqttUrl) warnings.push('SOURCE=mqtt without MQTT_URL: using mqtt://localhost:1883');

  const config = {
    port: int(env.PORT, 'PORT', { min: 0, max: 65535, dflt: 4000 }),
    source,
    logLevel,
    mqtt: {
      url: mqttUrl,
      mirror: env.MQTT_MIRROR === '1', // sim mode: also publish sim output to the broker
      podStaleMs: int(env.POD_STALE_MS, 'POD_STALE_MS', { min: 1000, max: 600000, dflt: 5000 }),
    },
    sim: {
      seed: Number(env.SIM_SEED || 99),
      speed: SIM_SPEEDS.includes(speed) ? speed : 1,
    },
    twin: {
      dir: env.TWIN_DIR ? path.resolve(env.TWIN_DIR) : path.resolve(BACKEND_DIR, '../../digital-twin/WebGLBuild'),
      // Windows desktop build of the Unity twin, started by POST /api/twin/desktop/launch on this machine
      exe: env.TWIN_EXE ? path.resolve(env.TWIN_EXE) : path.resolve(BACKEND_DIR, '../../digital-twin/Builds/Windows/FlowGuardTwin.exe'),
    },
    frontendDist: path.resolve(BACKEND_DIR, '../frontend/dist'),
    snapshotFile: env.SNAPSHOT_FILE || '',
    productsFile: env.PRODUCTS_FILE === 'memory' ? null : path.resolve(env.PRODUCTS_FILE || path.join(BACKEND_DIR, 'data/products.json')),
    // tests run with PRODUCTS_FILE=memory: keep the owner inputs in memory too
    settingsFile: env.PRODUCTS_FILE === 'memory' ? null : path.resolve(env.SETTINGS_FILE || path.join(BACKEND_DIR, 'data/machine-settings.json')),
    scheduleFile: env.PRODUCTS_FILE === 'memory' ? null : path.resolve(env.SCHEDULE_FILE || path.join(BACKEND_DIR, 'data/schedule.json')),
  };
  if (!Number.isFinite(config.sim.seed)) throw new ConfigError(`SIM_SEED must be a number (got "${env.SIM_SEED}")`);
  return { config: deepFreeze(config), warnings };
}

function deepFreeze(o) {
  for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v);
  return Object.freeze(o);
}
