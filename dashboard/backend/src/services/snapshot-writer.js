// Optional JSON snapshot (SNAPSHOT_FILE) of alerts, stop reasons and the shift summary every 60 s,
// for post-demo analysis. Write failures are logged and retried at the next interval.
import fs from 'node:fs';

export function startSnapshotWriter({ file, alerts, line, sim, logger, intervalMs = 60000 }) {
  const timer = setInterval(() => {
    const snap = { ts: new Date().toISOString(), alerts: alerts.view({ all: true }), stopReasons: line.stopReasons.last(), shift: sim?.shiftKpi() ?? null };
    fs.writeFile(file, JSON.stringify(snap, null, 2), (err) => err && logger.warn('snapshot write failed', { file, error: err.message }));
  }, intervalMs);
  return () => clearInterval(timer);
}
