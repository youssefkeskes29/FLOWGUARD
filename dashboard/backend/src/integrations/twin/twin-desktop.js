// Desktop Unity twin (Windows .exe) started from the dashboard. The backend runs on the same PC as the twin,
// so it can start the program for the operator. Only the fixed exe from the config is ever started
// (no path or argument comes from the request), and only for requests made on this machine.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** True when the HTTP request comes from this computer (direct, or through the local Vite dev proxy). */
export function isLocalRequest(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return LOOPBACK.has(req.socket.remoteAddress || '') && (!fwd || LOOPBACK.has(fwd));
}

/** @param {string} exe absolute path of FlowGuardTwin.exe */
export function twinDesktop(exe, { logger, platform = process.platform } = {}) {
  const image = path.basename(exe);
  let lastLaunch = 0;

  /** Is the twin program already open? (Windows tasklist; false elsewhere.) */
  const running = () =>
    new Promise((resolve) => {
      if (platform !== 'win32') return resolve(false);
      execFile('tasklist', ['/FI', `IMAGENAME eq ${image}`, '/NH'], { timeout: 4000, windowsHide: true }, (err, out) => {
        resolve(!err && String(out).toLowerCase().includes(image.toLowerCase()));
      });
    });

  return {
    exe,
    available: () => fs.existsSync(exe),
    running,
    /** Start the twin unless it is open already. Returns {launched, running, reason?}. */
    async launch() {
      if (!fs.existsSync(exe)) return { launched: false, running: false, reason: 'not-built' };
      if (await running()) return { launched: false, running: true, reason: 'already-open' };
      if (Date.now() - lastLaunch < 10000) return { launched: false, running: false, reason: 'starting' };
      lastLaunch = Date.now();
      const child = spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: 'ignore', windowsHide: false });
      child.on('error', (e) => logger?.warn('twin desktop launch failed', { error: String(e) }));
      child.unref();
      logger?.info('twin desktop launched', { exe });
      return { launched: true, running: true };
    },
  };
}
