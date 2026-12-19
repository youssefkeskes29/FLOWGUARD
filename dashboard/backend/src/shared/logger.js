// Small structured logger: one JSON object per line, on stdout (stderr for errors).
// Fields: t (ISO UTC), level, msg, component (when a child logger is used), then the caller's context.
// LOG_LEVEL = debug | info | warn | error (default info). Never pass secrets in `extra`.

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

export function createLogger({ level = 'info', component, sink } = {}) {
  const min = LEVELS[level] ?? LEVELS.info;
  const write =
    sink ||
    ((lvl, line) => {
      if (lvl === 'error') console.error(line);
      else console.log(line);
    });

  const log = (lvl, msg, extra = {}) => {
    if ((LEVELS[lvl] ?? LEVELS.info) < min) return;
    const entry = { t: new Date().toISOString(), level: lvl, msg, ...(component ? { component } : {}), ...extra };
    write(lvl, JSON.stringify(entry));
  };

  return {
    debug: (msg, extra) => log('debug', msg, extra),
    info: (msg, extra) => log('info', msg, extra),
    warn: (msg, extra) => log('warn', msg, extra),
    error: (msg, extra) => log('error', msg, extra),
    child: (name) => createLogger({ level, component: component ? `${component}.${name}` : name, sink }),
    level,
  };
}

/** Logger that drops everything (tests). */
export const silentLogger = createLogger({ level: 'error', sink: () => {} });

/**
 * Wraps a logger so the same `key` logs at most once per `intervalMs`, with a count of what it dropped.
 * Used for per-message warnings (malformed MQTT payloads) so a broken pod cannot flood the log.
 */
export function rateLimited(logger, intervalMs = 10000) {
  const last = new Map(); // key -> { atMs, suppressed }
  return (lvl, key, msg, extra = {}) => {
    const now = Date.now();
    const s = last.get(key);
    if (s && now - s.atMs < intervalMs) {
      s.suppressed += 1;
      return;
    }
    if (last.size > 1000) last.clear(); // keys come from topics: bound the memory a noisy broker can take
    last.set(key, { atMs: now, suppressed: 0 });
    logger[lvl](msg, { ...extra, ...(s?.suppressed ? { suppressedSinceLast: s.suppressed } : {}) });
  };
}
