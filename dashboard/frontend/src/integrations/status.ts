// Integration health for the header indicator: IoT broker, clip-on pods, digital twin.
// Prefers GET /api/integrations/status; when the backend does not expose it, derives the same shape from existing data.
import type { IntegrationHealth, IntegrationsStatus, PodView, SourceInfo } from '../api/contract';

export interface IntegrationRow { key: 'broker' | 'pods' | 'twin'; name: string; status: IntegrationHealth; detail: string }

const POD_STALE_MS = 5000;

export function derivedIntegrations(input: {
  source: SourceInfo | null;
  pods: Record<string, PodView>;
  twinAvailable: boolean;
  now?: number;
}): IntegrationRow[] {
  const now = input.now ?? Date.now();
  const mq = input.source?.mqtt;
  const sim = input.source?.source !== 'mqtt';
  const pods = Object.values(input.pods);
  const fresh = pods.filter((p) => p.latest && p.lastWallMs && now - p.lastWallMs < POD_STALE_MS);
  const real = fresh.filter((p) => p.src === 'pod');
  return [
    {
      key: 'broker',
      name: 'MQTT broker',
      status: mq ? (mq.connected ? 'ok' : 'down') : 'off',
      detail: mq ? `${mq.connected ? 'Connected to' : 'Cannot reach'} ${mq.url}` : 'Not configured. The simulator feeds the dashboard.',
    },
    {
      key: 'pods',
      name: 'Clip-on pods',
      status: pods.length === 0 ? 'down' : fresh.length === pods.length ? 'ok' : fresh.length ? 'degraded' : 'down',
      detail: real.length
        ? `${real.length} real pod${real.length > 1 ? 's' : ''} reporting, ${fresh.length} of ${pods.length} fresh`
        : sim
          ? `${fresh.length} of ${pods.length} simulated pods reporting`
          : `${fresh.length} of ${pods.length} pods reporting`,
    },
    {
      key: 'twin',
      name: 'Digital twin',
      status: input.twinAvailable ? 'ok' : 'off',
      detail: input.twinAvailable ? 'Build served at /twin' : 'No build at /twin yet. The 3D preview stands in.',
    },
  ];
}

/** Replace derived rows with what the backend reports, where it reports something. */
export function mergeIntegrations(derived: IntegrationRow[], server: IntegrationsStatus | null): IntegrationRow[] {
  if (!server) return derived;
  const rows = new Map(derived.map((r) => [r.key, r]));
  const set = (key: IntegrationRow['key'], status: IntegrationHealth, detail: string) => rows.set(key, { ...rows.get(key)!, status, detail });

  const iot = server.iot;
  if (iot) {
    const b = iot.broker;
    if (!iot.enabled || !b) set('broker', 'off', 'Not configured. The simulator feeds the dashboard.');
    else set('broker', b.connected ? 'ok' : 'down', b.connected ? `Connected to ${b.url ?? 'broker'}` : `Cannot reach ${b.url ?? 'broker'}${b.lastError ? `: ${b.lastError}` : ''}`);
    const p = iot.pods;
    if (p && typeof p.online === 'number') {
      const total = (p.online ?? 0) + (p.stale ?? 0) + (p.offline ?? 0);
      const real = p.list?.filter((x) => x.src === 'pod' && x.status === 'online').length ?? 0;
      set('pods', total === 0 || p.online === 0 ? 'down' : p.online === total ? 'ok' : 'degraded',
        `${p.online} of ${total} reporting${real ? `, ${real} real` : server.source === 'sim' ? ', simulated' : ''}${p.stale ? `, ${p.stale} stale` : ''}`);
    }
  }
  const t = server.twin;
  if (t) {
    const built = t.build?.available;
    set('twin', t.connected ? 'ok' : built ? 'ok' : 'off',
      t.connected ? `Twin connected, last message ${t.lastMessage?.ageS ?? 0} s ago` : built ? 'Build served at /twin; opens on Twin & simulation' : 'No build at /twin yet. The 3D preview stands in.');
  }
  return derived.map((r) => rows.get(r.key)!);
}

export function overall(rows: IntegrationRow[]): IntegrationHealth {
  if (rows.some((r) => r.status === 'down')) return 'down';
  if (rows.some((r) => r.status === 'degraded')) return 'degraded';
  return 'ok';
}
