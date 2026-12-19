// Typed REST client for the dashboard backend. Every fetch in the app goes through here.
import type {
  Alert, Health, HistoryPoint, IntegrationsStatus, ShiftSummary, SimCommandName,
  SimCommandResult, SourceInfo, StateSnapshot, StopReasonCode, Product, ProductInput, Production,
  SettingsView, DayPlan, DayPlanInput,
} from './contract';

export class HttpError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers || {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const b = body as { message?: string; error?: { message?: string } | string };
    const msg = b?.message || (typeof b?.error === 'object' ? b.error?.message : typeof b?.error === 'string' ? b.error : undefined);
    throw new HttpError(msg || `HTTP ${r.status}`, r.status, body);
  }
  return body as T;
}

/** Per-field messages from a 400 answer: { fields } (products) or { error: { fields } } (schedule). */
export function errorFields(e: unknown): Record<string, string> | null {
  if (!(e instanceof HttpError) || !e.body || typeof e.body !== 'object') return null;
  const b = e.body as { fields?: Record<string, string>; error?: { fields?: Record<string, string> } };
  return b.fields ?? b.error?.fields ?? null;
}

const post = <T>(url: string, body: unknown = {}) => request<T>(url, { method: 'POST', body: JSON.stringify(body) });
const put = <T>(url: string, body: unknown = {}) => request<T>(url, { method: 'PUT', body: JSON.stringify(body) });

export const api = {
  health: () => request<Health>('/api/health'),
  state: () => request<StateSnapshot>('/api/state'),
  history: (minutes = 30, max = 600) => request<{ minutes: number; points: HistoryPoint[] }>(`/api/history?minutes=${minutes}&max=${max}`),
  ack: (id: string) => post<{ alert: Alert }>(`/api/alerts/${encodeURIComponent(id)}/ack`),
  ackAll: () => post<unknown>('/api/alerts/ack-all'),
  simCmd: (cmd: SimCommandName, arg?: unknown) => post<SimCommandResult & { source: SourceInfo }>('/api/sim/cmd', { cmd, arg }),
  stopReason: (reason: StopReasonCode, operator = 'dashboard') => post<unknown>('/api/operator/stop-reason', { reason, operator }),
  shift: () => request<{ current: ShiftSummary; previous: ShiftSummary[] }>('/api/kpi/shift'),
  products: () => request<{ activeId: string; products: Product[] }>('/api/products'),
  createProduct: (p: ProductInput) => post<{ product: Product }>('/api/products', p),
  updateProduct: (id: string, p: Partial<ProductInput>) => put<{ product: Product }>(`/api/products/${encodeURIComponent(id)}`, p),
  deleteProduct: (id: string) => request<{ ok: true }>(`/api/products/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  selectProduct: (id: string) => put<{ product: Product }>('/api/products/active', { id }),
  production: () => request<Production>('/api/production'),
  /** Owner inputs: machine settings copied from the HMI, the day plan (two products, drain between). */
  settings: () => request<SettingsView>('/api/settings'),
  saveSettings: (by: string, values: Record<string, number | string>) => put<SettingsView & { changed: number }>('/api/settings', { by, values }),
  schedule: () => request<DayPlan>('/api/schedule'),
  /** 400 { error: { code: 'BAD_SCHEDULE', fields } } → HttpError; read the fields with errorFields(). */
  saveSchedule: (body: DayPlanInput) => put<DayPlan>('/api/schedule', body),
  /** Desktop Unity twin (Windows .exe) on the PC that runs the backend. */
  twinDesktop: () => request<{ available: boolean; running: boolean; local: boolean }>('/api/twin/desktop'),
  launchTwinDesktop: () => post<{ launched: boolean; running: boolean; reason?: string }>('/api/twin/desktop/launch'),
  /** Additive endpoint. Resolves to null when the backend does not have it yet (404). */
  integrations: async (): Promise<IntegrationsStatus | null> => {
    try {
      return await request<IntegrationsStatus>('/api/integrations/status');
    } catch (e) {
      if (e instanceof HttpError && (e.status === 404 || e.status === 501)) return null;
      throw e;
    }
  },
};
