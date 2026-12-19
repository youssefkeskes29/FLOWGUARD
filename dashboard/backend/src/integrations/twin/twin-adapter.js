// Digital-twin adapter (Unity WebGL build or the three.js preview; same protocol, see
// digital-twin/UNITY-WEBGL-INTEGRATION.md).
//  - accepts src:"twin" messages (WebSocket or MQTT), validates known contract topics, and re-broadcasts
//    them unchanged: src stays "twin" so clients can tell twin output from live / sim data;
//  - drops echoes: the same message seen again within 10 s (e.g. twin publishing on both WS and MQTT)
//    and never sends a message back to the socket that produced it (origin);
//  - relays simulator commands on flowguard/sim/cmd so a STANDALONE twin follows the dashboard buttons;
//  - tracks liveness for GET /api/integrations/status.
import { TOPICS } from '../../domain/contract.js';
import { rateLimited } from '../../shared/logger.js';
import { classifyTopic } from '../iot/topics.js';
import { validatePayload } from '../iot/payload-validation.js';

const ECHO_WINDOW_MS = 10000;
const CONNECTED_WINDOW_MS = 10000; // twinState is 1 Hz in STANDALONE

export class TwinAdapter {
  /**
   * @param {object} deps
   * @param {import('../../shared/event-bus.js').EventBus} deps.bus
   * @param {object} deps.logger
   */
  constructor({ bus, logger }) {
    this.bus = bus;
    this.logger = logger;
    this.last = null; // { topic, ts, via, wallMs }
    this.counters = { accepted: 0, echoes: 0, rejected: 0, relayedCommands: 0 };
    this.seen = new Map(); // fingerprint -> wallMs
    this.warn = rateLimited(logger, 10000);
  }

  /** True for a twin-produced envelope the adapter should handle. */
  static isTwinMessage(topic, payload) {
    return payload?.src === 'twin' && typeof topic === 'string' && topic.startsWith('flowguard/');
  }

  /**
   * Accept a twin message and re-broadcast it. Returns false when dropped (echo or contract violation).
   * @param {string} topic
   * @param {object} payload must carry src:"twin"
   * @param {{ via: 'ws'|'mqtt', origin?: unknown }} meta origin = the producing socket (not echoed back)
   */
  accept(topic, payload, { via, origin = null }) {
    const now = Date.now();
    this.prune(now);
    const fp = fingerprint(topic, payload);
    if (fp && this.seen.has(fp)) {
      this.counters.echoes += 1;
      return false;
    }
    const { kind } = classifyTopic(topic);
    const v = validatePayload(kind, payload);
    if (!v.ok) {
      this.counters.rejected += 1;
      this.bus.stats.rejected += 1;
      this.warn('warn', `twin-reject:${topic}`, 'twin message rejected', { topic, via, errors: v.errors });
      return false;
    }
    if (fp) this.seen.set(fp, now);
    this.observe(topic, payload, via, now);
    this.counters.accepted += 1;
    this.bus.publish(topic, payload, origin);
    return true;
  }

  /** Record twin liveness for a message routed elsewhere (e.g. twin drives the line in SOURCE=mqtt). */
  observe(topic, payload, via, now = Date.now()) {
    if (!this.last || now - this.last.wallMs >= CONNECTED_WINDOW_MS) this.logger.info('twin connected', { via, topic });
    this.last = { topic, ts: payload?.ts ?? null, via, wallMs: now };
  }

  /** Twin heartbeat: liveness + which mode the twin shows (linked to the FlowGuard line, or local baseline comparison). */
  heartbeat(payload, via, now = Date.now()) {
    this.view = { mode: payload?.mode ?? null, runMode: payload?.runMode ?? null };
    this.observe(TOPICS.twinHeartbeat, payload, via, now);
  }

  /** Broadcast an executed SimCommand so a STANDALONE twin can apply the same command. */
  relaySimCommand(cmd, arg, result) {
    this.counters.relayedCommands += 1;
    this.bus.publish(TOPICS.simCmd, { cmd, arg, ts: new Date().toISOString(), result });
  }

  prune(now) {
    for (const [k, t] of this.seen) if (now - t > ECHO_WINDOW_MS) this.seen.delete(k);
  }

  status(now = Date.now()) {
    const ageS = this.last ? Math.round((now - this.last.wallMs) / 1000) : null;
    return {
      connected: !!this.last && now - this.last.wallMs < CONNECTED_WINDOW_MS,
      lastMessage: this.last ? { topic: this.last.topic, ts: this.last.ts, via: this.last.via, ageS } : null,
      view: this.view ?? null,
      messages: { ...this.counters },
    };
  }
}

// Identity of a twin message: topic + its natural key. Line states are not de-duplicated by content
// (ts is per second) but by ts, which the twin stamps once per message.
function fingerprint(topic, p) {
  const key = p.id ?? p.batchId ?? p.ts;
  return key === undefined ? null : `${topic}|${key}|${p.ts ?? ''}`;
}
