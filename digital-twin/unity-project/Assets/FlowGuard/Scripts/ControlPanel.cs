// ControlPanel.cs — line control of the twin (uGUI, no OnGUI).
// A "LINE CONTROL" button (top left) opens and closes a pop-up panel, so the simulation stays free to look at.
// Panel: MODE (baseline today / FlowGuard) · PRODUCT (STANDARD, one button) · SPEED (1× 10× 60×, Pause, Reset)
// · SCENARIOS (faults and the 1 h bottle change) · INFO (countdown of the running stop, IBC, last alert).
// CAMERA views sit in their own bar at the bottom of the screen, always visible: the panel grows with the scenario
// text and used to push them off-screen.
// With the Blender line present it hides the procedural parts the Blender model already has
// (IBC, pump, pipes, filler, nozzles, stoppers) so nothing appears twice.
// Talks only to TwinController.Instance.sim (same calls as TwinBridge) or to the dashboard (linked), never to the PLC.
// The twin is the FlowGuard line (FlowGuard fitted), like production: no MODE card. Start with -fgcompare to get the
// baseline / FlowGuard MODE card back.
// Start-up options: -fgview <view>  -fginject <fault>  -fgrecipe "<recipe name>"  -fgmode AS_IS|TO_BE  -fgpanel (open the panel)
//                  -fgnoui (hide the panel, launcher and camera bar)  -fgshot <png> [-fgshotdelay <s>] (screenshot, then quit)
//                  -fgscenario IBC_END|BOTTLE6|BOTTLE6_INTIME (run a  scenario in the -fgmode mode, 3 s after start)
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace FlowGuard
{
    public class ControlPanel : MonoBehaviour
    {
        public bool hideImguiHud = true;
        public string blenderRootName = "BlenderLine";
        public const string MainProduct = "STANDARD 650 ML";

        // palette of the dashboard (tokens.css): blue, violet, green, orange, amber, red, magenta
        static readonly Color Navy = new Color32(0x10, 0x14, 0x2B, 0xF5);
        static readonly Color CardBg = new Color32(0x1E, 0x24, 0x44, 0xFF);
        static readonly Color Ink = new Color32(0xEE, 0xF0, 0xFA, 0xFF);
        static readonly Color Ink2 = new Color32(0xA9, 0xAE, 0xCB, 0xFF);
        static readonly Color Blue = new Color32(0x39, 0x87, 0xE5, 0xFF);
        static readonly Color Violet = new Color32(0x7D, 0x70, 0xE3, 0xFF);
        static readonly Color Green = new Color32(0x19, 0x9E, 0x70, 0xFF);
        static readonly Color Amber = new Color32(0xC9, 0x85, 0x00, 0xFF);
        static readonly Color Red = new Color32(0xD0, 0x3B, 0x3B, 0xFF);
        static readonly Color Pink = new Color32(0xD5, 0x51, 0x81, 0xFF);
        static readonly Color Slate = new Color32(0x5B, 0x62, 0x80, 0xFF);

        static readonly string[] Faults = { "BOTTLE6_HELD", "IBC_EMPTY", "NO_BOTTLES", "CLEANING", "PRODUCT_CHANGE" };
        static readonly CultureInfo Inv = CultureInfo.InvariantCulture;
        // procedural objects (children of "FlowGuardLine") that the Blender model replaces
        static readonly string[] Duplicates = { "IBC", "Pump", "Filler", "Manifold", "Carriage", "Column", "AirRegulator", "Nozzle", "Hose", "Pipe", "Stopper_" };

        class Pill { public Image img; public Text txt; public Button btn; public string label; public Color on; public System.Func<bool> isOn; }

        Font font;
        GameObject blenderRoot;
        bool alertHooked, open, compare;
        GameObject uiRoot;
        string shotPath; float shotAt = 8f, quitAt = -1f;
        CanvasGroup panelGroup;
        Image launcherImg, modeDot;
        Text productName, infoKind, infoTime, infoSub, ibcLine, lastAlert, pauseLabel, runLabel, scenTitle, scenSteps, scenNote, scenResult;
        Pill inTimeBtn;
        readonly List<Pill> pills = new List<Pill>();
        // state read by the button highlights (set at 4 Hz in Refresh)
        string curMode = "TO_BE"; float curSpeed = 1f; bool curPaused, curRunningProduct;

        LineSimulation Sim { get { return TwinController.Instance != null ? TwinController.Instance.sim : null; } }
        CameraRig Rig { get { return TwinController.Instance != null ? TwinController.Instance.cameraRig : null; } }

        void Start()
        {
            font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            blenderRoot = GameObject.Find(blenderRootName);
            if (hideImguiHud && KpiHud.Instance != null) KpiHud.Instance.visible = false;
            if (blenderRoot != null && GetComponent<BlenderLineAnimator>() == null) gameObject.AddComponent<BlenderLineAnimator>();
            if (blenderRoot != null && GetComponent<ModeLayout>() == null) gameObject.AddComponent<ModeLayout>();
            if (GetComponent<HmiStartStop>() == null) gameObject.AddComponent<HmiStartStop>();
            if (GetComponent<ScenarioBanner>() == null) gameObject.AddComponent<ScenarioBanner>();
            if (System.Array.IndexOf(System.Environment.GetCommandLineArgs(), "-fgpanel") >= 0) open = true;
            compare = System.Array.IndexOf(System.Environment.GetCommandLineArgs(), "-fgcompare") >= 0;
            if (!compare && Sim != null) Sim.SetMode("TO_BE");   // production twin: FlowGuard only
            EnsureEventSystem();
            Build();
        }

        void EnsureEventSystem()
        {
            if (FindAnyObjectByType<EventSystem>() != null) return;
            var es = new GameObject("EventSystem", typeof(EventSystem));
#if ENABLE_INPUT_SYSTEM
            es.AddComponent<UnityEngine.InputSystem.UI.InputSystemUIInputModule>();
#else
            es.AddComponent<StandaloneInputModule>();
#endif
        }

        // layout
        void Build()
        {
            var cv = new GameObject("FG_ControlPanel", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            uiRoot = cv;
            cv.transform.SetParent(transform, false);
            var canvas = cv.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 20;
            var sc = cv.GetComponent<CanvasScaler>();
            sc.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            sc.referenceResolution = new Vector2(1600, 900);
            sc.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            sc.matchWidthOrHeight = 1f;   // scale with the window height: the whole panel always fits

            BuildLauncher(cv.transform);

            var panel = Box(cv.transform, "Panel", Navy);
            panelGroup = panel.AddComponent<CanvasGroup>();
            panelGroup.alpha = open ? 1f : 0f;
            var rt = panel.GetComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = rt.pivot = new Vector2(0, 1);
            rt.anchoredPosition = new Vector2(14, -64);
            rt.sizeDelta = new Vector2(340, 0);
            var v = panel.AddComponent<VerticalLayoutGroup>();
            v.padding = new RectOffset(10, 10, 10, 10); v.spacing = 6;
            v.childControlHeight = v.childControlWidth = true; v.childForceExpandHeight = false;
            panel.AddComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            panel.SetActive(open);
            var p = panel.transform;

            Transform c, r;
            // mode: only with -fgcompare (the LINE CONTROL button above opens and closes the panel)
            if (compare)
            {
                c = CardBox(p, "MODE");
                r = Row(c, 34);
                Btn(r, "Baseline (today)", Slate, () => SetModeLocal("AS_IS"), 34, 13, 0, () => curMode == "AS_IS");
                Btn(r, "FlowGuard", Blue, () => SetModeLocal("TO_BE"), 34, 13, 0, () => curMode == "TO_BE");
            }

            // product: STANDARD only
            c = CardBox(p, "PRODUCT");
            productName = Label(c, MainProduct, 19, FontStyle.Bold);
            productName.color = Ink;
            runLabel = Btn(c, "Run this product", Green, RunProduct, 38, 15).txt;

            // speed
            c = CardBox(p, "SPEED");
            r = Row(c, 32);
            Btn(r, "1×", Blue, () => Speed(1), 32, 14, 0, () => !curPaused && Mathf.Approximately(curSpeed, 1f));
            Btn(r, "10×", Blue, () => Speed(10), 32, 14, 0, () => !curPaused && Mathf.Approximately(curSpeed, 10f));
            Btn(r, "60×", Blue, () => Speed(60), 32, 14, 0, () => !curPaused && Mathf.Approximately(curSpeed, 60f));
            r = Row(c, 32);
            pauseLabel = Btn(r, "Pause", Amber, TogglePause, 32, 14).txt;
            Btn(r, "Reset", Slate, () => { if (Linked) Cmd("RESET", null); else Sim?.ResetSim(); nextLabels = 0f; }, 32, 14);

            // use cases: the two faults FlowGuard watches (linked: the dashboard runs them and reacts)
            c = CardBox(p, compare ? "USE CASES (run in the selected mode)" : "USE CASES");
            Btn(c, "Bottle 6 missing", Red, () => RunScenario("BOTTLE6"), 44, 16);
            Btn(c, "Tank level low (last row)", Amber, () => RunScenario("IBC_END"), 44, 16);
            Btn(c, "Stop use case", Slate, StopScenario, 26, 12);

            // info
            c = CardBox(p, "INFO");
            scenTitle = Label(c, "", 14, FontStyle.Bold);
            scenTitle.color = Amber;
            scenSteps = Label(c, "", 12, FontStyle.Normal);
            scenNote = Label(c, "", 12, FontStyle.Normal);
            scenNote.color = Ink;
            scenResult = Label(c, "", 13, FontStyle.Bold);
            scenResult.color = Ink;
            scenTitle.gameObject.SetActive(false); scenSteps.gameObject.SetActive(false); scenNote.gameObject.SetActive(false); scenResult.gameObject.SetActive(false);
            infoKind = Label(c, "LINE RUNNING", 13, FontStyle.Bold);
            infoTime = Label(c, "", 30, FontStyle.Bold);
            infoTime.color = Ink; infoTime.gameObject.AddComponent<LayoutElement>().preferredHeight = 36;
            infoSub = Label(c, "", 12, FontStyle.Normal);
            infoSub.color = Ink2;
            ibcLine = Label(c, "", 12, FontStyle.Normal);
            ibcLine.color = Ink;
            lastAlert = Label(c, "No alert", 12, FontStyle.Normal);
            lastAlert.color = Ink2;

            BuildCameraBar(cv.transform);
        }

        // Camera views: one row pinned to the bottom centre of the screen, outside the pop-up panel, lit on the active view.
        void BuildCameraBar(Transform root)
        {
            var bar = Box(root, "CameraBar", Navy);
            var rt = bar.GetComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = rt.pivot = new Vector2(0.5f, 0f);
            rt.anchoredPosition = new Vector2(0f, 14f);
            var h = bar.AddComponent<HorizontalLayoutGroup>();
            h.padding = new RectOffset(10, 10, 8, 8); h.spacing = 6;
            h.childControlWidth = h.childControlHeight = true; h.childForceExpandWidth = h.childForceExpandHeight = false;
            h.childAlignment = TextAnchor.MiddleLeft;
            var fit = bar.AddComponent<ContentSizeFitter>();
            fit.horizontalFit = fit.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            var t = Label(bar.transform, "CAMERA", 11, FontStyle.Bold);
            t.color = Ink2; t.alignment = TextAnchor.MiddleLeft;
            var tl = t.gameObject.AddComponent<LayoutElement>(); tl.preferredWidth = 58f;
            string[,] views = {
                { "Overview", "overview" }, { "IBC + feed", "cam-ibc" }, { "Filler", "filler" }, { "Nozzles", "cam-nozzles" },
                { "Entry verrin", "cam-entry" }, { "Exit verrin", "cam-exit" }, { "HMI", "hmi" }, { "Capper", "capper" }, { "Packing", "packing" } };
            for (int i = 0; i < views.GetLength(0); i++)
            {
                string id = views[i, 1];
                string rigId = id == "hmi" ? "hmi-glass" : id;
                Btn(bar.transform, views[i, 0], Blue, () => View(id), 32, 13, 96, () => Rig != null && Rig.currentView == rigId);
            }
            bar.transform.SetAsLastSibling();   // drawn above the panel if both meet on a small window
        }

        void BuildLauncher(Transform root)
        {
            var b = Box(root, "Launcher", Violet);
            launcherImg = b.GetComponent<Image>();
            var rt = b.GetComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = rt.pivot = new Vector2(0, 1);
            rt.anchoredPosition = new Vector2(14, -14);
            rt.sizeDelta = new Vector2(214, 44);
            var btn = b.AddComponent<Button>();
            Tint(btn, launcherImg);
            btn.onClick.AddListener(() => open = !open);
            for (int i = 0; i < 3; i++)   // hamburger icon
            {
                var bar = Box(b.transform, "Bar", Color.white);
                var br = bar.GetComponent<RectTransform>();
                br.anchorMin = br.anchorMax = new Vector2(0, 0.5f); br.pivot = new Vector2(0, 0.5f);
                br.anchoredPosition = new Vector2(16, (1 - i) * 6.5f); br.sizeDelta = new Vector2(18, 3);
            }
            var t = Label(b.transform, "LINE CONTROL", 15, FontStyle.Bold);
            t.color = Color.white; t.alignment = TextAnchor.MiddleLeft;
            Stretch(t.GetComponent<RectTransform>(), 46, 0, 28, 0);
            var dot = Box(b.transform, "ModeDot", Green);
            modeDot = dot.GetComponent<Image>();
            var dr = dot.GetComponent<RectTransform>();
            dr.anchorMin = dr.anchorMax = new Vector2(1, 0.5f); dr.pivot = new Vector2(1, 0.5f);
            dr.anchoredPosition = new Vector2(-14, 0); dr.sizeDelta = new Vector2(10, 10);
        }

        // actions
        void RunProduct()
        {
            Recipes.Apply(Sim, MainProduct);
            if (Linked) { if (pausedRemote) { Cmd("RESUME", null); pausedRemote = false; } }
            else if (Sim != null && Sim.Engine != null) Sim.Engine.Paused = false;
            nextLabels = 0f;
        }

        void TogglePause()
        {
            if (Linked) { Cmd(pausedRemote ? "RESUME" : "PAUSE", null); pausedRemote = !pausedRemote; }
            else if (Sim != null) Sim.Engine.Paused = !Sim.Engine.Paused;
            nextLabels = 0f;
        }

        // camera views
        void View(string id)
        {
            var rig = Rig;
            if (rig == null) return;
            if (id == "hmi")
            {
                if (HmiStartStop.ScreenCentre == Vector3.zero) return;
                rig.AddView("hmi-glass", HmiStartStop.ScreenCentre, 0.75f, 0f, 6f);
                rig.Focus("hmi-glass"); return;
            }
            if (id.StartsWith("cam-") && blenderRoot != null)
            {
                string obj = id == "cam-ibc" ? "GEO-ibc_cage" : id == "cam-nozzles" ? "GEO-nozzle_carriage" : id == "cam-entry" ? "GEO-stopper_entry_body" : "GEO-stopper_exit_body";
                var t = FindDeep(blenderRoot.transform, obj);
                if (t == null) return;
                var r = t.GetComponent<Renderer>();
                Vector3 c = r != null ? r.bounds.center : t.position;
                if (id == "cam-ibc") rig.AddView(id, c + new Vector3(0.7f, -0.1f, -0.3f), 3.0f, 25f, 22f);
                else if (id == "cam-nozzles") rig.AddView(id, new Vector3(c.x, 1.08f, 0f), 1.15f, 0f, 8f);
                else rig.AddView(id, new Vector3(c.x, c.y + 0.12f, -0.05f), 0.6f, id == "cam-entry" ? -20f : 20f, 25f);
            }
            rig.Focus(id);
        }

        // Blender line on: hide the procedural parts the Blender model already shows.
        void ApplyModelChoice()
        {
            var line = GameObject.Find("FlowGuardLine");
            if (blenderRoot == null || line == null) return;
            foreach (Transform c in line.transform)
            {
                bool dup = false;
                foreach (var d in Duplicates) if (c.name.StartsWith(d)) { dup = true; break; }
                if (!dup) continue;
                foreach (var r in c.GetComponentsInChildren<MeshRenderer>(true)) r.enabled = false;
            }
        }

        bool modelApplied, startDone, modeInit, pausedRemote;
        float nextLabels;

        // Linked = FlowGuard twin mirroring the dashboard line: commands go to the dashboard (it owns the FlowGuard line);
        // otherwise they act on the local simulation (baseline comparison, or FlowGuard without a dashboard).
        static bool Linked { get { return TwinController.Instance != null && TwinController.Instance.Linked; } }
        static void Cmd(string cmd, string arg)
        {
            var b = TwinController.Instance != null ? TwinController.Instance.bridge : null;
            if (b != null) b.SendCommand(cmd, arg);
        }
        void Speed(float v)
        {
            if (Linked) { Cmd("SET_SPEED", v.ToString(Inv)); TwinController.Instance.HintShadowSpeed(v); }
            else Sim?.SetSpeed(v);
            nextLabels = 0f;
        }
        void Inject(string f) { if (Linked) Cmd("INJECT_FAULT", f); else Sim?.Inject(f); }

        /// <summary>Run a  scenario in the selected mode: linked (FlowGuard with the dashboard) = the dashboard runs it, else the local sim.</summary>
        void RunScenario(string id)
        {
            if (Linked) Cmd("RUN_SCENARIO", id);   // linked means FlowGuard: the dashboard line is already in TO_BE, no SET_MODE
            else Sim?.RunScenario(id);
            nextLabels = 0f;
        }

        /// <summary>Mode button: local simulation only. FlowGuard links to the dashboard by itself when it is running, baseline never does.</summary>
        void SetModeLocal(string m) { Sim?.SetMode(m); nextLabels = 0f; }

        void StopScenario()
        {
            if (Linked) Cmd("STOP_SCENARIO", null); else Sim?.StopScenario();
            nextLabels = 0f;
        }

        // step codes of contract section 4, in order
        static string[] Steps(ScenarioDto sc)
        {
            bool tobe = sc.mode == "TO_BE";
            if (sc.id == "IBC_END") return tobe ? new[] { "RUNNING", "IBC_LOW", "LAST_CYCLE", "LAST_ROW", "IBC_CHANGE", "DONE" } : new[] { "RUNNING", "DRY", "IBC_CHANGE", "DONE" };
            if (!tobe) return new[] { "RUNNING", "HELD", "SPILL", "CLEANING", "DONE" };
            // FlowGuard  the brief cleaning only exists when something spilled; hidden once we know the operator stopped in time
            if (sc.result != null && sc.result.Known && sc.result.spilledMl <= 0f) return new[] { "RUNNING", "ALARM", "OPERATOR_STOP", "RESTART", "DONE" };
            return new[] { "RUNNING", "ALARM", "OPERATOR_STOP", "CLEANING", "RESTART", "DONE" };
        }

        static string StepList(ScenarioDto sc)
        {
            var steps = Steps(sc);
            int at = System.Array.IndexOf(steps, sc.step);
            var sb = new System.Text.StringBuilder();
            for (int i = 0; i < steps.Length; i++)
            {
                string name = steps[i].Replace('_', ' ');
                if (i > 0) sb.Append('\n');
                if (i == at) sb.Append("<color=#FFD25A><b>> ").Append(name).Append("</b></color>");
                else if (at >= 0 && i < at) sb.Append("<color=#7F85A3>- ").Append(name).Append("</color>");
                else sb.Append("<color=#A9AECB>  ").Append(name).Append("</color>");
            }
            return sb.ToString();
        }

        // per-frame
        void Update()
        {
            // the bootstrap builds the procedural line after our Start: apply the model switch once it exists
            if (!modelApplied && FindAnyObjectByType<LineVisualizer>() != null) { ApplyModelChoice(); modelApplied = true; }
            if (!startDone && Time.timeSinceLevelLoad > 3f) { startDone = true; StartOptions(); }
            // -fgshot <png> captures the window at 2x after -fgshotdelay seconds, then quits
            if (shotPath != null && Time.timeSinceLevelLoad >= shotAt) { ScreenCapture.CaptureScreenshot(shotPath, 2); shotPath = null; quitAt = Time.timeSinceLevelLoad + 2f; }
            if (quitAt > 0f && Time.timeSinceLevelLoad >= quitAt) Application.Quit();
            if (panelGroup != null)   // pop-up: fade in / out
            {
                panelGroup.alpha = Mathf.MoveTowards(panelGroup.alpha, open ? 1f : 0f, Time.unscaledDeltaTime * 8f);
                bool visible = open || panelGroup.alpha > 0.01f;
                if (panelGroup.gameObject.activeSelf != visible) panelGroup.gameObject.SetActive(visible);
                panelGroup.interactable = panelGroup.blocksRaycasts = open;
                if (launcherImg != null) launcherImg.color = open ? Blue : Violet;
            }
            var s = Sim;
            if (s == null || s.Engine == null || infoKind == null) return;
            var e = s.Engine;
            // the real twin opens on the FlowGuard line (linked to the dashboard when it runs); baseline = local comparison
            if (!modeInit) { modeInit = true; s.SetMode("TO_BE"); }
            if (!alertHooked) { alertHooked = true; s.AlertRaised += a => Debug.Log("[FG-ALERT] " + e.Mode + " " + a.severity + " " + a.code + " " + a.message); }
            var ctrl = TwinController.Instance;
            var cur = ctrl != null ? ctrl.Current : null;
            bool linked = Linked;
            if (linked && cur != null && !string.IsNullOrEmpty(cur.recipe) && cur.recipe != Recipes.Active) Recipes.Apply(s, cur.recipe);   // product follows the dashboard plan
            // labels refresh at 4 Hz: building these strings every frame made garbage (GC spikes = hitches)
            if (Time.unscaledTime < nextLabels) return;
            nextLabels = Time.unscaledTime + 0.25f;
            Refresh(s, e, ctrl, cur, linked);
        }

        void Refresh(LineSimulation s, FlowGuardEngine e, TwinController ctrl, LineStateDto cur, bool linked)
        {
            bool tobe = e.Mode == "TO_BE";
            curMode = e.Mode;
            curPaused = linked ? pausedRemote : e.Paused;
            curSpeed = linked ? ctrl.ShadowSpeed : s.speed;
            curRunningProduct = Recipes.Active == MainProduct && !curPaused;
            if (modeDot != null) modeDot.color = tobe ? new Color32(0x3C, 0xC4, 0x5A, 0xFF) : new Color32(0x9A, 0xA0, 0xB8, 0xFF);
            productName.text = Recipes.Active;
            runLabel.text = curRunningProduct ? "Running this product" : "Run this product";
            pauseLabel.text = curPaused ? "Resume" : "Pause";

            // INFO: countdown of the running stop (cleaning, bottle change, IBC change)
            string reason = cur != null ? cur.stopReason : "";
            bool stopped = cur != null && !string.IsNullOrEmpty(cur.state) && cur.state != "RUNNING";
            var co = cur != null ? cur.changeover : null;
            bool drain = co != null && co.active;
            float left = cur != null ? cur.stopRemainingS : -1f;
            if (drain && left < 0f) left = co.leftMin * 60f;
            string kind; Color col; string sub = "";
            if (curPaused) { kind = "PAUSED"; col = Amber; left = -1f; }
            else if (drain) { kind = "BOTTLE CHANGE"; col = Violet; sub = "left, then " + (string.IsNullOrEmpty(co.nextProduct) ? "the next product" : co.nextProduct); }
            else if (reason == "BOTTLE6_MISSING") { kind = "OPERATOR STOP"; col = Red; sub = "left"; }
            else if (reason == "CLEANING") { kind = "CLEANING"; col = Green; sub = "left"; }
            else if (reason == "IBC_CHANGE") { kind = "IBC CHANGE"; col = Amber; sub = "left"; }
            else if (stopped) { kind = string.IsNullOrEmpty(reason) ? "STOPPED" : reason.Replace('_', ' '); col = Amber; sub = left >= 0f ? "left" : ""; }
            else { kind = "LINE RUNNING"; col = new Color32(0x3C, 0xC4, 0x5A, 0xFF); left = -1f; }
            infoKind.text = kind; infoKind.color = col;
            bool counting = left >= 0f && kind != "LINE RUNNING" && kind != "PAUSED";
            infoTime.gameObject.SetActive(counting);
            if (counting) infoTime.text = Clock(left);
            infoSub.gameObject.SetActive(sub.Length > 0 && counting);
            infoSub.text = sub;

            if (tobe && cur != null && cur.ibc != null)
                ibcLine.text = string.Format(Inv, "IBC {0:0} % · {1:0} L{2}{3}", cur.ibc.levelPct, cur.ibc.litres,
                    cur.ibc.minutesToEmpty >= 0 ? string.Format(Inv, " · empty in {0:0} min", cur.ibc.minutesToEmpty) : "",
                    cur.ibc.fillableBottles >= 0 && cur.ibc.fullCyclesLeft >= 0
                        ? string.Format(Inv, "\n{0} bottles fillable · {1} full rows left{2}", cur.ibc.fillableBottles, cur.ibc.fullCyclesLeft,
                            cur.ibc.lastCycleBottles > 0 ? string.Format(Inv, " + final {0}", cur.ibc.lastCycleBottles) : "")
                        : "");
            else ibcLine.text = "IBC level unknown (no sensor)";
            bool hasAlert = tobe && ctrl != null && ctrl.RecentAlerts.Count > 0;   // baseline: no FlowGuard sensors, so no alert to show
            lastAlert.gameObject.SetActive(hasAlert);   // shown only when there is something to read
            if (hasAlert) { var al = ctrl.RecentAlerts[0]; lastAlert.text = al.code.Replace('_', ' ') + ": " + al.message; }

            // INFO: running scenario (title, step list with the current step highlighted, note)
            var sc = cur != null ? cur.scenario : null;
            bool hasScen = sc != null && !string.IsNullOrEmpty(sc.id);
            scenTitle.gameObject.SetActive(hasScen); scenSteps.gameObject.SetActive(hasScen); scenNote.gameObject.SetActive(hasScen);
            var res = hasScen ? sc.result : null;
            bool hasRes = res != null && res.Known;
            scenResult.gameObject.SetActive(hasRes);
            if (inTimeBtn != null) inTimeBtn.btn.gameObject.SetActive(tobe);   // "stopped in time" needs the FlowGuard alarm
            if (hasRes)
            {
                string lost = res.spilledMl > 0f ? "Product lost: " + res.spilledMl.ToString("0", Inv) + " ml" : "Stopped in time: no product lost";
                scenResult.text = lost + (res.cleaningS > 0f ? "\nCleaning: " + res.cleaningS.ToString("0", Inv) + " s" : "");
                scenResult.color = res.spilledMl > 0f ? new Color32(0xFF, 0x8A, 0x8A, 0xFF) : new Color32(0x3C, 0xC4, 0x5A, 0xFF);
            }
            if (hasScen)
            {
                scenTitle.text = (string.IsNullOrEmpty(sc.title) ? sc.id : sc.title) + "  [" + (sc.mode == "TO_BE" ? "FlowGuard" : "baseline") + "]";
                scenSteps.text = StepList(sc);
                scenNote.text = sc.note ?? "";
            }

            foreach (var p in pills)   // selected buttons light up, the others dim
            {
                if (p.isOn == null) continue;
                bool on = p.isOn();
                p.img.color = on ? p.on : Color.Lerp(p.on, CardBg, 0.72f);
                p.txt.color = on ? Color.white : Ink2;
            }
        }

        static string Clock(float s)
        {
            int t = Mathf.Max(0, Mathf.CeilToInt(s)), h = t / 3600, m = (t % 3600) / 60, sec = t % 60;
            return h > 0 ? string.Format(Inv, "{0}:{1:00}:{2:00}", h, m, sec) : string.Format(Inv, "{0:00}:{1:00}", m, sec);
        }

        void StartOptions()
        {
            var args = System.Environment.GetCommandLineArgs();
            string scen = null;
            for (int i = 0; i < args.Length - 1; i++)
            {
                if (args[i] == "-fgshot") shotPath = args[i + 1];
                else if (args[i] == "-fgshotdelay") float.TryParse(args[i + 1], NumberStyles.Float, Inv, out shotAt);
                else if (args[i] == "-fgscenario") scen = args[i + 1].ToUpperInvariant();   // IBC_END | BOTTLE6 | BOTTLE6_INTIME, run after -fgmode / -fgrecipe
                else if (args[i] == "-fginject" && Sim != null) Sim.Inject(args[i + 1]);
                else if (args[i] == "-fgrecipe") Recipes.Apply(Sim, args[i + 1]);
                else if (args[i] == "-fgmode" && Sim != null) Sim.SetMode(args[i + 1]);
                else if (args[i] == "-fgview") { View(args[i + 1]); if (Rig != null) Rig.SnapTo(args[i + 1] == "hmi" ? "hmi-glass" : args[i + 1]); }
                else if (args[i] == "-fgclick") foreach (var key in args[i + 1].Split('|')) ClickLabel(key);   // test aid: press a panel button, e.g. -fgclick "10x|Pause" ("_" = space)
            }
            if (!compare && Sim != null && Sim.Engine != null && Sim.Engine.Mode != "TO_BE") Sim.SetMode("TO_BE");   // production twin: FlowGuard only
            if (System.Array.IndexOf(args, "-fgnoui") >= 0 && uiRoot != null) uiRoot.SetActive(false);
            if (scen == "IBC_END" || scen == "BOTTLE6" || scen == "BOTTLE6_INTIME") RunScenario(scen);
        }

        void ClickLabel(string key)
        {
            key = key.Replace('_', ' ').ToLowerInvariant();
            foreach (var p in pills)
                if (p.btn != null && p.label.Replace('×', 'x').ToLowerInvariant().StartsWith(key)) { p.btn.onClick.Invoke(); return; }
        }

        static Transform FindDeep(Transform t, string name)
        {
            foreach (Transform c in t) { if (c.name == name) return c; var r = FindDeep(c, name); if (r) return r; }
            return null;
        }

        // tiny uGUI helpers
        static Sprite rounded;
        /// <summary>White rounded rectangle (9-sliced), tinted by Image.color: friendly cards and buttons without art files.</summary>
        static Sprite Rounded()
        {
            if (rounded != null) return rounded;
            const int N = 32, R = 12;
            var tex = new Texture2D(N, N, TextureFormat.RGBA32, false) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
            var px = new Color32[N * N];
            for (int y = 0; y < N; y++)
                for (int x = 0; x < N; x++)
                {
                    float cx = Mathf.Clamp(x + 0.5f, R, N - R), cy = Mathf.Clamp(y + 0.5f, R, N - R);
                    float d = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), new Vector2(cx, cy));
                    px[y * N + x] = new Color32(255, 255, 255, (byte)(Mathf.Clamp01(R - d + 0.5f) * 255f));
                }
            tex.SetPixels32(px); tex.Apply();
            rounded = Sprite.Create(tex, new Rect(0, 0, N, N), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(R, R, R, R));
            return rounded;
        }

        GameObject Box(Transform parent, string name, Color c)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            var im = go.GetComponent<Image>();
            im.sprite = Rounded(); im.type = Image.Type.Sliced; im.color = c;
            return go;
        }

        static void Stretch(RectTransform r, float l, float t, float rr, float b)
        {
            r.anchorMin = Vector2.zero; r.anchorMax = Vector2.one; r.offsetMin = new Vector2(l, b); r.offsetMax = new Vector2(-rr, -t);
        }

        Text Label(Transform parent, string text, int size, FontStyle style)
        {
            var go = new GameObject("Label", typeof(RectTransform), typeof(Text));
            go.transform.SetParent(parent, false);
            var t = go.GetComponent<Text>();
            t.font = font; t.fontSize = size; t.fontStyle = style; t.text = text;
            t.color = Ink; t.raycastTarget = false;
            t.horizontalOverflow = HorizontalWrapMode.Wrap; t.verticalOverflow = VerticalWrapMode.Overflow;
            return t;
        }

        /// <summary>Rounded card with a small heading; children stack vertically.</summary>
        Transform CardBox(Transform parent, string heading)
        {
            var go = Box(parent, "Card", CardBg);
            var v = go.AddComponent<VerticalLayoutGroup>();
            v.padding = new RectOffset(10, 10, 6, 8); v.spacing = 5;
            v.childControlWidth = v.childControlHeight = true; v.childForceExpandHeight = false;
            var h = Label(go.transform, heading, 11, FontStyle.Bold);
            h.color = Ink2;
            return go.transform;
        }

        Transform Row(Transform parent, float height)
        {
            var row = new GameObject("Row", typeof(RectTransform), typeof(HorizontalLayoutGroup), typeof(LayoutElement));
            row.transform.SetParent(parent, false);
            var le = row.GetComponent<LayoutElement>(); le.preferredHeight = height; le.minHeight = height;
            var h = row.GetComponent<HorizontalLayoutGroup>();
            h.spacing = 6; h.childControlWidth = h.childControlHeight = true; h.childForceExpandWidth = h.childForceExpandHeight = true;
            return row.transform;
        }

        static void Tint(Button btn, Graphic g)
        {
            btn.targetGraphic = g;
            btn.navigation = new Navigation { mode = Navigation.Mode.None };
            var cb = btn.colors;
            cb.normalColor = new Color(0.93f, 0.93f, 0.93f, 1f);
            cb.highlightedColor = Color.white;
            cb.pressedColor = new Color(0.70f, 0.70f, 0.70f, 1f);
            cb.selectedColor = cb.normalColor;
            cb.disabledColor = new Color(0.5f, 0.5f, 0.5f, 0.5f);
            cb.fadeDuration = 0.08f;
            btn.colors = cb;
        }

        /// <summary>Coloured rounded button. width 0 = share the row; isOn = a toggle that lights up (selected) or dims.</summary>
        Pill Btn(Transform parent, string label, Color color, System.Action click, float height, int fontSize, float width = 0f, System.Func<bool> isOn = null)
        {
            var go = Box(parent, label, color);
            var img = go.GetComponent<Image>();
            var le = go.AddComponent<LayoutElement>();
            le.preferredHeight = height; le.minHeight = height;
            if (width > 0f) { le.preferredWidth = width; le.minWidth = width; le.flexibleWidth = 0f; } else le.flexibleWidth = 1f;
            var btn = go.AddComponent<Button>();
            Tint(btn, img);
            btn.onClick.AddListener(() => click());
            var t = Label(go.transform, label, fontSize, FontStyle.Bold);
            t.color = Color.white; t.alignment = TextAnchor.MiddleCenter;
            Stretch(t.GetComponent<RectTransform>(), 2, 0, 2, 0);
            var p = new Pill { img = img, txt = t, btn = btn, label = label, on = color, isOn = isOn };
            pills.Add(p);
            return p;
        }
    }
}
