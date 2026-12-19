// WebSocket /ws: re-exposes the contract as { topic, payload } envelopes so browsers and the Unity WebGL
// build need no MQTT client.
//  out: flowguard/meta/hello + the current LineState on connect, then every envelope on the event bus
//       (slow clients with > 2 MB buffered are skipped; a message is never echoed to the socket it came from)
//  in:  stop-reason (operator buttons), sim/cmd (when SOURCE=sim), and src:"twin" messages (twin adapter)
import { WebSocketServer } from 'ws';
import { TOPICS, META_TOPICS, STOP_REASONS } from '../../domain/contract.js';
import { TwinAdapter } from '../../integrations/twin/twin-adapter.js';
import { errorMessage } from '../../shared/errors.js';

const MAX_BUFFERED_BYTES = 2e6;

/**
 * @param {object} deps
 * @param {import('node:http').Server} deps.server
 * @param {import('../../app.js').RouteContext} deps.ctx
 * @param {object} deps.logger
 */
export function attachWebSocket({ server, ctx, logger }) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const counters = { connections: 0, messagesIn: 0, malformed: 0, ignored: 0 };
  const send = (ws, topic, payload) => ws.send(JSON.stringify({ topic, payload }));

  wss.on('connection', (ws, req) => {
    counters.connections += 1;
    logger.info('ws client connected', { ip: req.socket.remoteAddress, clients: wss.clients.size });
    ws.on('close', () => logger.debug('ws client disconnected', { clients: wss.clients.size }));
    ws.on('error', (err) => logger.warn('ws client error', { error: errorMessage(err) }));
    send(ws, META_TOPICS.hello, { source: ctx.sourceInfo(), ts: new Date().toISOString() });
    if (ctx.line.line) send(ws, TOPICS.lineState, ctx.line.line);
    ws.on('message', (raw) => onMessage(ws, raw));
  });

  function onMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      counters.malformed += 1;
      return; // not JSON: ignored (clients never get an error for noise)
    }
    const { topic, payload } = msg || {};
    if (typeof topic !== 'string' || !payload || typeof payload !== 'object') {
      counters.malformed += 1;
      return;
    }
    ctx.bus.stats.messagesIn += 1;
    counters.messagesIn += 1;
    if (topic === TOPICS.stopReason && STOP_REASONS.includes(payload.reason)) {
      ctx.recordStopReason({ reason: payload.reason, operator: payload.operator, src: payload.src || 'pod' });
    } else if (topic === TOPICS.simCmd && ctx.sim) {
      try {
        ctx.sim.command(String(payload.cmd), payload.arg);
      } catch (err) {
        send(ws, META_TOPICS.error, { message: errorMessage(err) });
      }
    } else if (topic === TOPICS.twinHeartbeat) {
      ctx.twin.heartbeat(payload, 'ws');
    } else if (TwinAdapter.isTwinMessage(topic, payload)) {
      ctx.twin.accept(topic, payload, { via: 'ws', origin: ws });
    } else {
      counters.ignored += 1;
    }
  }

  const unsubscribe = ctx.bus.onPublish(({ topic, payload, origin }) => {
    if (!wss.clients.size) return;
    const data = JSON.stringify({ topic, payload });
    for (const c of wss.clients) if (c !== origin && c.readyState === 1 && c.bufferedAmount < MAX_BUFFERED_BYTES) c.send(data);
  });

  return {
    clients: () => wss.clients.size,
    counters,
    close() {
      unsubscribe();
      for (const c of wss.clients) c.terminate();
      wss.close();
    },
  };
}
