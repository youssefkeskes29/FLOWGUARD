// WebSocket client for ws://<host>/ws with exponential backoff reconnect.
// Messages are { topic, payload } envelopes (DATA-CONTRACT.md).
import type { Envelope } from './contract';

export type WsState = 'connecting' | 'open' | 'closed';

export interface WsOptions {
  url?: string;
  onMessage: (msg: Envelope<any>) => void;
  onState?: (s: WsState) => void;
  onOpen?: () => void;
  minDelayMs?: number;
  maxDelayMs?: number;
}

export function defaultWsUrl() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

/** Connects immediately; returns a handle to send envelopes and to stop for good. */
export function connectWs(o: WsOptions) {
  const min = o.minDelayMs ?? 500;
  const max = o.maxDelayMs ?? 8000;
  let ws: WebSocket | null = null;
  let stopped = false;
  let retry = 0;
  let timer: number | undefined;

  const open = () => {
    o.onState?.('connecting');
    ws = new WebSocket(o.url ?? defaultWsUrl());
    ws.onopen = () => {
      retry = 0;
      o.onState?.('open');
      o.onOpen?.();
    };
    ws.onclose = () => {
      o.onState?.('closed');
      if (stopped) return;
      // full jitter keeps several dashboards from reconnecting in lockstep
      const delay = Math.min(max, min * 2 ** retry++);
      timer = window.setTimeout(open, delay / 2 + Math.random() * (delay / 2));
    };
    ws.onerror = () => ws?.close();
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as Envelope;
        if (msg && typeof msg.topic === 'string') o.onMessage(msg);
      } catch {
        /* not an envelope: ignore (forward compatible) */
      }
    };
  };
  open();

  return {
    send(msg: Envelope) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    },
  };
}
