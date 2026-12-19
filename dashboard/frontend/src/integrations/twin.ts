// Bridge to the digital twin iframe (Unity WebGL build or the three.js web preview served at /twin).
// Protocol: digital-twin/UNITY-WEBGL-INTEGRATION.md, sections 2 and 3. Both directions use window.postMessage.
import type { Alert, Batch, LineState, FaultName, Mode, SimCommandName } from '../api/contract';

export const TWIN_URL = '/twin/index.html';

export type TwinRunMode = 'STANDALONE' | 'SHADOW';

/** Assets the twin camera knows. Unknown `nozzle-*` falls back to the filler, anything else to the overview. */
export type TwinAsset =
  | 'overview' | 'filler' | 'nozzle-1' | 'nozzle-2' | 'nozzle-3' | 'nozzle-4' | 'nozzle-5' | 'nozzle-6'
  | 'ibc' | 'pump' | 'pneumatics' | 'conveyor' | 'capper' | 'packing' | 'hmi' | 'labeller' | 'case-taper'
  | 'camera-alignment' | 'level-ibc' | 'current-pump' | 'pressure-pneumatic' | 'vibration-filler' | 'counter-outfeed'
  | (string & {});

/** Dashboard → twin */
export type ToTwin =
  | { type: 'focusAsset'; asset: TwinAsset }
  | { type: 'setRunMode'; runMode: TwinRunMode }
  | { type: 'setMode'; mode: Mode }
  | { type: 'injectFault'; fault: FaultName }
  | { type: 'setSpeed'; speed: number }
  | { type: 'reset' }
  | { type: 'simCmd'; cmd: { cmd: SimCommandName; arg?: unknown } }
  | { type: 'ping' };

/** Twin → dashboard */
export type FromTwin =
  | { type: 'twinReady'; payload: { runMode: TwinRunMode; mode: Mode } }
  | { type: 'twinState'; payload: LineState & { phaseFrac?: number; shiftTimeS?: number; shiftNo?: number; airBar?: number; vibrationG?: number } }
  | { type: 'twinBatch'; payload: Batch }
  | { type: 'twinAlert'; payload: Alert }
  | { type: 'twinShift'; payload: Record<string, unknown> }
  | { type: 'twinRunMode'; payload: { runMode: TwinRunMode } }
  | { type: 'assetClicked'; payload: { asset: TwinAsset } }
  | { type: 'pong'; payload: Record<string, never> };

const KNOWN = new Set(['twinReady', 'twinState', 'twinBatch', 'twinAlert', 'twinShift', 'twinRunMode', 'assetClicked', 'pong']);

/**
 * Attach to an iframe. Only messages whose source is that iframe's window are accepted.
 * Returns { send, dispose }. `send` is a no-op until the iframe has a contentWindow.
 */
export function createTwinBridge(frame: () => HTMLIFrameElement | null, onMessage: (m: FromTwin) => void) {
  const listener = (e: MessageEvent) => {
    const win = frame()?.contentWindow;
    if (!win || e.source !== win) return;
    const data = e.data as { type?: string; payload?: unknown } | null;
    if (!data || typeof data.type !== 'string' || !KNOWN.has(data.type)) return;
    onMessage({ type: data.type, payload: data.payload ?? {} } as FromTwin);
  };
  window.addEventListener('message', listener);
  return {
    send(msg: ToTwin) {
      // The twin accepts any localhost origin (see doc §1); '*' keeps the dev-server port case working.
      frame()?.contentWindow?.postMessage(msg, '*');
    },
    dispose() {
      window.removeEventListener('message', listener);
    },
  };
}
