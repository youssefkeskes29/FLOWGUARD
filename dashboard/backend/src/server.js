// FlowGuard dashboard backend entrypoint: config → wiring → listen, graceful shutdown on SIGINT / SIGTERM.
// REST + WebSocket /ws + static Unity WebGL twin at /twin. Read-only toward the machine.
import http from 'node:http';
import { loadConfig, ConfigError } from './config/index.js';
import { createLogger } from './shared/logger.js';
import { createBackend } from './container.js';

const SHUTDOWN_GRACE_MS = 1500;

function main() {
  let loaded;
  try {
    loaded = loadConfig();
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(JSON.stringify({ t: new Date().toISOString(), level: 'error', msg: 'invalid configuration', error: err.message }));
    process.exit(1);
  }
  const { config, warnings } = loaded;
  const logger = createLogger({ level: config.logLevel });
  for (const w of warnings) logger.warn('config', { warning: w });

  const backend = createBackend(config, { logger });
  const server = http.createServer(backend.app);
  backend.attach(server);

  server.on('error', (err) => {
    logger.error('http server error', { error: err.message, port: config.port });
    process.exit(1);
  });
  server.listen(config.port, () => {
    logger.info('FlowGuard backend listening', {
      port: server.address().port,
      source: config.source,
      twinDir: config.twin.dir,
      twin: backend.ctx.twinBuild.available(),
    });
    backend.start();
  });

  let stopping = false;
  const shutdown = (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info('shutting down', { signal });
    backend.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
