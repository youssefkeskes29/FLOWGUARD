// GET /api/integrations/status: one look at every input port (additive route).
//   iot  – broker connection, message counters (accepted / rejected / ignored), pods online / stale / offline
//   twin – connected (a twin message in the last 10 s), last message, echo / reject counters, build present
import { Router } from 'express';

/**
 * One line per link of the real twin, for the dashboard "Connections" card.
 * Sensors: "prototype" when the reading comes from the ESP32 (src != sim), "demo" when the FlowGuard simulator
 * stands in for it. status: online | stale | offline | off.
 * @param {import('../../../app.js').RouteContext} ctx
 */
export function connections(ctx, now = Date.now()) {
  const pods = Object.fromEntries(ctx.line.pods.view({ history: 0 }, now).map((p) => [p.podId, p]));
  const sensor = (id, label) => {
    const p = pods[id];
    return { id, label, status: p?.status ?? 'offline', via: !p?.src ? null : p.src === 'sim' ? 'demo' : 'prototype', ageS: p?.ageS ?? null };
  };
  const twin = ctx.twin.status(now);
  return [
    sensor('sync-bottle6', 'Sync sensor (bottle 6)'),
    sensor('level-ibc', 'IBC level sensor'),
    { id: 'broker', label: 'MQTT broker (prototype link)', status: !ctx.iot ? 'off' : ctx.iot.status().connected ? 'online' : 'offline', via: ctx.iot ? ctx.iot.url : null, ageS: null },
    { id: 'twin', label: 'Digital twin', status: twin.connected ? 'online' : 'offline', via: !twin.view ? null : twin.view.runMode === 'SHADOW' ? 'mirrors the FlowGuard line' : twin.view.mode === 'AS_IS' ? 'showing its own baseline simulation' : 'local FlowGuard simulation', ageS: twin.lastMessage?.ageS ?? null },
  ];
}

/** @param {import('../../../app.js').RouteContext} ctx */
export function integrationsRouter(ctx) {
  const r = Router();
  r.get('/api/integrations/status', (_req, res) => {
    const now = Date.now();
    res.json({
      ts: new Date(now).toISOString(),
      source: ctx.config.source,
      iot: {
        enabled: !!ctx.iot,
        broker: ctx.iot ? ctx.iot.status() : null,
        pods: {
          staleAfterS: ctx.line.pods.staleAfterMs / 1000,
          ...ctx.line.pods.summary(now),
          list: ctx.line.pods.view({ history: 1 }, now).map(({ podId, src, status, ageS }) => ({ podId, src, status, ageS })),
        },
      },
      twin: { ...ctx.twin.status(now), build: { available: ctx.twinBuild.available(), url: '/twin/index.html' } },
      connections: connections(ctx, now),
      transport: { wsClients: ctx.wsClients(), http: { ...ctx.httpCounters } },
    });
  });
  return r;
}
