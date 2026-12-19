// BlenderLineAnimator.cs — makes the imported Blender line move (baseline mechanics).
// Reads the same TwinController.Current state LineVisualizer uses and drives the Blender parts:
//   bottles   : each pooled BottleAgent wears a copy of the Blender bottle of the active recipe
//               (round / oval / jerrycan, see Recipes.cs); LineVisualizer moves them.
//   nozzles   : the carriage drops until the bells sit on the mouths (depends on the bottle height),
//               then each inner tip slides into its bottle and rises with the liquid (bottom-up).
//               Ring = alignment (green ok / amber off-centre / red spill / grey nozzle off).
//   sensors   : red photo-cells on the orange hoses light up (LED + beam) when they see a bottle.
//   verrins   : rods push INTO the conveyor (+Z) when closed and pull back when open.
//   leak      : when a nozzle spills, a liquid stream falls from the tip to the chain, splashes,
//               a puddle spreads and drips off the chain edge; wiped when CLEANING ends.
//   conveyor, IBC level, stack light as before.
// Values here are visual, not measured (strokes, speeds, puddle growth).
using System.Collections.Generic;
using UnityEngine;

namespace FlowGuard
{
    public class BlenderLineAnimator : MonoBehaviour
    {
        public float riseWithFill = 0.20f;   // bottom-up filling
        public float exitStroke = 0.065f;    // exit rod reaches across the bottle path (visual)
        public float entryStroke = 0.070f;   // entry rod presses the bottle against the far rail (visual)
        public float beltTile = 0.0381f;     // 1 UV tile = one chain slat (matches the Blender UVs)
        public float beltEndX = 1.80f;       // bottles past the Blender belt end are hidden
        const float BellRestBottomY = 1.17f, TipRestBottomY = 1.21f;

        TwinController ctrl;
        LineVisualizer vis;
        Transform root, carriage, stopExit, stopEntry, ibcLevel, rollerA, rollerB, puddle;
        readonly Transform[] tips = new Transform[6];
        readonly Vector3[] tipBase = new Vector3[6];
        readonly float[] tipOff = new float[6];
        readonly Renderer[] rings = new Renderer[6];
        readonly int[] ringLevel = { -1, -1, -1, -1, -1, -1 };
        readonly Transform[] streams = new Transform[6];
        readonly ParticleSystem[] splash = new ParticleSystem[6];
        ParticleSystem edgeDrip;
        Renderer ledEntry, ledExit; LineRenderer beamEntry, beamExit;
        Vector3 carriageBase, exitBase, entryBase, ibcScale; int ibcAxis = 1;
        Material beltMat, liquidMat; Renderer[] lamps = new Renderer[3];
        readonly List<BottleAgent> dressed = new List<BottleAgent>();
        readonly Transform[] forms = new Transform[3];
        int formVersion = -1; BottleShape form = BottleShape.Round;
        float carriageOff, puddleR, puddleX; string lastState = "", tracePhase = null; bool traceIn, traceOut;
        bool ready;

        float Drop { get { return BellRestBottomY - (vis.conveyorY + Recipes.Height(form)); } }
        float TipDepth { get { return TipRestBottomY - Drop - (vis.conveyorY + 0.03f); } }

        void Update()
        {
            if (!ready) { TrySetup(); return; }
            if (formVersion != Recipes.Version) { formVersion = Recipes.Version; Reskin(Recipes.ShapeOf(Recipes.Active)); }
            var s = ctrl.Current;
            if (s == null) return;
            float dt = Time.deltaTime;
            bool shadow = ctrl.runMode == RunMode.Shadow;   // linked: the dashboard line's speed, its pause shows as state IDLE
            bool paused = !shadow && ctrl.sim != null && ctrl.sim.Engine.Paused;
            float speed = shadow ? Mathf.Clamp(ctrl.ShadowSpeed, 0f, 20f) : ctrl.sim != null ? Mathf.Clamp(ctrl.sim.speed, 0f, 20f) : 1f;
            if (paused) speed = 0f;
            float k = dt * Mathf.Max(speed, 1f);
            if (paused) k = 0f;
            string phase = s.phase ?? "";
            bool running = s.state == "RUNNING";
            bool filling = running && (phase == "FILL_FAST" || phase == "FILL_SLOW");

            // nozzle carriage: down onto the mouths while filling
            carriageOff = Mathf.MoveTowards(carriageOff, filling ? -Drop : 0f, k * 0.25f);
            if (carriage) carriage.position = carriageBase + Vector3.up * carriageOff;
            bool seated = carriageOff <= -Drop + 0.002f;
            bool anyLeak = false;
            for (int i = 0; i < 6; i++)
            {
                NozzleDto n = s.nozzles != null && i < s.nozzles.Length ? s.nozzles[i] : null;
                float target = (seated && filling && n != null && n.on) ? -(TipDepth - riseWithFill * n.fillPct / 100f) : 0f;
                tipOff[i] = Mathf.MoveTowards(tipOff[i], target, k * (target < tipOff[i] ? 0.9f : 0.5f));
                if (tips[i]) tips[i].localPosition = tipBase[i] + tips[i].parent.InverseTransformVector(Vector3.up * tipOff[i]);
                int lvl = n == null ? 1 : !n.on ? 0 : n.spill ? 3 : Mathf.Abs(n.offsetMm) > 3.5f ? 2 : 1;
                if (rings[i] && lvl != ringLevel[i])
                {
                    ringLevel[i] = lvl;
                    Color c = lvl == 0 ? new Color(0.35f, 0.35f, 0.35f) : lvl == 1 ? new Color(0.1f, 0.8f, 0.3f) : lvl == 2 ? new Color(1f, 0.65f, 0.1f) : new Color(0.95f, 0.1f, 0.1f);
                    rings[i].material.SetColor("_BaseColor", c);
                    rings[i].material.SetColor("_EmissionColor", c * (lvl >= 2 ? 1.5f : 0.3f));
                }
                bool leak = n != null && n.on && n.spill && filling && seated && !paused;
                Leak(i, leak, n);
                if (leak) { anyLeak = true; var tr = tips[i] ? tips[i].GetComponent<Renderer>() : null; if (tr) puddleX = tr.bounds.center.x; }   // mesh origin is not at the tip
            }

            // puddle spreads while liquid falls, drips off the chain edge, wiped when CLEANING ends
            if (anyLeak) puddleR = Mathf.Min(0.11f, puddleR + k * 0.012f);
            if (lastState == "CLEANING" && s.state != "CLEANING") { puddleR = 0f; edgeDrip.Clear(); }
            lastState = s.state;
            puddle.gameObject.SetActive(puddleR > 0.001f);
            puddle.position = new Vector3(puddleX, vis.conveyorY + 0.0025f, -0.03f);
            puddle.localScale = new Vector3(puddleR * 2f, 0.0012f, puddleR * 1.2f);
            var de = edgeDrip.emission; de.enabled = puddleR > 0.03f && !paused;
            de.rateOverTime = 6f + 40f * puddleR;
            edgeDrip.transform.position = new Vector3(puddleX, vis.conveyorY - 0.004f, -0.068f);

            // sensors and verrins (true = closed = rod pushed into the bottle path)
            if (s.sensors != null)
            {
                Sensor(ledEntry, beamEntry, s.sensors.entry);
                Sensor(ledExit, beamExit, s.sensors.exit);
            }
            if (s.stoppers != null)
            {
                // trace for checking the verrin sequence in Player.log
                // (compared field by field: no string built every frame)
                if (phase != tracePhase || s.stoppers.input != traceIn || s.stoppers.output != traceOut)
                {
                    tracePhase = phase; traceIn = s.stoppers.input; traceOut = s.stoppers.output;
                    Debug.Log(string.Format(System.Globalization.CultureInfo.InvariantCulture,
                        "[FG-VERRIN] t={0:0.0} {1} frac={2:0.00} entryCount={3} exitVerrin={4} entryVerrin={5} exitRodOut={6:0.000} entryRodOut={7:0.000}",
                        Time.time, phase, s.phaseFrac, s.sensors != null ? s.sensors.entryCount : -1,
                        s.stoppers.output ? "CLOSED" : "OPEN", s.stoppers.input ? "CLOSED" : "OPEN",
                        stopExit ? stopExit.position.z - exitBase.z : 0f, stopEntry ? stopEntry.position.z - entryBase.z : 0f));
                }
                float vr = Mathf.Max(k, dt) * 0.4f;
                if (stopExit) stopExit.position = Vector3.MoveTowards(stopExit.position, exitBase + Vector3.forward * (s.stoppers.output ? exitStroke : 0f), vr);
                if (stopEntry) stopEntry.position = Vector3.MoveTowards(stopEntry.position, entryBase + Vector3.forward * (s.stoppers.input ? entryStroke : 0f), vr);
            }

            // conveyor
            bool chain = running && (phase == "INDEXING" || phase == "RELEASING");
            if (chain)
            {
                float v = vis.conveyorSpeed * speed * dt;
                if (beltMat) beltMat.mainTextureOffset += new Vector2(0f, v / beltTile);
                float deg = v / 0.05f * Mathf.Rad2Deg;   // roller radius ≈ 50 mm (visual)
                if (rollerA) rollerA.Rotate(Vector3.forward, -deg, Space.World);
                if (rollerB) rollerB.Rotate(Vector3.forward, -deg, Space.World);
            }

            // IBC level
            if (ibcLevel && s.ibc != null)
            {
                var sc = ibcScale; sc[ibcAxis] = ibcScale[ibcAxis] * Mathf.Clamp(s.ibc.levelPct / 100f, 0.001f, 1f);
                ibcLevel.localScale = sc;
            }

            foreach (var b in dressed) SetVisible(b, b.transform.position.x < beltEndX);

            Lamp(0, s.state == "RUNNING", new Color(0.2f, 1f, 0.3f));
            Lamp(1, s.state == "IDLE" || s.state == "CHANGEOVER" || s.state == "CLEANING", new Color(1f, 0.65f, 0.1f));
            Lamp(2, s.state == "STOPPED" || s.state == "FAULT", new Color(1f, 0.15f, 0.1f));
        }

        // liquid stream from the nozzle tip down to the chain (in front of the bottle when it hits the shoulder)
        void Leak(int i, bool on, NozzleDto n)
        {
            var st = streams[i]; var ps = splash[i];
            if (st == null) return;
            if (st.gameObject.activeSelf != on) st.gameObject.SetActive(on);
            var em = ps.emission; em.enabled = on;
            if (!on || !tips[i]) return;
            var tr = tips[i].GetComponent<Renderer>();
            float top = tr != null ? tr.bounds.min.y : vis.conveyorY + 0.3f;
            float x = tips[i].position.x; if (tr != null) x = tr.bounds.center.x;
            float z = n.bottle ? -0.040f : 0f;                 // misaligned: runs down the outside of the bottle
            if (n.bottle) top = vis.conveyorY + Recipes.Height(form) - 0.01f;
            float bottom = vis.conveyorY + 0.002f;
            float w = 0.011f + 0.002f * Mathf.Sin(Time.time * 37f + i);
            st.position = new Vector3(x, (top + bottom) * 0.5f, z);
            st.localScale = new Vector3(w, Mathf.Max(0.001f, (top - bottom) * 0.5f), w);
            ps.transform.position = new Vector3(x, bottom + 0.002f, z);
        }

        void Sensor(Renderer ledR, LineRenderer beam, bool on)
        {
            if (ledR) ledR.material.SetColor("_EmissionColor", on ? new Color(1f, 0.1f, 0.05f) * 4f : Color.black);
            if (beam) beam.enabled = on;
        }

        void Reskin(BottleShape shape)
        {
            form = shape;
            var src = forms[(int)shape] ?? forms[0];
            if (src == null) return;
            foreach (var b in dressed)
            {
                var old = b.transform.Find("BlenderBottle");
                bool vis0 = old == null || old.gameObject.activeSelf;
                if (old) Destroy(old.gameObject);
                var skin = Instantiate(src.gameObject, b.transform);
                skin.name = "BlenderBottle";
                skin.SetActive(vis0);
                skin.transform.localPosition = Vector3.zero;
                skin.transform.rotation = src.rotation;
                skin.transform.localScale = src.lossyScale;
                b.SetForm(shape);
            }
        }

        void TrySetup()
        {
            ctrl = TwinController.Instance;
            vis = FindAnyObjectByType<LineVisualizer>();
            var rootGo = GameObject.Find("BlenderLine");
            if (ctrl == null || vis == null || rootGo == null || vis.pool.Count == 0) return;
            root = rootGo.transform;

            carriage = Find("GEO-nozzle_carriage"); if (carriage) carriageBase = carriage.position;
            stopExit = Find("GEO-stopper_exit_rod"); if (stopExit) exitBase = stopExit.position;
            stopEntry = Find("GEO-stopper_entry_rod"); if (stopEntry) entryBase = stopEntry.position;
            rollerA = Find("GEO-conveyor_roller_drive"); rollerB = Find("GEO-conveyor_roller_idler");
            var belt = Find("GEO-conveyor_belt"); if (belt) beltMat = belt.GetComponent<Renderer>().material;
            ibcLevel = Find("GEO-ibc_liquid_level");
            if (ibcLevel)
            {
                ibcScale = ibcLevel.localScale;
                float best = -1f;
                for (int a = 0; a < 3; a++)
                {
                    Vector3 ax = Vector3.zero; ax[a] = 1f;
                    float d = Mathf.Abs(Vector3.Dot(ibcLevel.TransformDirection(ax), Vector3.up));
                    if (d > best) { best = d; ibcAxis = a; }
                }
            }
            string[] lampNames = { "GEO-stacklight_green", "GEO-stacklight_amber", "GEO-stacklight_red" };
            for (int i = 0; i < 3; i++) { var t = Find(lampNames[i]); if (t) { lamps[i] = t.GetComponent<Renderer>(); lamps[i].material.EnableKeyword("_EMISSION"); } }

            // nozzles (Blender): exported unparented, so hang them on the carriage here
            if (carriage)
            {
                var parts = new List<Transform>();
                foreach (var t in root.GetComponentsInChildren<Transform>(true))
                    if (t.name.StartsWith("GEO-nozzle_0")) parts.Add(t);
                foreach (var t in parts) t.SetParent(carriage, true);
            }
            liquidMat = Shapes.Mat(new Color(0.93f, 0.30f, 0.62f), 0f, 0.92f, null);
            liquidMat.EnableKeyword("_EMISSION");
            liquidMat.SetColor("_EmissionColor", new Color(0.93f, 0.30f, 0.62f) * 0.35f);   // readable from far away
            for (int i = 0; i < 6; i++)
            {
                string n = "GEO-nozzle_0" + (i + 1);
                tips[i] = Find(n + "_tip"); if (tips[i]) tipBase[i] = tips[i].localPosition;
                var r = Find(n + "_ring"); if (r) { rings[i] = r.GetComponent<Renderer>(); rings[i].material.EnableKeyword("_EMISSION"); }
                streams[i] = Prim(PrimitiveType.Cylinder, "LeakStream" + (i + 1));
                streams[i].gameObject.SetActive(false);
                splash[i] = Drops("Splash" + (i + 1), true);
            }
            edgeDrip = Drops("EdgeDrip", false);
            // sensors
            ledEntry = Led("GEO-sensor_entry_led"); ledExit = Led("GEO-sensor_exit_led");
            beamEntry = Beam(Find("GEO-sensor_entry_head")); beamExit = Beam(Find("GEO-sensor_exit_head"));

            // bottle forms: round = the measured STANDARD bottle, oval and jerrycan parked off the line
            forms[0] = Find("GEO-bottle_01"); forms[1] = Find("GEO-bottle_oval"); forms[2] = Find("GEO-bottle_jerrycan");
            foreach (var b in AllBottles())
            {
                foreach (var r in b.GetComponentsInChildren<MeshRenderer>(true))
                    if (r.name == "Body" || r.name == "Shoulder" || r.name == "Neck") r.enabled = false;
                dressed.Add(b);
            }
            Reskin(Recipes.ShapeOf(Recipes.Active)); formVersion = Recipes.Version;
            for (int k = 1; k <= 6; k++) { var t = Find("GEO-bottle_0" + k); if (t) t.gameObject.SetActive(false); }
            if (forms[1]) forms[1].gameObject.SetActive(false);
            if (forms[2]) forms[2].gameObject.SetActive(false);

            puddle = Prim(PrimitiveType.Cylinder, "SpillPuddle");
            puddle.gameObject.SetActive(false);

            // baseline only: the FlowGuard pods are proposed FlowGuard hardware (not confirmed yet) → hide them
            foreach (var t in FindObjectsByType<Transform>(FindObjectsInactive.Exclude, FindObjectsSortMode.None))
                if (t.name.StartsWith("Pod")) t.gameObject.SetActive(false);
            ready = true;
        }

        Transform Prim(PrimitiveType type, string name)
        {
            var g = GameObject.CreatePrimitive(type);
            Destroy(g.GetComponent<Collider>());
            g.name = name;
            g.GetComponent<Renderer>().sharedMaterial = liquidMat;   // default primitive material is stripped in builds
            return g.transform;
        }

        ParticleSystem Drops(string name, bool splashUp)
        {
            var go = new GameObject(name);
            var ps = go.AddComponent<ParticleSystem>();
            ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var m = ps.main;
            m.duration = 1f; m.loop = true; m.playOnAwake = false;
            m.startLifetime = new ParticleSystem.MinMaxCurve(splashUp ? 0.25f : 0.5f, splashUp ? 0.5f : 0.8f);
            m.startSpeed = new ParticleSystem.MinMaxCurve(splashUp ? 0.25f : 0f, splashUp ? 0.6f : 0.05f);
            m.startSize = new ParticleSystem.MinMaxCurve(0.003f, splashUp ? 0.007f : 0.008f);
            m.gravityModifier = 1f; m.maxParticles = 400;
            m.simulationSpace = ParticleSystemSimulationSpace.World;
            var e = ps.emission; e.enabled = false; e.rateOverTime = splashUp ? 160f : 10f;
            var sh = ps.shape; sh.shapeType = ParticleSystemShapeType.Cone; sh.angle = splashUp ? 55f : 5f; sh.radius = splashUp ? 0.006f : 0.02f;
            go.transform.rotation = Quaternion.Euler(splashUp ? -90f : 90f, 0f, 0f);
            go.GetComponent<ParticleSystemRenderer>().sharedMaterial = liquidMat;
            ps.Play();
            return ps;
        }

        Renderer Led(string name)
        {
            var t = Find(name); if (!t) return null;
            var r = t.GetComponent<Renderer>(); r.material.EnableKeyword("_EMISSION"); return r;
        }

        LineRenderer Beam(Transform head)
        {
            if (!head) return null;
            var go = new GameObject("Beam");
            go.transform.SetParent(head, false);
            var lr = go.AddComponent<LineRenderer>();
            var h = head.GetComponent<Renderer>().bounds;
            Vector3 a = new Vector3(h.center.x, h.center.y, h.max.z);
            lr.positionCount = 2; lr.SetPosition(0, a); lr.SetPosition(1, new Vector3(a.x, a.y, 0f));
            lr.startWidth = lr.endWidth = 0.003f;
            lr.sharedMaterial = Shapes.Mat(new Color(1f, 0.1f, 0.05f), 0f, 0.5f, null);
            lr.enabled = false;
            return lr;
        }

        IEnumerable<BottleAgent> AllBottles()
        {
            foreach (var b in vis.pool) yield return b;
            foreach (var b in vis.queueBottles) yield return b;
        }

        static void SetVisible(BottleAgent b, bool v)
        {
            var t = b.transform.Find("BlenderBottle");
            if (t && t.gameObject.activeSelf != v) t.gameObject.SetActive(v);
        }

        void Lamp(int i, bool on, Color c)
        {
            if (lamps[i] == null) return;
            lamps[i].material.SetColor("_EmissionColor", on ? c * 3f : Color.black);
        }

        Transform Find(string name) { return FindDeep(root, name); }

        static Transform FindDeep(Transform t, string name)
        {
            foreach (Transform c in t) { if (c.name == name) return c; var r = FindDeep(c, name); if (r) return r; }
            return null;
        }
    }
}
