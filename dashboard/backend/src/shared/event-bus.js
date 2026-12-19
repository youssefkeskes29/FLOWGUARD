// In-process fan-out of contract envelopes. Services publish { topic, payload }; the WebSocket hub and
// the optional MQTT mirror subscribe. `origin` (optional) names the producer so a transport can skip
// echoing a message back to the client that sent it.
import { EventEmitter } from 'node:events';

export class EventBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(50);
    // Exposed verbatim by GET /api/health (`stats`): keep the shape.
    this.stats = { messagesIn: 0, messagesOut: 0, rejected: 0, startedMs: Date.now() };
  }

  publish(topic, payload, origin = null) {
    this.stats.messagesOut += 1;
    this.emit('publish', { topic, payload, origin });
  }

  /** Subscribe to every published envelope. Returns an unsubscribe function. */
  onPublish(fn) {
    this.on('publish', fn);
    return () => this.off('publish', fn);
  }
}
