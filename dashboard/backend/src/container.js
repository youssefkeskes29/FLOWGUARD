// Composition root: builds every module from the config and wires them together. No listening here
// (server.js owns the process); tests call createBackend() and attach a server on a random port.
//
//   sources (SimRunner | MqttClientAdapter, TwinAdapter, WS) ──► services (line, alerts, suggestions)
//        ──► EventBus ──► WebSocket clients / MQTT mirror
import { createApp } from './app.js';
import { POD_IDS, TOPICS, META_TOPICS } from './domain/contract.js';
import { EventBus } from './shared/event-bus.js';
import { PodRegistry } from './integrations/iot/pod-registry.js';
import { MqttClientAdapter } from './integrations/iot/mqtt-client.js';
import { TwinAdapter } from './integrations/twin/twin-adapter.js';
import { twinBuild } from './integrations/twin/twin-static.js';
import { LineService } from './services/line-service.js';
import { AlertService } from './services/alert-service.js';
import { SuggestionService } from './services/suggestion-service.js';
import { ProductService } from './services/product-service.js';
import { ProductionService } from './services/production-service.js';
import { SettingsService } from './services/settings-service.js';
import { ScheduleService } from './services/schedule-service.js';
import { recipeOf } from './domain/products.js';
import { startSnapshotWriter } from './services/snapshot-writer.js';
import { SimRunner } from './simulation/sim-runner.js';
import { attachWebSocket } from './transport/ws/ws-hub.js';

/**
 * @param {import('./config/index.js').AppConfig} config
 * @param {{ logger: object }} deps
 */
export function createBackend(config, { logger }) {
  const bus = new EventBus();
  const pods = new PodRegistry({ podIds: POD_IDS, staleAfterMs: config.mqtt.podStaleMs });
  const line = new LineService({ bus, pods });
  const alerts = new AlertService({ bus, line });
  const twin = new TwinAdapter({ bus, logger: logger.child('twin') });
  const podLog = logger.child('pods');
  const products = new ProductService({ file: config.productsFile, bus, logger: logger.child('products') });
  const production = new ProductionService({ products });
  const settings = new SettingsService({ file: config.settingsFile, logger: logger.child('settings') });
  // day plan: two products per day with a 1 h drain between them; `sim` is created below (hooks resolve it lazily)
  let sim = null;
  const schedule = new ScheduleService({
    file: config.scheduleFile,
    products,
    logger: logger.child('plan'),
    live: () => line.line?.changeover ?? null,
    startChange: config.source === 'sim' ? (productId, drainMin) => !!sim?.startProductChange(recipeOf(products.get(productId)), Math.round(drainMin * 60), productId) : null,
  });
  const suggestions = new SuggestionService({ bus, line, alerts, plan: () => schedule.now() });
  // production log follows every LineState and batch, whatever the source (sim or MQTT)
  bus.onPublish(({ topic, payload }) => {
    if (topic === TOPICS.lineState) {
      production.ingest(payload);
    }
    else if (topic === TOPICS.batch) production.onBatch();
  });

  // 1 Hz after each new LineState: alarm rules, suggestions, pod liveness.
  const onTick = () => {
    try {
      alerts.evaluate();
      suggestions.refresh();
      for (const c of pods.sweep()) (c.src === 'sim' ? podLog.debug : podLog.info)('pod status changed', c);
    } catch (err) {
      logger.error('rules/suggestions failed', { error: String(err.stack || err) });
    }
  };

  // RESET: a new shift starts from an empty picture.
  const resetAll = () => {
    line.reset();
    alerts.clearStore();
    suggestions.clearFeed();
    bus.publish(META_TOPICS.reset, { ts: new Date().toISOString() });
    alerts.resetRules();
    suggestions.clearCurrent();
  };

  // PRODUCT_CHANGE (demo) and the plan drain: the recipe switches only when the drain ends, then the active product follows
  const productChange = {
    next: () => {
      const id = schedule.otherProduct();
      return id ? { productId: id, recipe: recipeOf(products.get(id)) } : null;
    },
    done: (productId) => {
      if (productId && productId !== products.activeId) products.setActive(productId);
    },
  };
  sim = config.source === 'sim' ? new SimRunner({ line, options: config.sim, onTick, onReset: resetAll, logger: logger.child('sim'), recipe: recipeOf(products.active()), productChange }) : null;
  if (sim) products.onActiveChange((p) => sim.setRecipe(recipeOf(p)));
  const iotDeps = { options: config.mqtt, bus, line, alerts, suggestions, twin, onTick, logger: logger.child('mqtt'), recipe: () => recipeOf(products.active()) };
  const iot = config.source === 'mqtt' ? new MqttClientAdapter({ ...iotDeps, primary: true }) : config.mqtt.url ? new MqttClientAdapter({ ...iotDeps, primary: false }) : null;

  let ws = null;
  /** @type {import('./app.js').RouteContext} */
  const ctx = {
    config,
    bus,
    line,
    alerts,
    suggestions,
    sim,
    iot,
    twin,
    products,
    production,
    settings,
    schedule,
    twinBuild: twinBuild(config.twin.dir),
    logger,
    httpCounters: {},
    wsClients: () => ws?.clients() ?? 0,
    sourceInfo: () => ({
      source: config.source,
      label: config.source === 'sim' ? 'SIM' : 'LIVE MQTT',
      ...(sim ? sim.info() : {}),
      mqtt: iot ? iot.info() : null,
    }),
    // Operator stop reason (dashboard button or WS): recorded, broadcast, forwarded to the broker.
    recordStopReason: ({ reason, operator, src }) => {
      const r = { ts: line.clockTs(), src, reason, operator };
      line.ingestStopReason(r);
      iot?.publishOut(TOPICS.stopReason, r);
      return r;
    },
  };

  const app = createApp(ctx);
  let stopSnapshots = null;
  let planTimer = null;

  return {
    app,
    ctx,
    /** Attach the WebSocket hub to an HTTP server (call before listen). */
    attach(server) {
      ws = attachWebSocket({ server, ctx, logger: logger.child('ws') });
    },
    start() {
      // the product being filled follows the owner's day plan (checked every 15 s)
      schedule.tick();
      planTimer = setInterval(() => {
        try {
          schedule.tick();
        } catch (err) {
          logger.error('plan check failed', { error: String(err) });
        }
      }, 15000);
      sim?.start();
      iot?.start();
      if (config.snapshotFile) stopSnapshots = startSnapshotWriter({ file: config.snapshotFile, alerts, line, sim, logger });
    },
    stop() {
      clearInterval(planTimer);
      sim?.stop();
      iot?.stop();
      stopSnapshots?.();
      ws?.close();
    },
  };
}
