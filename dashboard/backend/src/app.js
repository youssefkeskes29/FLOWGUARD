// Express app factory (no listen). Routes, middleware order, the /twin static build and the built
// frontend. Read-only toward the machine: no route writes to the PLC.
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { requestLogger } from './transport/http/middleware/request-logger.js';
import { apiNotFound } from './transport/http/middleware/not-found.js';
import { errorHandler } from './transport/http/middleware/error-handler.js';
import { healthRouter } from './transport/http/routes/health.js';
import { stateRouter, historyRouter } from './transport/http/routes/state.js';
import { alertsRouter } from './transport/http/routes/alerts.js';
import { suggestionsRouter } from './transport/http/routes/suggestions.js';
import { simRouter } from './transport/http/routes/sim.js';
import { stopReasonRouter } from './transport/http/routes/stop-reason.js';
import { kpiRouter } from './transport/http/routes/kpi.js';
import { twinRouter } from './transport/http/routes/twin.js';
import { integrationsRouter } from './transport/http/routes/integrations.js';
import { productsRouter } from './transport/http/routes/products.js';
import { ownerRouter } from './transport/http/routes/owner.js';

/**
 * Everything a route handler may use. Built once by the composition root (container.js).
 * @typedef {object} RouteContext
 * @property {import('./config/index.js').AppConfig} config
 * @property {import('./shared/event-bus.js').EventBus} bus
 * @property {import('./services/line-service.js').LineService} line
 * @property {import('./services/alert-service.js').AlertService} alerts
 * @property {import('./services/suggestion-service.js').SuggestionService} suggestions
 * @property {import('./simulation/sim-runner.js').SimRunner|null} sim       null when SOURCE=mqtt
 * @property {import('./integrations/iot/mqtt-client.js').MqttClientAdapter|null} iot
 * @property {import('./integrations/twin/twin-adapter.js').TwinAdapter} twin
 * @property {ReturnType<import('./integrations/twin/twin-static.js').twinBuild>} twinBuild
 * @property {() => object} sourceInfo
 * @property {() => number} wsClients
 * @property {(s: {reason: string, operator?: string, src: string}) => object} recordStopReason
 * @property {import('./services/product-service.js').ProductService} products
 * @property {import('./services/production-service.js').ProductionService} production
 * @property {import('./services/settings-service.js').SettingsService} settings
 * @property {import('./services/schedule-service.js').ScheduleService} schedule
 * @property {Record<string, number>} httpCounters
 * @property {object} logger
 */

/** @param {RouteContext} ctx */
export function createApp(ctx) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', requestLogger(ctx.logger.child('http'), ctx.httpCounters));
  app.use(express.json({ limit: '64kb' }));

  for (const router of [
    healthRouter,
    stateRouter,
    historyRouter,
    alertsRouter,
    suggestionsRouter,
    simRouter,
    stopReasonRouter,
    kpiRouter,
    twinRouter,
    integrationsRouter,
    productsRouter,
    ownerRouter,
  ]) {
    app.use(router(ctx));
  }
  app.use('/api', apiNotFound);

  // Production: serve the built frontend (single port) when present.
  const dist = ctx.config.frontendDist;
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^\/(?!api|ws|twin).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use(errorHandler(ctx.logger.child('http')));
  return app;
}
