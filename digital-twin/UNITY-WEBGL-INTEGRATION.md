# Embedding the twin in the dashboard (Unity WebGL)

Applies equally to the Unity WebGL build and to the three.js web preview (`node web-preview/build-preview.js --placeholder` copies it into `WebGLBuild/`):
both speak exactly the same protocol, so the dashboard code does not change when the Unity build arrives.

## 1. Files and URL

* The backend serves `digital-twin/WebGLBuild/` as static files at **`http://localhost:4000/twin/`**.
* Unity build layout: `index.html`, `Build/WebGLBuild.loader.js`, `Build/WebGLBuild.framework.js[.gz|.unityweb]`,
  `Build/WebGLBuild.wasm[.gz|.unityweb]`, `Build/WebGLBuild.data[.gz|.unityweb]`, `TemplateData/`.
* The React dashboard embeds it in an iframe:

```tsx
<iframe
  ref={twinRef}
  src="/twin/index.html"              // same origin as the dashboard (port 4000) -> no CORS issues
  title="FlowGuard digital twin"
  style={{ width: '100%', height: 520, border: 0 }}
  allow="fullscreen"
/>
```
If the React dev server runs on another port (e.g. Vite 5173), use `src="http://localhost:4000/twin/index.html"` — still fine:
the twin accepts messages from any `http://localhost:*` / `127.0.0.1:*` origin and its WebSocket URL is derived from its own host.

## 2. Messages dashboard → twin (`iframe.contentWindow.postMessage(msg, '*')`)

| `type` | Other fields | Effect |
|---|---|---|
| `focusAsset` | `asset`: `overview`, `filler`, `nozzle-1`…`nozzle-6`, `ibc`, `pump`, `pneumatics`, `conveyor`, `capper`, `packing`, `hmi`, `labeller`, `case-taper`, or any `podId` (`camera-alignment`, `level-ibc`, `current-pump`, `pressure-pneumatic`, `vibration-filler`, `counter-outfeed`) | Camera flies to the asset (unknown `nozzle-*` → filler, unknown → overview). Use `alert.asset` directly. |
| `setRunMode` | `runMode`: `STANDALONE` \| `SHADOW` | Own simulation vs mirror of `flowguard/line/state` |
| `setMode` | `mode`: `AS_IS` \| `TO_BE` | Twin simulation mode (STANDALONE) |
| `injectFault` | `fault`: `MISALIGN` \| `IBC_EMPTY` \| `AIR_DROP` \| `VIBRATION` \| `JAM` \| `CLEANING` | Twin simulation only |
| `setSpeed` | `speed`: number (1, 10, 60, 300) | Twin simulation speed |
| `reset` | – | Restart the twin simulation with the same seed |
| `simCmd` | `cmd`: a SimCommand `{cmd, arg}` | Same semantics as `POST /api/sim/cmd`, applied to the twin |
| `ping` | – | Twin answers `pong` |

```ts
const twin = () => twinRef.current?.contentWindow;
twin()?.postMessage({ type: 'focusAsset', asset: alert.asset }, '*');
```

## 3. Messages twin → dashboard (`window.parent.postMessage({type, payload}, '*')`)

| `type` | `payload` | When |
|---|---|---|
| `twinReady` | `{runMode, mode}` | On start (Unity: after the scene loads) |
| `twinState` | LineState (`src:"twin"`, + extras `phaseFrac`, `shiftTimeS`, `shiftNo`, `airBar`, `vibrationG`) | 1 Hz, STANDALONE only |
| `twinBatch` | Batch (`src:"twin"`) | Every batch, STANDALONE |
| `twinAlert` | Alert (`src:"twin"`) | Every twin alert, STANDALONE |
| `twinShift` | shift summary (`availability`, `oee`, `spills`, `downtimeMin`…; Unity sends `{shift}` only) | End of each simulated shift |
| `twinRunMode` | `{runMode}` | After a mode switch |
| `assetClicked` | `{asset}` | User clicked a machine part in 3D |
| `pong` | `{}` | Reply to `ping` |

```ts
useEffect(() => {
  const onMsg = (e: MessageEvent) => {
    if (e.source !== twinRef.current?.contentWindow) return;   // only our iframe
    const { type, payload } = e.data || {};
    if (type === 'assetClicked') selectAsset(payload.asset);
    if (type === 'twinState') setTwinState(payload);
  };
  window.addEventListener('message', onMsg);
  return () => window.removeEventListener('message', onMsg);
}, []);
```

## 4. WebSocket (`ws://<host>/ws`)

* Twin **reads**: `flowguard/line/state` (SHADOW; ignored if `src === "twin"`), `flowguard/alert` (SHADOW banner),
  `flowguard/batch/complete`, `flowguard/pod/pressure-pneumatic/telemetry` (`bar`) and `flowguard/pod/vibration-filler/telemetry` (`rmsG`)
  for the 3D stopper/vibration colours, `flowguard/sim/cmd` (STANDALONE: the twin follows the dashboard's sim buttons when the backend relays them).
* Twin **writes** (STANDALONE only, never in SHADOW to avoid loops): `{"topic":"flowguard/line/state"|"flowguard/batch/complete"|"flowguard/alert","payload":{…,"src":"twin"}}`.
  The backend may ignore, log or re-broadcast them. **Backend rule:** if it re-broadcasts, keep `src:"twin"` so clients can tell twin output from live/sim data.
* URL: in the build the twin uses `ws(s)://<page host>/ws`; override with `/twin/index.html?ws=ws://192.168.1.20:4000/ws`. The Editor uses the `wsUrl` field (`ws://localhost:4000/ws`).
* `minutesToEmpty` is `null` in baseline (no level sensor) exactly like the contract.

## 5. Server headers (backend static route for `/twin`)

Default build settings (**Gzip + Decompression Fallback**) need **no special headers**: files end in `.unityweb` and are
decompressed by the loader. Just serve the folder statically:

```js
app.use('/twin', express.static('digital-twin/WebGLBuild', {
  setHeaders(res, p) {
    if (p.endsWith('.wasm') || p.endsWith('.wasm.unityweb')) res.setHeader('Content-Type', 'application/wasm');
    res.setHeader('Cache-Control', 'no-cache');          // always the latest build during development
  }
}));
```

If you switch to **Brotli or Gzip without fallback** (smaller/faster), the server MUST send:

| File | Content-Encoding | Content-Type |
|---|---|---|
| `*.data.br` / `*.data.gz` | `br` / `gzip` | `application/octet-stream` |
| `*.framework.js.br` / `.gz` | `br` / `gzip` | `application/javascript` |
| `*.wasm.br` / `.gz` | `br` / `gzip` | `application/wasm` |
| `*.symbols.json.br` / `.gz` | `br` / `gzip` | `application/octet-stream` |

```js
setHeaders(res, p) {
  if (p.endsWith('.br')) res.setHeader('Content-Encoding', 'br');
  if (p.endsWith('.gz')) res.setHeader('Content-Encoding', 'gzip');
  if (/\.wasm(\.br|\.gz)?$/.test(p)) res.setHeader('Content-Type', 'application/wasm');
  else if (/\.js(\.br|\.gz)?$/.test(p)) res.setHeader('Content-Type', 'application/javascript');
  else if (/\.(data|symbols\.json)(\.br|\.gz)$/.test(p)) res.setHeader('Content-Type', 'application/octet-stream');
}
```
Brotli is only decoded by browsers over HTTPS (localhost is usually treated as secure, but not a LAN IP) — another reason to keep Gzip + fallback.

**CORS:** not needed when the iframe comes from the same backend (port 4000). If the build is served elsewhere, add
`Access-Control-Allow-Origin: *` on `/twin/*` and on `/ws` allow the origin. No cookies/credentials are used. COOP/COEP headers are **not** required (no multithreading).

## 6. Test checklist

| # | Test | Expected |
|---|---|---|
| 1 | Open `http://localhost:4000/twin/` | Loader then 3D line; F12 console: no red errors except WebSocket retries when backend is off |
| 2 | Backend running | HUD "backend connected (N msgs)"; console `[FlowGuard] WebSocket connected` (Unity) |
| 3 | HUD ▸ SHADOW | Line follows backend state (state/phase/IBC change with the dashboard sim) |
| 4 | Dashboard injects `AIR_DROP` via `/api/sim/cmd` (SHADOW) | Twin banner `AIR_PRESSURE_LOW`, stoppers red (bar < 5.5) |
| 5 | `postMessage({type:'focusAsset', asset:'nozzle-6'})` | Camera flies to nozzle 6 |
| 6 | `postMessage({type:'setRunMode', runMode:'STANDALONE'})` then `setMode TO_BE`, `injectFault MISALIGN` | `twinAlert` ALIGN_DRIFT arrives in the parent |
| 7 | Click the IBC in 3D | Parent receives `{type:'assetClicked', payload:{asset:'ibc'}}` |
| 8 | Parent receives `twinState` once per second in STANDALONE | yes, `src:"twin"` |
| 9 | Resize the dashboard / iframe | Canvas follows, HUD stays readable (Unity HUD scales with height) |
| 10 | Disconnect network cable / stop backend | Twin keeps running STANDALONE, retries every 3 s, no freeze |
| 11 | Reload page 5× | Loads each time < 10 s on a typical laptop (Unity build) |

Quick console test from the dashboard page (F12):
```js
const f = document.querySelector('iframe'); window.addEventListener('message', e => console.log('twin ->', e.data));
f.contentWindow.postMessage({ type: 'ping' }, '*');
f.contentWindow.postMessage({ type: 'focusAsset', asset: 'ibc' }, '*');
```
