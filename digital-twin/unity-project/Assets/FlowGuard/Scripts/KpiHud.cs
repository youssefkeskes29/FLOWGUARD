// KpiHud.cs
// On-screen control panel drawn with IMGUI (OnGUI): zero setup, no Canvas, no fonts to import.
//   Left panel : STANDALONE/SHADOW, baseline/FlowGuard, speed 1x/10x/60x/300x, pause, reset,
//                fault injection buttons, live KPIs (availability, performance, quality, OEE...)
//   Right panel: camera preset views + "Run experiments"
//   Top        : alert banner (latest alert, coloured by severity)
//   3D labels  : names of the assets floating over the machine (from AssetTag)
// Press H to hide/show the HUD (useful for clean screenshots).
using System.Globalization;
using UnityEngine;

namespace FlowGuard
{
    public class KpiHud : MonoBehaviour
    {
        public static KpiHud Instance { get; private set; }
        public bool visible = true;
        public bool showLabels = true;

        TwinController ctrl;
        ExperimentRunner runner;
        float scale = 1f;
        Rect leftRect, rightRect, bannerRect;
        GUIStyle title, label, small, value, box, banner, worldLabel, btnOn;
        Texture2D texPanel, texOk, texWarn, texBad, texInfo, texLabel;
        Vector2 alertScroll;

        static readonly string[] Faults = { "MISALIGN", "IBC_EMPTY", "AIR_DROP", "CLEANING" };
        static readonly string[] Views = { "overview", "filler", "nozzle-6", "ibc", "pump", "pneumatics", "conveyor", "capper", "packing", "hmi" };
        static readonly float[] Speeds = { 1f, 5f, 10f };
        static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        void Awake()
        {
            Instance = this;
            texPanel = Solid(new Color(0.08f, 0.09f, 0.11f, 0.86f));
            texOk = Solid(new Color(0.10f, 0.55f, 0.25f, 0.95f));
            texWarn = Solid(new Color(0.75f, 0.50f, 0.05f, 0.95f));
            texBad = Solid(new Color(0.75f, 0.12f, 0.10f, 0.95f));
            texInfo = Solid(new Color(0.15f, 0.35f, 0.70f, 0.95f));
            texLabel = Solid(new Color(0f, 0f, 0f, 0.55f));
        }

        void Start()
        {
            ctrl = TwinController.Instance;
            runner = FindFirstObjectByType<ExperimentRunner>();
        }

        static Texture2D Solid(Color c)
        {
            var t = new Texture2D(1, 1);
            t.SetPixel(0, 0, c);
            t.Apply();
            return t;
        }

        void MakeStyles()
        {
            if (title != null) return;
            title = new GUIStyle(GUI.skin.label) { fontSize = 16, fontStyle = FontStyle.Bold };
            title.normal.textColor = Color.white;
            label = new GUIStyle(GUI.skin.label) { fontSize = 12 };
            label.normal.textColor = new Color(0.85f, 0.88f, 0.92f);
            small = new GUIStyle(label) { fontSize = 10, wordWrap = true };
            value = new GUIStyle(label) { fontSize = 18, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            value.normal.textColor = Color.white;
            box = new GUIStyle(GUI.skin.box);
            box.normal.background = texPanel;
            banner = new GUIStyle(GUI.skin.box) { fontSize = 15, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter, wordWrap = true };
            banner.normal.textColor = Color.white;
            worldLabel = new GUIStyle(GUI.skin.label) { fontSize = 11, alignment = TextAnchor.MiddleCenter };
            worldLabel.normal.textColor = Color.white;
            worldLabel.normal.background = texLabel;
            btnOn = new GUIStyle(GUI.skin.button) { fontStyle = FontStyle.Bold };
            btnOn.normal.background = texInfo;
            btnOn.normal.textColor = Color.white;
        }

        /// <summary>True if the (unscaled, top-left origin) GUI position is over a HUD panel.</summary>
        public bool IsOverHud(Vector2 p)
        {
            if (!visible) return false;
            Vector2 q = p / scale;
            return leftRect.Contains(q) || rightRect.Contains(q) || bannerRect.Contains(q);
        }

        void OnGUI()
        {
            if (ctrl == null) ctrl = TwinController.Instance;
            Event e = Event.current;
            if (e.type == EventType.KeyDown && e.keyCode == KeyCode.H) { visible = !visible; e.Use(); }
            if (ctrl == null || ctrl.Current == null) return;
            MakeStyles();
            GUI.matrix = Matrix4x4.identity;
            if (showLabels) DrawWorldLabels();
            if (!visible) return;

            scale = Mathf.Clamp(Screen.height / 900f, 0.75f, 2f);
            GUI.matrix = Matrix4x4.TRS(Vector3.zero, Quaternion.identity, new Vector3(scale, scale, 1f));
            float w = Screen.width / scale, h = Screen.height / scale;
            leftRect = new Rect(10, 10, 330, Mathf.Min(h - 20, 640));
            rightRect = new Rect(w - 170, 10, 160, Mathf.Min(h - 20, 470));
            DrawLeft();
            DrawRight();
            DrawBanner(w);
        }

        void DrawLeft()
        {
            var s = ctrl.Current;
            var sim = ctrl.sim;
            GUILayout.BeginArea(leftRect, box);
            GUILayout.Label("FlowGuard Digital Twin", title);
            GUILayout.Label("filler - " + (s.recipe ?? "STANDARD 650 ML"), small);

            // run mode
            GUILayout.BeginHorizontal();
            if (GUILayout.Button("STANDALONE", ctrl.runMode == RunMode.Standalone ? btnOn : GUI.skin.button)) ctrl.SetRunMode(RunMode.Standalone);
            if (GUILayout.Button("SHADOW (live)", ctrl.runMode == RunMode.Shadow ? btnOn : GUI.skin.button)) ctrl.SetRunMode(RunMode.Shadow);
            GUILayout.EndHorizontal();
            var br = ctrl.bridge;
            string ws = br == null ? "no bridge" : br.Connected ? "backend connected (" + br.MessagesReceived + " msgs)" : "backend offline (retrying)";
            if (ctrl.runMode == RunMode.Shadow && Time.unscaledTime - ctrl.LastShadowMessageTime > 3f) ws += " - waiting for live line/state";
            GUILayout.Label("WebSocket: " + ws, small);

            if (ctrl.runMode == RunMode.Standalone && sim != null)
            {
                string mode = sim.Engine.Mode;
                GUILayout.BeginHorizontal();
                if (GUILayout.Button("Baseline (today)", mode == "AS_IS" ? btnOn : GUI.skin.button)) sim.SetMode("AS_IS");
                if (GUILayout.Button("FlowGuard", mode == "TO_BE" ? btnOn : GUI.skin.button)) sim.SetMode("TO_BE");
                GUILayout.EndHorizontal();
                GUILayout.BeginHorizontal();
                GUILayout.Label("Speed", label, GUILayout.Width(42));
                foreach (float sp in Speeds)
                    if (GUILayout.Button(sp.ToString("0", Inv) + "x", Mathf.Approximately(sim.speed, sp) ? btnOn : GUI.skin.button)) sim.SetSpeed(sp);
                GUILayout.EndHorizontal();
                GUILayout.BeginHorizontal();
                if (GUILayout.Button(sim.Engine.Paused ? "Resume" : "Pause")) sim.Engine.Paused = !sim.Engine.Paused;
                if (GUILayout.Button("Reset (same seed)")) sim.ResetSim();
                GUILayout.EndHorizontal();
                GUILayout.Label("Inject fault:", label);
                for (int i = 0; i < Faults.Length; i += 3)
                {
                    GUILayout.BeginHorizontal();
                    for (int j = i; j < i + 3 && j < Faults.Length; j++)
                        if (GUILayout.Button(Faults[j])) sim.Inject(Faults[j]);
                    GUILayout.EndHorizontal();
                }
            }
            else GUILayout.Label("SHADOW: the twin mirrors the real line. Controls are on the dashboard.", small);

            // state line
            GUILayout.Space(4);
            string clock = "";
            if (s.shiftTimeS > 0) { int m = (int)(s.shiftTimeS / 60f); clock = "  shift " + s.shiftNo + "  " + (m / 60).ToString("00") + ":" + (m % 60).ToString("00"); }
            GUILayout.Label("State: " + s.state + (string.IsNullOrEmpty(s.stopReason) ? "" : " (" + s.stopReason + ")") + "   Phase: " + s.phase + clock, label);

            // KPIs
            if (s.kpi != null)
            {
                GUILayout.BeginHorizontal();
                Kpi("Availability", s.kpi.availability, "%", 80f, 65f);
                Kpi("Performance", s.kpi.performance, "%", 90f, 75f);
                Kpi("Quality", s.kpi.quality, "%", 99.9f, 99.5f);
                Kpi("OEE", s.kpi.oee, "%", 75f, 60f);
                GUILayout.EndHorizontal();
                GUILayout.Label("Bottles/h: " + s.kpi.bottlesPerHour.ToString("0", Inv) + "    Energy: " + s.kpi.energyWhPerBottle.ToString("0.00", Inv) + " Wh/bottle", label);
            }
            if (s.counters != null)
                GUILayout.Label("Output: " + s.counters.output + "   Spills this shift: " + s.counters.spillsShift + "   Total counter: " + s.counters.total, label);
            if (s.ibc != null)
                GUILayout.Label("IBC: " + s.ibc.litres.ToString("0", Inv) + " L (" + s.ibc.levelPct.ToString("0", Inv) + " %)   " +
                    (s.ibc.minutesToEmpty >= 0 ? "empty in " + s.ibc.minutesToEmpty.ToString("0", Inv) + " min" : "time to empty: unknown (no sensor)"), label);
            GUILayout.Label("Air: " + s.airBar.ToString("0.0", Inv) + " bar   Vibration: " + s.vibrationG.ToString("0.00", Inv) + " g", label);

            // nozzle offsets
            if (s.nozzles != null && s.nozzles.Length > 0)
            {
                var sb = new System.Text.StringBuilder("Offsets (mm): ");
                foreach (var n in s.nozzles) sb.Append("N" + n.id + " " + n.offsetMm.ToString("+0.0;-0.0", Inv) + (n.spill ? "!" : "") + "  ");
                GUILayout.Label(sb.ToString(), small);
                GUILayout.Label("Bottle offsets are drawn x" + ctrl.offsetExaggeration.ToString("0", Inv) + " so they are visible.", small);
            }
            if (ctrl.LastShift != null)
            {
                var ls = ctrl.LastShift;
                GUILayout.Label("Last shift: A " + ls.availability.ToString("0.0", Inv) + " %, OEE " + ls.oee.ToString("0.0", Inv) + " %, spills " + ls.spills +
                    ", downtime " + ls.downtimeMin.ToString("0", Inv) + " min", small);
            }

            // recent alerts list
            GUILayout.Label("Recent alerts:", label);
            alertScroll = GUILayout.BeginScrollView(alertScroll, GUILayout.Height(90));
            foreach (var a in ctrl.RecentAlerts) GUILayout.Label("[" + a.severity + "] " + a.code + " - " + a.message, small);
            GUILayout.EndScrollView();
            GUILayout.EndArea();
        }

        void Kpi(string name, float v, string unit, float good, float warn)
        {
            var st = new GUIStyle(box);
            st.normal.background = v >= good ? texOk : v >= warn ? texWarn : texBad;
            GUILayout.BeginVertical(st, GUILayout.Width(74));
            GUILayout.Label(v.ToString("0.0", Inv) + unit, value);
            GUILayout.Label(name, small);
            GUILayout.EndVertical();
        }

        void DrawRight()
        {
            GUILayout.BeginArea(rightRect, box);
            GUILayout.Label("Views", title);
            var rig = ctrl.cameraRig;
            foreach (var v in Views)
                if (GUILayout.Button(v, rig != null && rig.currentView == v ? btnOn : GUI.skin.button) && rig != null) rig.Focus(v);
            GUILayout.Space(6);
            GUILayout.Label("Experiments", label);
            if (runner != null)
            {
                if (!runner.Running)
                {
                    if (GUILayout.Button("Run experiments (CSV)")) runner.RunAll();
                }
                else GUILayout.Label(runner.Progress, small);
                if (!string.IsNullOrEmpty(runner.LastOutput)) GUILayout.Label(runner.LastOutput, small);
            }
            GUILayout.Label("Drag: rotate  Shift/middle: pan  Wheel: zoom  Click: focus  H: hide", small);
            GUILayout.EndArea();
        }

        void DrawBanner(float w)
        {
            bannerRect = new Rect(0, 0, 0, 0);
            if (ctrl.RecentAlerts.Count == 0 || Time.unscaledTime - ctrl.LastAlertTime > 8f) return;
            var a = ctrl.RecentAlerts[0];
            var st = new GUIStyle(banner);
            st.normal.background = a.severity == "CRITICAL" || a.severity == "ALARM" ? texBad : a.severity == "WARNING" ? texWarn : texInfo;
            bannerRect = new Rect(w * 0.5f - 260, 10, 520, 46);
            if (GUI.Button(bannerRect, a.severity + "  " + a.code + "\n" + a.message, st)) ctrl.FocusAsset(a.asset);
        }

        readonly GUIContent labelContent = new GUIContent();

        void DrawWorldLabels()
        {
            var cam = ctrl.cameraRig != null ? ctrl.cameraRig.cam : Camera.main;
            if (cam == null) return;
            foreach (var t in AssetTag.All)
            {
                if (t == null || !t.showLabel) continue;
                Vector3 wp = t.LabelWorldPosition;
                float dist = Vector3.Distance(cam.transform.position, wp);
                bool isNozzle = t.assetId.StartsWith("nozzle");
                if (dist > (isNozzle ? 2.5f : 12f)) continue;
                Vector3 sp = cam.WorldToScreenPoint(wp);
                if (sp.z <= 0) continue;
                string txt = t.Display;   // cached string + reused GUIContent: no garbage per label per OnGUI
                labelContent.text = txt;
                Vector2 size = worldLabel.CalcSize(labelContent);
                GUI.Label(new Rect(sp.x - size.x * 0.5f - 4, Screen.height - sp.y - size.y * 0.5f, size.x + 8, size.y + 2), txt, worldLabel);
            }
        }
    }
}
