# Digital twin

A 3D twin of the bottle-filling line: IBC tank, transfer pump, six-nozzle filler, conveyor with stoppers, sensors and the operator HMI.

| Folder | Content |
|---|---|
| `unity-project/` | Unity 6 project: scene, C# scripts (`Assets/FlowGuard/Scripts`), FBX models and textures |
| `blender/` | Procedural Blender scene and the scripts that build and export the models |
| `web-preview/` | three.js version of the twin, same simulation engine, no Unity build needed |
| `UNITY-WEBGL-INTEGRATION.md` | postMessage protocol between the dashboard and the twin |

## Modes

* Baseline: the line without FlowGuard. Nobody knows the tank level or that bottle 6 is missing.
* FlowGuard: the two added sensors raise alerts and the operator reacts.

The twin runs standalone or in shadow mode, where it mirrors the line state published by the dashboard backend.

## Build

1. Open `unity-project` in Unity 6000.6.
2. Menu `FlowGuard > Setup Scene`, then `FlowGuard > Build WebGL to WebGLBuild`.
3. The backend serves `digital-twin/WebGLBuild` at `http://localhost:4000/twin/`.

Build outputs (`WebGLBuild/`, `Builds/`, Unity `Library/`) are not part of the repository. To try the twin without Unity, run `node web-preview/build-preview.js --placeholder`.

## Experiments

`node web-preview/run-experiments.js` runs the scenario plan in `web-preview/scenarios.json` and writes CSV files to `experiments/`.
