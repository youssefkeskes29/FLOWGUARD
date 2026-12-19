# FLOWGUARD

Real-time monitoring and a digital twin for an industrial bottle-filling line. FlowGuard watches the filler, detects when a bottle is missing under a nozzle or the product tank is about to run dry, and tells the operator before product ends up on the conveyor.

## The problem

On a six-nozzle filler the entry cylinder sometimes holds back the sixth bottle. Slot 6 stays empty, nozzle 6 doses onto the conveyor, and the line stops for a cleaning that takes far longer than the spill itself. The same blindness shows up at the end of a 1000 L product tank: nobody knows how much is left, so the last row is filled short and the pump runs dry.

FlowGuard adds two cheap sensors and never touches the machine controls:

* a sensor at the sixth filling position that detects the missing bottle and raises a critical alert in time for the operator to stop the line;
* a level sensor on the tank that predicts the last cycle, so the operator can switch off the unused nozzles and change the tank as planned.

## Features

* Live overview of the line: tank level, nozzle states, shift counters, bottles per hour.
* Alert centre with acknowledgement, history and sensor health.
* Production page with KPIs, stop reasons and consumption.
* Scenarios page that replays the two cases (missing bottle 6, end of tank) with and without FlowGuard.
* Product catalogue and a two-product day plan with the drain and rinse step between them.
* Machine settings with provenance for every value (measured, read from the HMI, assumed).
* Unity digital twin embedded in the dashboard, with a three.js preview that needs no build.
* MQTT integration for the two sensors, with a fake sensor pod for testing without hardware.

## Architecture

```mermaid
flowchart LR
  ESP["Sensors (MQTT)"] -- MQTT --> BE["Backend (Node.js)"]
  SIM["Line simulator"] --> BE
  BE -- REST + WebSocket --> FE["Frontend (React)"]
  BE <-- WebSocket --> TW["Digital twin (Unity / three.js)"]
  FE -- iframe --> TW
```

## Repository layout

| Path | Content |
|---|---|
| `dashboard/backend` | Express + WebSocket + MQTT server, rules engine, simulator, tests |
| `dashboard/frontend` | React 18 + TypeScript + Vite single-page app |
| `digital-twin/unity-project` | Unity 6 project of the line |
| `digital-twin/blender` | Procedural Blender model and export scripts |
| `digital-twin/web-preview` | three.js twin sharing the same simulation engine |
| `dashboard/backend/INTEGRATIONS.md` | IoT and MQTT integration notes |
| `.env.example` | Backend configuration, copy to `dashboard/backend/.env` |

## Prerequisites

* Node.js 22.9 or newer
* Optional: Mosquitto or any MQTT broker for real sensors
* Optional: Unity 6000.6 (twin), Blender 5 (model)

## Install and run

```bash
cd dashboard
npm run install:all
npm run dev
```

The backend listens on http://localhost:4000 and the frontend on http://localhost:5173. The built-in simulator feeds the dashboard, so no hardware is required.

```bash
npm run build     # type-check and build the frontend
npm start         # start the backend only
npm --prefix backend test
```

Configuration is read from `dashboard/backend/.env`; copy `.env.example` from the repository root there.

### Without hardware (MQTT)

```bash
npm --prefix dashboard/backend run dev-broker                      # development MQTT broker
SOURCE=mqtt npm --prefix dashboard/backend start                   # backend fed by MQTT only
npm --prefix dashboard/backend run fake-pod -- --scenario bottle6  # fake sensors publishing a missing bottle 6
```

### Digital twin

```bash
node digital-twin/web-preview/build-preview.js --placeholder   # builds the three.js preview into digital-twin/WebGLBuild
```

The dashboard shows it on the Twin page, served by the backend at `/twin`. To use the Unity twin instead, open `digital-twin/unity-project` in Unity 6000.6 and use the `FlowGuard` menu (Setup Scene, Build WebGL); the build is written to the same folder.

## How the simulation works

The simulator in `dashboard/backend/src/simulation` is deterministic: a seeded random stream draws the same disturbances for both modes, so the baseline line and the FlowGuard line can be compared shift by shift. The Unity twin and the web preview run the same model.

* Baseline mode: the entry cylinder occasionally clamps bottle 6, the spill goes onto the conveyor and cleaning takes 15 minutes. Nobody knows the tank level.
* FlowGuard mode: the sixth-bottle sensor raises an alarm, the operator stops the machine and the spill is smaller; cleaning time scales with the spilled volume. The level sensor gives an early warning at 10 percent and plans a short last row.

The scenarios page (`RUN_SCENARIO IBC_END | BOTTLE6`) runs each case step by step. Every parameter is tagged with its provenance (`measured`, `hmi`, `site`, `assumption`, `derived`) in `dashboard/backend/src/domain/line-profile.js`.

## Tech stack

* Backend: Node.js, Express, ws, MQTT.js, node:test
* Frontend: React, TypeScript, Vite, three.js
* Twin: Unity 6 (URP, WebGL), Blender, three.js

## Roadmap

* Calibrate the model against measured cycle times and nozzle spacing on a real line.
* Persist alerts and KPIs in a database instead of in-memory history and snapshots.
* Authentication and roles for operators and supervisors.
* Predictive maintenance signals for the transfer pump and air supply.
* Automated end-to-end tests for the dashboard.

## Author

Youssef Keskes
