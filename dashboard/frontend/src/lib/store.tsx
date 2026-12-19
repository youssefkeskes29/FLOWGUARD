// Live state of the line, fed by one snapshot (GET /api/state) then by WebSocket envelopes.
// All transport lives in src/api; this file only folds messages into React state.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../api/http';
import { connectWs, type WsState } from '../api/ws';
import {
  TOPICS, type Alert, type Batch, type IntegrationsStatus, type LineState, type PodTelemetry,
  type PodView, type Provenance, type SimCommandName, type SimCommandResult, type SourceInfo, type StopReason,
  type StopReasonCode,
} from '../api/contract';

export type ConnState = WsState;

interface Data {
  line: LineState | null;
  pods: Record<string, PodView>;
  alerts: Record<string, Alert>;
  batches: Batch[];
  stopReasons: StopReason[];
  source: SourceInfo | null;
  twinAvailable: boolean;
  provenance: { line: Provenance; reference: Provenance } | null;
  integrations: IntegrationsStatus | null;
  lineWallMs: number;
}

interface Ctx extends Data {
  conn: ConnState;
  version: number;
  ack: (id: string) => Promise<void>;
  ackAll: () => Promise<void>;
  simCmd: (cmd: SimCommandName, arg?: unknown) => Promise<SimCommandResult>;
  pressStop: (reason: StopReasonCode) => Promise<void>;
  refresh: () => Promise<void>;
}

const empty = (): Data => ({
  line: null,
  pods: {},
  alerts: {},
  batches: [],
  stopReasons: [],
  source: null,
  twinAvailable: false,
  provenance: null,
  integrations: null,
  lineWallMs: 0,
});

const FlowCtx = createContext<Ctx | null>(null);

export function FlowProvider({ children }: { children: ReactNode }) {
  const data = useRef<Data>(empty());
  const [version, setVersion] = useState(0);
  const [conn, setConn] = useState<ConnState>('connecting');
  const flushTimer = useRef<number | null>(null);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  // coalesce bursts of messages into one render every 150 ms
  const flush = useCallback(() => {
    if (flushTimer.current !== null) return;
    flushTimer.current = window.setTimeout(() => {
      flushTimer.current = null;
      bump();
    }, 150);
  }, [bump]);

  const refresh = useCallback(async () => {
    try {
      const s = await api.state();
      const d = empty();
      d.line = s.line;
      d.lineWallMs = Date.now();
      for (const p of s.pods) d.pods[p.podId] = { ...p, lastWallMs: p.ageS != null ? Date.now() - p.ageS * 1000 : 0 };
      for (const a of s.alerts) d.alerts[a.id] = a;
      d.batches = s.batches;
      d.stopReasons = s.stopReasons;
      d.source = s.source;
      d.twinAvailable = !!s.twin?.available;
      d.provenance = s.provenance;
      d.integrations = data.current.integrations;
      data.current = d;
      bump();
    } catch {
      /* backend not up yet; the socket loop retries */
    }
  }, [bump]);

  useEffect(() => {
    const onMessage = (topic: string, p: any) => {
      const d = data.current;
      if (topic === TOPICS.line) {
        if (p.src === 'twin' && d.source?.source === 'sim') return; // twin echo, not our line
        d.line = p;
        d.lineWallMs = Date.now();
      } else if (topic.startsWith(TOPICS.podPrefix)) {
        const t = p as PodTelemetry;
        const prev = d.pods[t.podId];
        const history = (prev?.history || []).concat({ ts: t.ts, values: t.values }).slice(-120);
        d.pods = { ...d.pods, [t.podId]: { podId: t.podId, src: t.src, status: 'online', ageS: 0, latest: t, history, lastWallMs: Date.now() } };
      } else if (topic === TOPICS.batch) {
        d.batches = d.batches.concat(p).slice(-60);
      } else if (topic === TOPICS.alert) {
        d.alerts = { ...d.alerts, [p.id]: p };
      } else if (topic === TOPICS.stopReason) {
        d.stopReasons = [p, ...d.stopReasons].slice(0, 60);
      } else if (topic === TOPICS.metaReset) {
        refresh();
        return;
      } else if (topic === TOPICS.metaHello) {
        d.source = p.source;
      }
      flush();
    };
    const socket = connectWs({ onMessage: (m) => onMessage(m.topic, m.payload), onState: setConn, onOpen: refresh });

    // slow pollers: source info, integration status
    const poll = async () => {
      const [h, integ] = await Promise.allSettled([api.health(), api.integrations()]);
      const d = data.current;
      if (h.status === 'fulfilled') {
        d.source = h.value.source;
        d.twinAvailable = !!h.value.twin?.available;
      }
      d.integrations = integ.status === 'fulfilled' ? integ.value : null;
      flush();
    };
    poll();
    const timer = window.setInterval(poll, 5000);
    return () => {
      socket.stop();
      clearInterval(timer);
    };
  }, [refresh, flush]);

  const ack = useCallback(async (id: string) => {
    const r = await api.ack(id);
    data.current.alerts = { ...data.current.alerts, [id]: r.alert };
    bump();
  }, [bump]);

  const ackAll = useCallback(async () => {
    await api.ackAll();
    await refresh();
  }, [refresh]);

  const simCmd = useCallback(async (cmd: SimCommandName, arg?: unknown): Promise<SimCommandResult> => {
    try {
      const r = await api.simCmd(cmd, arg);
      data.current.source = r.source;
      bump();
      return r;
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }, [bump]);

  const pressStop = useCallback(async (reason: StopReasonCode) => {
    await api.stopReason(reason);
  }, []);

  const value = useMemo<Ctx>(
    () => ({ ...data.current, conn, version, ack, ackAll, simCmd, pressStop, refresh }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, conn],
  );
  return <FlowCtx.Provider value={value}>{children}</FlowCtx.Provider>;
}

export function useFlow() {
  const c = useContext(FlowCtx);
  if (!c) throw new Error('useFlow outside FlowProvider');
  return c;
}

/** Poll a typed loader every `everyMs` (0 = once); reloads when deps change. Keeps the last good data on error. */
export function usePoll<T>(load: () => Promise<T>, deps: unknown[] = [], everyMs = 0): { data: T | null; error: string | null; reload: () => void } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const [n, setN] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    let alive = true;
    loader
      .current()
      .then((d) => alive && setState({ data: d, error: null }))
      .catch((e: Error) => alive && setState((s) => ({ data: s.data, error: e.message })));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, ...deps]);
  useEffect(() => {
    if (!everyMs) return;
    const id = window.setInterval(() => setN((x) => x + 1), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return { ...state, reload: () => setN((x) => x + 1) };
}
