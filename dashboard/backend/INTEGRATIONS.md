# Integration ports

The backend has three input ports. Each one lives in `src/integrations/<port>/` and talks to the rest of
the backend only through the services (`src/services/`). Payloads follow the FlowGuard data contract (`src/domain/contract.js`).
Check them all at once with `GET /api/integrations/status`.

FlowGuard is read-only toward the machine: no port writes to the PLC.

## IoT (ESP32 pods, edge gateway) — `src/integrations/iot/`

| | |
|---|---|
| Consumes | MQTT `flowguard/#`: `pod/{podId}/telemetry`, `line/state`, `batch/complete`, `operator/stop-reason`, `alert`, `advice/suggestion` |
| Produces | `operator/stop-reason` from dashboard buttons; with `MQTT_MIRROR=1` (sim mode) every `src:"sim"` message |
| Validation | `payload-validation.js`: required fields and enums per contract; unknown fields are ignored and passed through. Rejected payloads are counted and logged (one line per topic per 10 s) |
| Liveness | `pod-registry.js`: `online` < `POD_STALE_MS` (5 s) since the last reading, then `stale`; `offline` = never seen |
| No gateway LineState | `line-assembler.js` builds one from the pods every second (`src:"pod"`, `derived:true`) |

Plug in the real gateway: run Mosquitto on the gateway (1883), then start the backend with
`SOURCE=mqtt MQTT_URL=mqtt://<gateway-ip>:1883`. Each ESP32 publishes JSON on
`flowguard/pod/<podId>/telemetry` with `ts`, `src:"pod"`, `podId`, `values` (numbers only) and `unit`.
Test without hardware: `npm run dev-broker` and `node tools/fake-pod.js --scenario drift`.
To keep the simulator and add one real pod: `SOURCE=sim MQTT_URL=...`. A real reading wins over the
simulated one for 10 s.

```mermaid
sequenceDiagram
  participant Pod as ESP32 pod
  participant Broker as Mosquitto
  participant IoT as iot/mqtt-client
  participant Svc as line + alert services
  participant UI as Dashboard (WS)
  Pod->>Broker: flowguard/pod/level-ibc/telemetry
  Broker->>IoT: message
  IoT->>IoT: parse, validate (reject + log if malformed)
  IoT->>Svc: ingestPod / ingestLine
  Svc-->>UI: { topic, payload } on /ws
  Note over IoT,Svc: every 1 s: assemble LineState if no gateway, run rules + suggestions, mark stale pods
```

## Digital twin (Unity WebGL or three.js preview) — `src/integrations/twin/`

| | |
|---|---|
| Serves | `/twin/*` from `TWIN_DIR` (default `../digital-twin/WebGLBuild`), `Cache-Control: no-cache`, `Content-Encoding` + inner `Content-Type` for `.br` / `.gz`, `application/wasm` for wasm. 404 `TWIN_NOT_BUILT` until `index.html` exists |
| Consumes | `src:"twin"` messages on `/ws` (or MQTT): `line/state`, `batch/complete`, `alert` |
| Produces | re-broadcast of accepted twin messages, unchanged (`src` stays `"twin"`); `flowguard/sim/cmd` after each `POST /api/sim/cmd` so a STANDALONE twin follows the dashboard |
| Loops | a message is never sent back to the socket that sent it, and the same message seen again within 10 s (e.g. on WS and MQTT) is dropped |
| Status | `connected` = a twin message in the last 10 s |

Plug in the Unity build: in Unity, File → Build Settings → WebGL, output folder
`digital-twin/WebGLBuild` (keep Gzip + Decompression Fallback). Restart nothing: the folder is read on each
request. The twin connects to `ws://<page host>/ws` by itself (see `digital-twin/UNITY-WEBGL-INTEGRATION.md`).

```mermaid
sequenceDiagram
  participant Twin as Unity twin (iframe)
  participant WS as transport/ws
  participant TA as twin-adapter
  participant UI as Other WS clients
  Twin->>WS: { topic: batch/complete, payload: {src:"twin"} }
  WS->>TA: accept(topic, payload, origin)
  TA->>TA: drop echo? validate
  TA-->>UI: same envelope (not back to Twin)
  UI->>WS: POST /api/sim/cmd (HTTP)
  TA-->>Twin: flowguard/sim/cmd
```
