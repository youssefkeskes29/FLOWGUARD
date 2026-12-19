// MQTT adapter (gateway Mosquitto or tools/dev-broker.js).
//  SOURCE=mqtt (primary): subscribe to flowguard/#; pods / gateway / twin feed the services. Without a
//    gateway LineState for 5 s, a LineState is assembled from the pods every second.
//  SOURCE=sim + MQTT_URL (companion): ingest only real messages (src != "sim"); with MQTT_MIRROR=1 also
//    publish the simulator output to the broker (Unity twin / Node-RED).
// Every payload is validated against the contract; malformed ones are counted and logged (rate-limited).
import mqtt from 'mqtt';
import { rateLimited } from '../../shared/logger.js';
import { errorMessage } from '../../shared/errors.js';
import { SUBSCRIBE_PATTERN, classifyTopic } from './topics.js';
import { validatePayload } from './payload-validation.js';
import { LineAssembler } from './line-assembler.js';

const GATEWAY_LINE_FRESH_MS = 5000;

export class MqttClientAdapter {
  /**
   * @param {object} deps
   * @param {{url:string, mirror:boolean}} deps.options
   * @param {boolean} deps.primary true when SOURCE=mqtt
   * @param {import('../../shared/event-bus.js').EventBus} deps.bus
   * @param {import('../../services/line-service.js').LineService} deps.line
   * @param {import('../../services/alert-service.js').AlertService} deps.alerts
   * @param {import('../../services/suggestion-service.js').SuggestionService} deps.suggestions
   * @param {import('../twin/twin-adapter.js').TwinAdapter} deps.twin
   * @param {() => void} deps.onTick rules + suggestions, called at 1 Hz in primary mode
   * @param {object} deps.logger
   * @param {() => object} [deps.recipe] recipe being filled (owner configuration)
   */
  constructor({ options, primary, bus, line, alerts, suggestions, twin, onTick, logger, recipe }) {
    Object.assign(this, { options, primary, bus, line, alerts, suggestions, twin, onTick, logger });
    this.url = options.url || 'mqtt://localhost:1883';
    this.client = null;
    this.connected = false;
    this.lastError = null;
    this.lastMessageMs = 0;
    this.lastGatewayLineMs = 0;
    this.counters = { received: 0, accepted: 0, rejected: 0, ignored: 0 };
    this.assembler = new LineAssembler(line.pods, () => line.stopReasons.last(1)[0], recipe);
    this.timer = null;
    this.unmirror = null;
    this.warn = rateLimited(logger, 10000);
  }

  start() {
    this.client = mqtt.connect(this.url, { clientId: `flowguard-dashboard-${Math.random().toString(16).slice(2, 8)}`, reconnectPeriod: 3000, connectTimeout: 5000 });
    this.client.on('connect', () => {
      this.connected = true;
      this.lastError = null;
      this.client.subscribe(SUBSCRIBE_PATTERN, { qos: 0 });
      this.logger.info('mqtt connected', { url: this.url });
    });
    this.client.on('close', () => {
      if (this.connected) this.logger.warn('mqtt disconnected, retrying every 3 s', { url: this.url });
      this.connected = false;
    });
    this.client.on('error', (err) => {
      this.lastError = errorMessage(err);
      this.warn('warn', 'mqtt-error', 'mqtt error', { url: this.url, error: this.lastError });
    });
    this.client.on('message', (topic, buf) => this.onMessage(topic, buf));
    if (this.primary) this.timer = setInterval(() => this.everySecond(), 1000);
    if (!this.primary && this.options.mirror) {
      this.unmirror = this.bus.onPublish(({ topic, payload }) => {
        if (payload?.src === 'sim' && this.connected && topic.startsWith('flowguard/')) this.client.publish(topic, JSON.stringify(payload));
      });
    }
  }

  stop() {
    clearInterval(this.timer);
    this.unmirror?.();
    this.client?.end(true);
  }

  /** Publish an operator event (stop reason) to the broker when connected. */
  publishOut(topic, payload) {
    if (this.connected) this.client.publish(topic, JSON.stringify(payload));
  }

  reject(topic, reason, extra = {}) {
    this.counters.rejected += 1;
    this.bus.stats.rejected += 1;
    this.warn('warn', `reject:${topic}`, 'mqtt payload rejected', { topic, reason, ...extra });
  }

  onMessage(topic, buf) {
    this.counters.received += 1;
    this.lastMessageMs = Date.now();
    let payload;
    try {
      payload = JSON.parse(buf.toString('utf8'));
    } catch {
      return this.reject(topic, 'invalid JSON');
    }
    if (!payload || typeof payload !== 'object') return this.reject(topic, 'payload is not an object');
    this.bus.stats.messagesIn += 1;
    // companion mode: ignore our own mirrored output and anything else produced by a simulator
    if (!this.primary && (payload.src === 'sim' || !payload.src)) {
      this.counters.ignored += 1;
      return;
    }
    const { kind, podId } = classifyTopic(topic);
    if (kind === 'unknown' || kind === 'simCmd') {
      this.counters.ignored += 1; // forward compatible; sim commands never come from the broker
      return;
    }
    const msg = kind === 'podTelemetry' ? { ...payload, podId: payload.podId || podId } : payload;
    const v = validatePayload(kind, msg);
    if (!v.ok) return this.reject(topic, 'contract violation', { errors: v.errors, src: payload.src });
    this.counters.accepted += 1;
    this.route(kind, topic, msg);
  }

  route(kind, topic, payload) {
    const fromTwin = payload.src === 'twin';
    if (fromTwin && !this.primary && (kind === 'lineState' || kind === 'batch')) {
      this.twin.accept(topic, payload, { via: 'mqtt' });
      return;
    }
    if (fromTwin) this.twin.observe(topic, payload, 'mqtt');
    switch (kind) {
      case 'lineState':
        this.lastGatewayLineMs = Date.now();
        return this.line.ingestLine(payload);
      case 'podTelemetry':
        return this.line.ingestPod(payload);
      case 'batch':
        return this.line.ingestBatch(payload);
      case 'stopReason':
        return this.line.ingestStopReason(payload);
      case 'alert':
        return this.alerts.upsert({ active: true, isaState: payload.acknowledged ? 'ACTIVE_ACK' : 'ACTIVE_UNACK', ...payload });
      case 'suggestion':
        return this.suggestions.add(payload);
      default:
    }
  }

  everySecond() {
    try {
      if (Date.now() - this.lastGatewayLineMs >= GATEWAY_LINE_FRESH_MS) this.line.ingestLine(this.assembler.assemble());
      this.onTick();
    } catch (err) {
      this.logger.error('mqtt line assembly failed', { error: String(err.stack || err) });
    }
  }

  /** Shape served as `source.mqtt` by /api/health and /api/state. */
  info() {
    return { kind: this.primary ? 'mqtt' : 'sim+mqtt', url: this.url, connected: this.connected };
  }

  status() {
    return {
      ...this.info(),
      lastError: this.lastError,
      lastMessageAgeS: this.lastMessageMs ? Math.round((Date.now() - this.lastMessageMs) / 1000) : null,
      gatewayLineState: this.primary ? Date.now() - this.lastGatewayLineMs < GATEWAY_LINE_FRESH_MS : null,
      messages: { ...this.counters },
    };
  }
}
