// FlowGuardBootstrap.cs
// Builds the WHOLE digital twin scene in code when you press Play:
//   floor, IBC tank, pump, pipes, blue chain conveyor, stainless filler frame with
//   6 diving nozzles, input/middle/output pneumatic stoppers, bottles, capper, labeller,
//   rotary table, packing table, lights, orbit camera with preset views,
//   and all the logic components (simulation, bridge, HUD, experiments).
//
// You only need ONE GameObject in the scene with this component
// (menu FlowGuard > Setup Scene creates it for you).
// No 3D models, prefabs or Asset Store packages are needed: everything is a primitive.
// Dimensions are in metres and are model parameters (assumptions are marked).
using UnityEngine;
using UnityEngine.Rendering;

namespace FlowGuard
{
    [DefaultExecutionOrder(-100)] // run before the other FlowGuard scripts
    public class FlowGuardBootstrap : MonoBehaviour
    {
        [Tooltip("Material asset using the URP Lit shader (created by FlowGuard > Setup Scene). Keeps the shader in WebGL builds.")]
        public Material baseMaterial;
        [Tooltip("Start in AS_IS (today) or TO_BE (with FlowGuard).")]
        public string startMode = "AS_IS";
        public RunMode startRunMode = RunMode.Standalone;
        [Tooltip("Seed of the random stream (same as the web preview).")]
        public int seed = 20261130;
        [Tooltip("WebSocket of the dashboard backend. In WebGL the page host is used automatically.")]
        public string wsUrl = "ws://localhost:4000/ws";

        // layout (metres). Bottle and pitch values: see the parameters in LineSimulation.cs
        const float ConveyorY = 0.85f;      // top of the chain (assumption, typical working height)
        const float ConveyorW = 0.12f;      // chain width
        const float ConvStartX = -3.2f, ConvEndX = 3.6f;
        const float ExitStopX = 0.25f;
        const float Pitch = 0.0725f;        // nozzle pitch 72.5 mm (assumption)
        const float BottleD = 0.072f;       // bottle diameter 72 mm (assumption)
        const float QueueFrontX = -0.36f;
        const float CapperX = 1.6f;
        const float ManifoldY = 1.55f;

        Transform root;

        static float SlotX(int k) { return ExitStopX - (k - 0.5f) * Pitch; }

        void Awake()
        {
            Shapes.ClearCache();
            Shapes.Template = baseMaterial;
            root = Shapes.Group("FlowGuardLine", null, Vector3.zero);

            // logic components
            var ctrl = GetOrAdd<TwinController>(gameObject);
            ctrl.runMode = startRunMode;
            var sim = GetComponent<LineSimulation>();
            if (sim == null)
            {
                sim = gameObject.AddComponent<LineSimulation>(); // Awake runs now with default seed...
            }
            sim.seed = seed; sim.startMode = startMode;
            if (sim.Engine != null) sim.Engine.Reset((uint)seed, startMode); // ...so re-seed it with ours
            ctrl.sim = sim;

            var bridgeGo = GameObject.Find("TwinBridge");
            if (bridgeGo == null) bridgeGo = new GameObject("TwinBridge");
            var bridge = GetOrAdd<TwinBridge>(bridgeGo);
            bridge.wsUrl = wsUrl;
            ctrl.bridge = bridge;

            GetOrAdd<KpiHud>(gameObject);
            GetOrAdd<ExperimentRunner>(gameObject);

            // scene
            BuildEnvironment();
            var vis = GetOrAdd<LineVisualizer>(gameObject);
            BuildConveyor(vis);
            BuildFiller(vis);
            BuildStoppers(vis);
            BuildBottles(vis);
            BuildFeed(vis);
            BuildDownstream(vis);
            vis.conveyorY = ConveyorY; vis.exitStopX = ExitStopX; vis.pitch = Pitch; vis.bottleDia = BottleD;
            vis.queueFrontX = QueueFrontX; vis.capperX = CapperX; vis.outfeedEndX = ConvEndX - 0.1f; vis.conveyorStartX = ConvStartX;

            ctrl.cameraRig = BuildCamera();
        }

        static T GetOrAdd<T>(GameObject go) where T : Component
        {
            var c = go.GetComponent<T>();
            return c != null ? c : go.AddComponent<T>();
        }

        void BuildEnvironment()
        {
            Shapes.Box("Floor", root, new Vector3(0.5f, -0.01f, 0.5f), new Vector3(14f, 0.02f, 9f), Palette.Floor, 0f, 0.2f, false);
            // floor safety lines (yellow) around the filler
            var yellow = new Color(0.95f, 0.8f, 0.1f);
            Shapes.Box("SafetyLineFront", root, new Vector3(0.1f, 0.001f, -0.9f), new Vector3(2.2f, 0.004f, 0.05f), yellow, 0f, 0.2f, false);
            Shapes.Box("SafetyLineBack", root, new Vector3(0.1f, 0.001f, 0.9f), new Vector3(2.2f, 0.004f, 0.05f), yellow, 0f, 0.2f, false);

            // light: reuse the scene's directional light if there is one
            Light sun = null;
            foreach (var l in FindObjectsByType<Light>(FindObjectsSortMode.None)) if (l.type == LightType.Directional) { sun = l; break; }
            if (sun == null)
            {
                var lg = new GameObject("Sun");
                sun = lg.AddComponent<Light>();
                sun.type = LightType.Directional;
            }
            sun.transform.rotation = Quaternion.Euler(50f, -30f, 0f);
            sun.intensity = 1.2f;
            sun.shadows = LightShadows.Soft;
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = new Color(0.62f, 0.66f, 0.72f);
            RenderSettings.ambientEquatorColor = new Color(0.45f, 0.46f, 0.48f);
            RenderSettings.ambientGroundColor = new Color(0.25f, 0.25f, 0.26f);
        }

        void BuildConveyor(LineVisualizer vis)
        {
            var conv = Shapes.Group("Conveyor", root, Vector3.zero);
            float len = ConvEndX - ConvStartX, cx = (ConvStartX + ConvEndX) * 0.5f;
            var bed = Shapes.Box("Bed", conv, new Vector3(cx, ConveyorY - 0.04f, 0), new Vector3(len, 0.06f, 0.16f), Palette.Steel, 0.9f, 0.6f, true);
            Shapes.Box("Chain", conv, new Vector3(cx, ConveyorY - 0.006f, 0), new Vector3(len, 0.012f, ConveyorW), Palette.ChainBlue, 0f, 0.5f, false);
            // moving slats so the chain visibly runs
            for (float x = ConvStartX; x < ConvEndX; x += 0.1f)
                vis.chainSlats.Add(Shapes.Box("Slat", conv, new Vector3(x, ConveyorY + 0.0005f, 0), new Vector3(0.012f, 0.002f, ConveyorW), new Color(0.06f, 0.22f, 0.6f), 0f, 0.4f, false).transform);
            // guide rails (two stainless rods each side) - the "guide-rail play" of the misalignment model
            foreach (float z in new[] { -0.048f, 0.048f })
                foreach (float y in new[] { 0.10f, 0.19f })
                    Shapes.Pipe("GuideRail", conv, new Vector3(ConvStartX, ConveyorY + y, z), new Vector3(ConvEndX, ConveyorY + y, z), 0.008f, Palette.Steel, 0.9f, 0.7f);
            for (float x = ConvStartX + 0.2f; x < ConvEndX; x += 1.2f)
            {
                if (x > -0.7f && x < 0.8f) continue; // the filler cabinet supports this part
                Shapes.Box("Leg", conv, new Vector3(x, (ConveyorY - 0.07f) * 0.5f, 0), new Vector3(0.04f, ConveyorY - 0.07f, 0.12f), Palette.Steel, 0.9f, 0.6f, false);
            }
            Shapes.Tag(bed, "conveyor", "Chain conveyor", new Vector3(-2.2f, 0.35f, 0));
        }

        void BuildFiller(LineVisualizer vis)
        {
            var f = Shapes.Group("Filler", root, new Vector3(0.05f, 0, 0));
            // lower cabinet (conveyor passes over it) and drip tray
            Shapes.Box("Cabinet", f, new Vector3(0, 0.39f, 0), new Vector3(1.3f, 0.76f, 0.9f), Palette.Steel, 0.85f, 0.55f, true);
            Shapes.Box("DripTray", f, new Vector3(0, ConveyorY - 0.08f, 0), new Vector3(0.8f, 0.02f, 0.5f), Palette.SteelDark, 0.9f, 0.6f, false);
            // frame posts and top housing
            foreach (float x in new[] { -0.62f, 0.62f })
                foreach (float z in new[] { -0.42f, 0.42f })
                    Shapes.Box("Post", f, new Vector3(x, 1.4f, z), new Vector3(0.05f, 1.3f, 0.05f), Palette.Steel, 0.9f, 0.6f, false);
            var housing = Shapes.Box("TopHousing", f, new Vector3(0, 2.1f, 0), new Vector3(1.3f, 0.3f, 0.9f), Palette.Steel, 0.85f, 0.55f, true);
            vis.fillerTag = Shapes.Tag(housing, "filler", "filler (6 nozzles)", new Vector3(0, 0.35f, 0));
            // nozzle carriage / manifold (world x of nozzles is computed from the exit stopper)
            float xMin = SlotX(6) - 0.06f, xMax = SlotX(1) + 0.06f;
            Shapes.Pipe("Manifold", root, new Vector3(xMin, ManifoldY, 0), new Vector3(xMax, ManifoldY, 0), 0.06f, Palette.Steel, 0.9f, 0.7f);
            Shapes.Pipe("Carriage", root, new Vector3(xMin, ManifoldY + 0.18f, 0), new Vector3(xMax, ManifoldY + 0.18f, 0), 0.03f, Palette.SteelDark, 0.9f, 0.6f);
            Shapes.Pipe("Column", root, new Vector3(SlotX(1) + 0.2f, ConveyorY, 0.15f), new Vector3(SlotX(1) + 0.2f, 1.95f, 0.15f), 0.07f, Palette.Steel, 0.9f, 0.6f);
            // 6 nozzles
            vis.nozzles = new NozzleController[6];
            for (int k = 1; k <= 6; k++)
            {
                var g = new GameObject("Nozzle" + k);
                g.transform.SetParent(root, false);
                g.transform.position = new Vector3(SlotX(k), ConveyorY, 0);
                var nc = g.AddComponent<NozzleController>();
                nc.Build(k, ManifoldY - ConveyorY);
                vis.nozzles[k - 1] = nc;
                // pink product hose from the manifold to the nozzle
                Shapes.Pipe("Hose" + k, root, new Vector3(SlotX(k), ManifoldY + 0.02f, 0.03f), new Vector3(SlotX(k) + 0.03f, ManifoldY + 0.25f, 0.12f), 0.018f, new Color(1f, 0.5f, 0.75f), 0f, 0.6f);
            }
            // Delta HMI on the front
            var hmi = Shapes.Box("DeltaHMI", f, new Vector3(0.45f, 1.45f, -0.47f), new Vector3(0.26f, 0.19f, 0.04f), Palette.Black, 0f, 0.6f, true);
            Shapes.Box("Screen", hmi.transform, new Vector3(0, 0, -0.55f), new Vector3(0.85f, 0.8f, 0.1f), Palette.HmiBlue, 0f, 0.9f, false);
            Shapes.Tag(hmi, "hmi", "Delta HMI", new Vector3(0, 0.18f, 0));
            // stack light: green / amber / red
            var lamp = Shapes.Group("StackLight", f, new Vector3(0.55f, 2.25f, -0.3f));
            Shapes.Cylinder("Pole", lamp, new Vector3(0, 0.05f, 0), new Vector3(0.02f, 0.05f, 0.02f), Palette.SteelDark, 0.8f, 0.5f, false);
            vis.lampRed = Shapes.Cylinder("Red", lamp, new Vector3(0, 0.26f, 0), new Vector3(0.06f, 0.035f, 0.06f), Palette.Black, 0f, 0.8f, false).GetComponent<Renderer>();
            vis.lampAmber = Shapes.Cylinder("Amber", lamp, new Vector3(0, 0.19f, 0), new Vector3(0.06f, 0.035f, 0.06f), Palette.Black, 0f, 0.8f, false).GetComponent<Renderer>();
            vis.lampGreen = Shapes.Cylinder("Green", lamp, new Vector3(0, 0.12f, 0), new Vector3(0.06f, 0.035f, 0.06f), Palette.Black, 0f, 0.8f, false).GetComponent<Renderer>();
            // FlowGuard clip-on pods (FlowGuard hardware), small boxes in FlowGuard green
            var pod = new Color(0.1f, 0.75f, 0.55f);
            Shapes.Tag(Shapes.Box("PodCamera", root, new Vector3(0.05f, 1.32f, -0.38f), new Vector3(0.08f, 0.06f, 0.06f), pod, 0f, 0.5f, true), "camera-alignment", "Camera pod", new Vector3(0, 0.1f, 0));
            Shapes.Tag(Shapes.Box("PodVibration", f, new Vector3(-0.62f, 1.0f, -0.46f), new Vector3(0.05f, 0.05f, 0.03f), pod, 0f, 0.5f, true), "vibration-filler", "Vibration pod", new Vector3(0, 0.1f, 0));
        }

        void BuildStoppers(LineVisualizer vis)
        {
            vis.outputStopper = MakeStopper("output", ExitStopX + 0.035f);
            vis.middleStopper = MakeStopper("middle", SlotX(6) - BottleD * 0.5f - 0.03f);
            vis.inputStopper = MakeStopper("input", QueueFrontX + BottleD * 0.5f + 0.03f);
            // pneumatic regulator + FlowGuard pressure pod
            var reg = Shapes.Box("AirRegulator", root, new Vector3(-0.6f, 1.1f, -0.5f), new Vector3(0.08f, 0.14f, 0.06f), Palette.SteelDark, 0.6f, 0.5f, true);
            Shapes.Tag(reg, "pneumatics", "Air regulator", new Vector3(0, 0.15f, 0));
            Shapes.Tag(Shapes.Box("PodPressure", root, new Vector3(-0.6f, 1.22f, -0.5f), new Vector3(0.05f, 0.05f, 0.04f), new Color(0.1f, 0.75f, 0.55f), 0f, 0.5f, true), "pressure-pneumatic", "Pressure pod", new Vector3(0, 0.08f, 0)).showLabel = false;
        }

        StopperController MakeStopper(string name, float x)
        {
            var g = new GameObject("Stopper_" + name);
            g.transform.SetParent(root, false);
            g.transform.position = new Vector3(x, ConveyorY, 0);
            var sc = g.AddComponent<StopperController>();
            sc.Build(name, ConveyorW);
            return sc;
        }

        void BuildBottles(LineVisualizer vis)
        {
            var parent = Shapes.Group("Bottles", root, Vector3.zero);
            for (int i = 0; i < 48; i++)
            {
                var g = new GameObject("Bottle" + i);
                g.transform.SetParent(parent, false);
                var b = g.AddComponent<BottleAgent>();
                b.Build(BottleD);
                b.role = BottleAgent.Role.Hidden;
                vis.pool.Add(b);
            }
            for (int j = 0; j < 12; j++)
            {
                var g = new GameObject("QueueBottle" + j);
                g.transform.SetParent(parent, false);
                var b = g.AddComponent<BottleAgent>();
                b.Build(BottleD);
                b.role = BottleAgent.Role.Queue;
                vis.queueBottles.Add(b);
            }
        }

        void BuildFeed(LineVisualizer vis)
        {
            // IBC tank behind the line
            var ibcGo = new GameObject("IBC");
            ibcGo.transform.SetParent(root, false);
            ibcGo.transform.position = new Vector3(-2.6f, 0, 1.5f);
            var ibc = ibcGo.AddComponent<IbcTank>();
            ibc.Build();
            vis.ibc = ibc;
            Shapes.Tag(Shapes.Box("PodLevel", ibcGo.transform, new Vector3(0, 1.2f, 0), new Vector3(0.08f, 0.04f, 0.08f), new Color(0.1f, 0.75f, 0.55f), 0f, 0.5f, true), "level-ibc", "Level pod", new Vector3(0, 0.1f, 0)).showLabel = false;

            // pump + motor
            var pump = Shapes.Group("Pump", root, new Vector3(-1.5f, 0, 1.0f));
            var pbase = Shapes.Box("Base", pump, new Vector3(0, 0.05f, 0), new Vector3(0.5f, 0.1f, 0.25f), Palette.SteelDark, 0.6f, 0.4f, true);
            Shapes.Tag(pbase, "pump", "Dosing pump", new Vector3(0, 0.45f, 0));
            var motor = Shapes.Pipe("Motor", pump, new Vector3(-0.22f, 0.2f, 0), new Vector3(0.0f, 0.2f, 0), 0.16f, Palette.PumpBlue, 0.3f, 0.5f);
            motor.AddComponent<BoxCollider>();
            Shapes.Pipe("PumpHead", pump, new Vector3(0.05f, 0.2f, 0), new Vector3(0.2f, 0.2f, 0), 0.13f, Palette.Steel, 0.9f, 0.6f);
            var rotor = Shapes.Group("Rotor", pump, new Vector3(0.025f, 0.2f, 0));
            rotor.localRotation = Quaternion.Euler(0, 0, 90f);   // local Y = along the shaft
            Shapes.Box("Coupling", rotor, Vector3.zero, new Vector3(0.12f, 0.03f, 0.04f), Palette.Orange, 0f, 0.5f, false);
            vis.pumpRotor = rotor;
            Shapes.Tag(Shapes.Box("PodCurrent", pump, new Vector3(-0.12f, 0.33f, 0), new Vector3(0.06f, 0.04f, 0.05f), new Color(0.1f, 0.75f, 0.55f), 0f, 0.5f, true), "current-pump", "Current pod", new Vector3(0, 0.08f, 0)).showLabel = false;

            // product pipe: IBC outlet -> pump -> up -> filler manifold
            var pipeCol = Palette.Steel;
            Shapes.Pipe("Pipe1", root, new Vector3(-2.4f, 0.23f, 0.85f), new Vector3(-1.72f, 0.2f, 1.0f), 0.04f, pipeCol, 0.9f, 0.7f);
            Shapes.Pipe("Pipe2", root, new Vector3(-1.3f, 0.2f, 1.0f), new Vector3(-1.3f, 1.85f, 1.0f), 0.04f, pipeCol, 0.9f, 0.7f);
            Shapes.Pipe("Pipe3", root, new Vector3(-1.3f, 1.85f, 1.0f), new Vector3(SlotX(6) - 0.06f, 1.85f, 0.3f), 0.04f, pipeCol, 0.9f, 0.7f);
            Shapes.Pipe("Pipe4", root, new Vector3(SlotX(6) - 0.06f, 1.85f, 0.3f), new Vector3(SlotX(6) - 0.06f, ManifoldY, 0f), 0.04f, pipeCol, 0.9f, 0.7f);
        }

        void BuildDownstream(LineVisualizer vis)
        {
            // accumulation zone + manual cap placing + capper (press head + spinning discs)
            var cap = Shapes.Group("Capper", root, new Vector3(CapperX, ConveyorY, 0));
            foreach (float z in new[] { -0.2f, 0.2f })
                Shapes.Box("Post", cap, new Vector3(0, 0.3f, z), new Vector3(0.05f, 0.6f, 0.05f), Palette.Steel, 0.9f, 0.6f, false);
            var beam = Shapes.Box("Beam", cap, new Vector3(0, 0.62f, 0), new Vector3(0.12f, 0.06f, 0.46f), Palette.Steel, 0.9f, 0.6f, true);
            Shapes.Tag(beam, "capper", "Capper", new Vector3(0, 0.2f, 0));
            var head = Shapes.Group("Head", cap, new Vector3(0, 0.42f, 0));
            Shapes.Cylinder("Press", head, Vector3.zero, new Vector3(0.06f, 0.1f, 0.06f), Palette.SteelDark, 0.8f, 0.5f, false);
            vis.capperHead = head;
            var dl = Shapes.Group("DiscL", cap, new Vector3(0, 0.22f, -0.075f));
            Shapes.Cylinder("Disc", dl, Vector3.zero, new Vector3(0.07f, 0.008f, 0.07f), Palette.Black, 0f, 0.4f, false);
            Shapes.Box("Mark", dl, new Vector3(0.025f, 0.009f, 0), new Vector3(0.02f, 0.002f, 0.01f), Palette.Orange, 0f, 0.4f, false);
            var dr = Shapes.Group("DiscR", cap, new Vector3(0, 0.22f, 0.075f));
            Shapes.Cylinder("Disc", dr, Vector3.zero, new Vector3(0.07f, 0.008f, 0.07f), Palette.Black, 0f, 0.4f, false);
            Shapes.Box("Mark", dr, new Vector3(0.025f, 0.009f, 0), new Vector3(0.02f, 0.002f, 0.01f), Palette.Orange, 0f, 0.4f, false);
            vis.capperDiscL = dl; vis.capperDiscR = dr;
            Shapes.Tag(Shapes.Box("PodCounter", root, new Vector3(3.0f, ConveyorY + 0.12f, -0.12f), new Vector3(0.05f, 0.05f, 0.05f), new Color(0.1f, 0.75f, 0.55f), 0f, 0.5f, true), "counter-outfeed", "Outfeed counter pod", new Vector3(0, 0.1f, 0));

            // labeller + date coder (static)
            var lab = Shapes.Box("Labeller", root, new Vector3(2.4f, ConveyorY + 0.2f, 0.3f), new Vector3(0.4f, 0.4f, 0.3f), Palette.Steel, 0.8f, 0.5f, true);
            Shapes.Tag(lab, "labeller", "Labeller + date coder", new Vector3(0, 0.35f, 0));
            // rotary table, packing table with cartons, case taper
            var rot = Shapes.Cylinder("RotaryTable", root, new Vector3(4.1f, ConveyorY - 0.02f, 0), new Vector3(1.0f, 0.02f, 1.0f), Palette.Steel, 0.9f, 0.7f, true);
            Shapes.Cylinder("RotaryLeg", root, new Vector3(4.1f, (ConveyorY - 0.04f) * 0.5f, 0), new Vector3(0.08f, (ConveyorY - 0.04f) * 0.5f, 0.08f), Palette.SteelDark, 0.8f, 0.5f, false);
            Shapes.Tag(rot, "packing", "Rotary table + manual packing (12 x 650 ml)", new Vector3(0, 0.4f, 0));
            Shapes.Box("PackTable", root, new Vector3(4.3f, 0.4f, 1.3f), new Vector3(1.2f, 0.8f, 0.7f), Palette.SteelDark, 0.6f, 0.4f, false);
            for (int i = 0; i < 3; i++)
                Shapes.Box("Carton" + i, root, new Vector3(3.95f + i * 0.33f, 0.92f, 1.3f), new Vector3(0.3f, 0.24f, 0.23f), Palette.Cardboard, 0f, 0.2f, false);
            var taper = Shapes.Box("CaseTaper", root, new Vector3(5.4f, 0.55f, 1.3f), new Vector3(0.8f, 1.1f, 0.6f), new Color(0.2f, 0.4f, 0.75f), 0.2f, 0.4f, true);
            Shapes.Tag(taper, "case-taper", "Case taper", new Vector3(0, 0.75f, 0));
        }

        CameraRig BuildCamera()
        {
            Camera cam = Camera.main;
            if (cam == null)
            {
                var cg = new GameObject("Main Camera");
                cg.tag = "MainCamera";
                cam = cg.AddComponent<Camera>();
            }
            cam.nearClipPlane = 0.05f;
            cam.farClipPlane = 100f;
            cam.fieldOfView = 45f;
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.16f, 0.18f, 0.21f);
            var rig = GetOrAdd<CameraRig>(cam.gameObject);
            rig.cam = cam;
            // preset views: pivot, distance, yaw (0 = looking from the operator side), pitch
            rig.AddView("overview", new Vector3(0.6f, 0.9f, 0.4f), 7.5f, -20f, 28f);
            rig.AddView("filler", new Vector3(0.05f, 1.2f, 0f), 2.0f, 0f, 12f);
            for (int k = 1; k <= 6; k++) rig.AddView("nozzle-" + k, new Vector3(SlotX(k), ConveyorY + 0.2f, 0f), 0.75f, 0f, 12f);
            rig.AddView("camera-alignment", new Vector3(0.05f, 1.1f, 0f), 1.0f, 0f, 10f);
            rig.AddView("ibc", new Vector3(-2.6f, 0.7f, 1.5f), 3.2f, 25f, 20f);
            rig.AddView("level-ibc", new Vector3(-2.6f, 0.9f, 1.5f), 2.5f, 25f, 30f);
            rig.AddView("pump", new Vector3(-1.5f, 0.35f, 1.0f), 1.6f, 10f, 25f);
            rig.AddView("current-pump", new Vector3(-1.5f, 0.35f, 1.0f), 1.2f, 10f, 25f);
            rig.AddView("pneumatics", new Vector3(-0.1f, 0.95f, 0.05f), 1.3f, 30f, 28f);
            rig.AddView("pressure-pneumatic", new Vector3(-0.6f, 1.1f, -0.5f), 0.8f, 0f, 10f);
            rig.AddView("conveyor", new Vector3(0.2f, 0.9f, 0f), 4.8f, -10f, 35f);
            rig.AddView("vibration-filler", new Vector3(-0.57f, 1.0f, -0.46f), 1.0f, 20f, 15f);
            rig.AddView("capper", new Vector3(CapperX, 1.05f, 0f), 1.6f, -20f, 15f);
            rig.AddView("counter-outfeed", new Vector3(3.0f, 1.0f, 0f), 1.4f, -15f, 20f);
            rig.AddView("labeller", new Vector3(2.4f, 1.0f, 0.2f), 1.8f, -15f, 20f);
            rig.AddView("packing", new Vector3(4.4f, 0.9f, 0.6f), 3.0f, -30f, 30f);
            rig.AddView("case-taper", new Vector3(5.2f, 0.8f, 1.2f), 2.5f, -30f, 25f);
            rig.AddView("hmi", new Vector3(0.5f, 1.45f, -0.47f), 0.8f, 0f, 5f);
            rig.SnapTo("overview");
            return rig;
        }
    }
}
