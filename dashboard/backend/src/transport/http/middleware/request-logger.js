// One log line per API request when it finishes: method, path, status, duration.
// 2xx/3xx at debug (the dashboard polls), 4xx at info, 5xx at warn (the error handler logs the stack).
// Also counts requests per status class for GET /api/integrations/status.
export function requestLogger(logger, counters) {
  return (req, res, next) => {
    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      const cls = `${Math.floor(res.statusCode / 100)}xx`;
      counters[cls] = (counters[cls] || 0) + 1;
      const lvl = res.statusCode >= 500 ? 'warn' : res.statusCode >= 400 ? 'info' : 'debug';
      logger[lvl]('http request', { method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, ...(res.locals.errorCode ? { code: res.locals.errorCode } : {}), ms: Math.round(ms * 10) / 10 });
    });
    next();
  };
}
