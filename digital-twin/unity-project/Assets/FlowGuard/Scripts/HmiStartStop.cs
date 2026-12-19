// HmiStartStop.cs — the Delta HMI of the filler, mounted on the filler's front glass (world-space uGUI).
// HMI pages:
//   HOME (worksheet) : SYSTEM / FILLING / CAPPING start-stop, pump speeds, counters, production, 6 bottles,
//                      timer of the running process.
//   MANUAL           : live conveyor, pump, nozzle, 3 verrins, 2 sensors; NOZZLE k ON/OFF.
//   SETTINGS         : FILLING SETTING, NOZZLE SETTING, CAPPING, SERVICE.
//   RECIPE           : the 16 registered recipes, active = STANDARD 650 ML (no 13).
//   ALARM            : last alarms raised by the simulation.
// Values marked on the pages are the ones read on the real screen (hmi). Everything acts on the
// simulation only, never on the real PLC.
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.UI;

namespace FlowGuard
{
    public class HmiStartStop : MonoBehaviour
    {
        const float W = 640, H = 400;           // canvas pixels
        public float widthM = 0.34f;            // on the glass (bigger than the real 7" so it is usable in 3D)
        static readonly Color Bg = new Color(0.84f, 0.90f, 0.96f), Bar = new Color(0.20f, 0.24f, 0.30f), Blue = new Color(0.10f, 0.35f, 0.85f),
            On = new Color(0.20f, 0.75f, 0.25f), Off = new Color(0.86f, 0.18f, 0.12f), Idle = new Color(0.70f, 0.74f, 0.80f), Yellow = new Color(0.95f, 0.85f, 0.35f);
        static readonly CultureInfo Inv = CultureInfo.InvariantCulture;
        int selected = 12;   // recipe row picked on the RECIPE page (0-based), default STANDARD 650 ML

        public static bool CappingOn = true;    // read by LineVisualizer (capper animation)
        public static Vector3 ScreenCentre;     // for the "View HMI" camera

        Font font;
        bool built;
        Text title, clock, alarmText;
        readonly Dictionary<string, GameObject> pages = new Dictionary<string, GameObject>();
        readonly List<System.Action> refresh = new List<System.Action>();
        float nextRefresh;
        readonly List<string> alarms = new List<string>();
        LineSimulation hooked;
        int shiftOffset, totalOffset, recipePage;
        bool bottleHolder = true, capTightening = true;

        LineSimulation Sim { get { return TwinController.Instance != null ? TwinController.Instance.sim : null; } }
        LineStateDto Cur { get { return TwinController.Instance != null ? TwinController.Instance.Current : null; } }
        bool Paused { get { return Sim != null && Sim.Engine != null && Sim.Engine.Paused; } }

        void Build()
        {
            // anchor: front face of the filler's acrylic guard, right-hand side, at eye level
            var bl = GameObject.Find("BlenderLine");
            Transform glass = bl != null ? FindDeep(bl.transform, "GEO-filler_guards_acrylic") : null;
            Vector3 centre;
            if (glass != null)
            {
                var b = glass.GetComponent<Renderer>().bounds;
                centre = new Vector3(b.max.x - widthM * 0.5f - 0.06f, 1.42f, b.min.z - 0.012f);
            }
            else
            {
                var hmi = GameObject.Find("DeltaHMI");
                if (hmi == null) return;          // the line is built after our Start: retry next frame
                centre = hmi.transform.position - Vector3.forward * 0.03f;
            }
            built = true;
            ScreenCentre = centre;
            font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            float hM = widthM * H / W;

            // Delta bezel + bracket on the glass
            var bezel = GameObject.CreatePrimitive(PrimitiveType.Cube);
            bezel.name = "HMI_Bezel";
            bezel.transform.position = centre + new Vector3(0, 0.012f, 0.008f);
            bezel.transform.localScale = new Vector3(widthM + 0.04f, hM + 0.06f, 0.012f);
            bezel.GetComponent<Renderer>().sharedMaterial = Shapes.Mat(new Color(0.08f, 0.09f, 0.10f), 0f, 0.5f, null);   // default primitive material is stripped in builds
            Destroy(bezel.GetComponent<Collider>());

            var go = new GameObject("HMI_Canvas", typeof(Canvas), typeof(GraphicRaycaster));
            var cv = go.GetComponent<Canvas>();
            cv.renderMode = RenderMode.WorldSpace;
            cv.worldCamera = Camera.main;
            go.GetComponent<RectTransform>().sizeDelta = new Vector2(W, H);
            go.transform.SetPositionAndRotation(centre, Quaternion.identity);
            go.transform.localScale = Vector3.one * (widthM / W);
            var root = go.transform;
            Txt(root, "DELTA", 16, 0, H + 8, 120, 24, new Color(0.85f, 0.85f, 0.85f), TextAnchor.MiddleLeft);

            Img(root, Bg, 0, 0, W, H);
            Img(root, Bar, 0, H - 34, W, 34);
            Txt(root, "filler", 14, 6, H - 34, 70, 34, new Color(0.8f, 0.85f, 0.9f));
            clock = Txt(root, "", 10, 76, H - 34, 80, 34, Color.white);
            title = Txt(root, "WORKSHEET PAGE", 18, 170, H - 34, 280, 34, Color.white);
            var active = Txt(root, "", 10, 450, H - 34, 186, 34, Color.white);
            refresh.Add(() => active.text = "Active Recipe :  " + Recipes.Active);
            Img(root, new Color(0.9f, 0.3f, 0.2f), 0, 32, W, 4);

            BuildHome(Page(root, "HOME"));
            BuildManual(Page(root, "MANUAL"));
            BuildSettings(Page(root, "SETTINGS"));
            BuildFilling(Page(root, "FILLING"));
            BuildNozzle(Page(root, "NOZZLE"));
            BuildCapping(Page(root, "CAPPING"));
            BuildService(Page(root, "SERVICE"));
            BuildRecipe(Page(root, "RECIPE"));
            BuildAlarm(Page(root, "ALARM"));
            string[] tabs = { "HOME", "MANUAL", "SETTINGS", "RECIPE", "ALARM" };
            for (int i = 0; i < tabs.Length; i++)
            {
                string t = tabs[i];
                Btn(root, t == "HOME" ? "HOME PAGE" : t, i * (W / 5) + 2, 2, W / 5 - 4, 28, Idle, () => Show(t), 13, Color.black);
            }
            Show("HOME");
        }

        GameObject Page(Transform root, string id)
        {
            var g = new GameObject(id, typeof(RectTransform));
            g.transform.SetParent(root, false);
            var r = g.GetComponent<RectTransform>(); r.anchorMin = r.anchorMax = r.pivot = Vector2.zero;
            r.anchoredPosition = Vector2.zero; r.sizeDelta = new Vector2(W, H);
            pages[id] = g; return g;
        }

        void Show(string id)
        {
            foreach (var kv in pages) kv.Value.SetActive(kv.Key == id);
            switch (id)
            {
                case "HOME": title.text = "WORKSHEET PAGE"; break;
                case "MANUAL": title.text = "MANUAL CONTROL PAGE"; break;
                case "FILLING": title.text = "FILLING SETTING PAGE"; break;
                case "NOZZLE": title.text = "NOZZLE SETTING PAGE"; break;
                case "CAPPING": title.text = "CAPPING PAGE"; break;
                case "SERVICE": title.text = "SERVICE PAGE"; break;
                case "RECIPE": title.text = "RECIPES PAGE"; break;
                default: title.text = id + " PAGE"; break;
            }
        }

        // pages
        void BuildHome(GameObject p)
        {
            var t = p.transform;
            float bw = 100, by = 312;
            var sysOn = Btn(t, "SYSTEM\nSTART", 6, by, bw, 46, Idle, () => { if (Sim != null) Sim.Engine.Paused = false; });
            var sysOff = Btn(t, "SYSTEM\nSTOP", 112, by, bw, 46, Idle, () => { if (Sim != null) Sim.Engine.Paused = true; });
            var filOn = Btn(t, "FILLING\nSTART", 218, by, bw, 46, Idle, () => SetAllNozzles(true));
            var filOff = Btn(t, "FILLING\nSTOP", 324, by, bw, 46, Idle, () => SetAllNozzles(false));
            var capOn = Btn(t, "CAPPING\nSTART", 430, by, bw, 46, Idle, () => CappingOn = true);
            var capOff = Btn(t, "CAPPING\nSTOP", 536, by, 98, 46, Idle, () => CappingOn = false);
            refresh.Add(() =>
            {
                sysOn.color = Paused ? Idle : On; sysOff.color = Paused ? Off : Idle;
                bool any = AnyNozzleOn(); filOn.color = any ? On : Idle; filOff.color = any ? Idle : Off;
                capOn.color = CappingOn ? On : Idle; capOff.color = CappingOn ? Idle : Off;
            });
            Txt(t, "PUMP SPEED", 11, 6, 276, 120, 24, Color.black, TextAnchor.MiddleLeft);
            Val(t, 128, 278, 70, "30.00");
            Txt(t, "PUMP SLOW SPEED", 11, 6, 248, 120, 24, Color.black, TextAnchor.MiddleLeft);
            Val(t, 128, 250, 70, "12.00");
            Txt(t, "FILLING SLOW", 11, 208, 276, 90, 24, Color.black);
            Val(t, 218, 250, 70, "70");
            Txt(t, "INPUT COUNTER", 10, 6, 220, 110, 22, Color.black, TextAnchor.MiddleLeft);
            var inC = Val(t, 118, 222, 40, "0");
            Txt(t, "OUTPUT COUNTER", 10, 166, 220, 110, 22, Color.black, TextAnchor.MiddleLeft);
            var outC = Val(t, 278, 222, 40, "0");
            Txt(t, "PRODUCTION QUANTITIES", 11, 330, 278, 200, 22, Color.black, TextAnchor.MiddleLeft);
            Txt(t, "SHIFT", 10, 330, 252, 50, 22, Color.black);
            var shift = Val(t, 382, 254, 130, "0");
            Txt(t, "TOTAL", 10, 330, 224, 50, 22, Color.black);
            var total = Val(t, 382, 226, 130, "0");
            Txt(t, "PCS/MIN", 10, 524, 278, 110, 20, Color.black);
            var pm = Val(t, 534, 258, 90, "0");
            Txt(t, "PCS/HOUR", 10, 524, 238, 110, 20, Color.black);
            var ph = Val(t, 534, 218, 90, "0");
            var timer = Txt(t, "", 11, 6, 192, 628, 22, new Color(0.1f, 0.15f, 0.3f), TextAnchor.MiddleLeft);
            var fills = new RectTransform[6]; var fillImg = new Image[6]; var tags = new Text[6];
            for (int i = 0; i < 6; i++)
            {
                float x = 70 + i * 90;
                Txt(t, (i + 1).ToString(), 12, x, 168, 40, 18, Color.black);
                Img(t, Color.white, x, 44, 40, 120);
                fillImg[i] = Img(t, Blue, x + 3, 47, 34, 1);
                fills[i] = fillImg[i].rectTransform;
                tags[i] = Txt(t, "", 10, x - 10, 90, 60, 20, Off);
            }
            refresh.Add(() =>
            {
                var s = Cur; var e = Sim != null ? Sim.Engine : null;
                if (s == null || e == null) return;
                var d = e.CycleDurs;
                timer.text = string.Format(Inv, "PROCESS: {0}  {1:0.0} / {2:0.0} s     index {3:0.0}  fast {4:0.0}  slow {5:0.0}  release {6:0.0}  =  cycle {7:0.0} s",
                    e.ActivityName, e.ActivityElapsed, e.ActivityTotal, d[0], d[1], d[2], d[3], d[0] + d[1] + d[2] + d[3]);
                inC.text = s.sensors != null ? s.sensors.entryCount.ToString() : "0";
                if (s.counters != null)
                {
                    outC.text = s.counters.output.ToString();
                    shift.text = (s.counters.shift - shiftOffset).ToString(); total.text = (s.counters.total - totalOffset).ToString();
                }
                if (s.kpi != null) { ph.text = s.kpi.bottlesPerHour.ToString("0", Inv); pm.text = (s.kpi.bottlesPerHour / 60f).ToString("0", Inv); }
                for (int i = 0; i < 6 && s.nozzles != null && i < s.nozzles.Length; i++)
                {
                    var n = s.nozzles[i];
                    bool empty = !n.bottle;
                    fills[i].sizeDelta = new Vector2(34, empty ? 1f : Mathf.Max(1f, 114f * n.fillPct / 100f));
                    fillImg[i].color = !n.on ? Idle : n.spill ? Off : Blue;
                    tags[i].text = empty ? "EMPTY" : (n.spill ? "SPILL" : "");
                }
            });
        }

        void BuildManual(GameObject p)
        {
            var t = p.transform;
            Tile(t, 6, 300, "CONVEYOR", s => s.state == "RUNNING" && (s.phase == "INDEXING" || s.phase == "RELEASING"), "WORKING", "NOT WORKING");
            Tile(t, 132, 300, "PUMP", s => s.state == "RUNNING" && (s.phase == "FILL_FAST" || s.phase == "FILL_SLOW"), "WORKING", "NOT WORKING");
            Tile(t, 258, 300, "NOZZLE", s => s.state == "RUNNING" && (s.phase == "FILL_FAST" || s.phase == "FILL_SLOW"), "DOWN", "UP");
            Tile(t, 384, 300, "ENTRY SENSOR", s => s.sensors != null && s.sensors.entry, "ON", "OFF");
            Tile(t, 510, 300, "EXIT SENSOR", s => s.sensors != null && s.sensors.exit, "ON", "OFF");
            Tile(t, 6, 246, "INPUT STOPPER", s => s.stoppers != null && s.stoppers.input, "ON", "OFF");
            Tile(t, 132, 246, "MIDDLE STOPPER", s => s.stoppers != null && s.stoppers.middle, "ON", "OFF");
            Tile(t, 258, 246, "OUTPUT STOPPER", s => s.stoppers != null && s.stoppers.output, "ON", "OFF");
            Txt(t, "STOPPER ON = verrin closed\nNOZZLE k: click to switch ON / OFF", 10, 384, 246, 250, 48, new Color(0.2f, 0.2f, 0.2f));
            for (int i = 0; i < 6; i++) NozzleToggle(t, 6 + (i % 3) * 126, 186 - (i / 3) * 56, i, 120, 48);
        }

        void BuildSettings(GameObject p)
        {
            var t = p.transform;
            string[] ids = { "FILLING", "NOZZLE", "CAPPING", "SERVICE" };
            string[] labels = { "FILLING SETTING", "NOZZLE SETTING", "CAPPING", "SERVICE" };
            for (int i = 0; i < 4; i++)
            {
                string id = ids[i];
                Btn(t, labels[i], 70 + (i % 2) * 260, 240 - (i / 2) * 110, 240, 80, Blue, () => Show(id), 16);
            }
        }

        void BuildFilling(GameObject p)
        {
            var t = p.transform;
            for (int i = 0; i < 6; i++)
            {
                int k = i;
                float x = 16 + (i % 4) * 156, y = i < 4 ? 250 : 120;
                Txt(t, "NOZZLE " + (i + 1) + " (ml)", 11, x, y + 64, 140, 18, Color.black);
                NozzleToggle(t, x + 20, y + 22, i, 100, 38);
                var v = Val(t, x + 20, y - 2, 100, "");
                refresh.Add(() => { if (Sim != null) v.text = Sim.Engine.p.setpoints[k].ToString("0", Inv); });   // follows the recipe
            }
        }

        void BuildNozzle(GameObject p)
        {
            var t = p.transform;
            // values read on the real NOZZLE SETTING page (hmi; shown, not editable here
            Field(t, 10, 300, "WAIT HEIGHT (mm)", "232");
            Field(t, 136, 300, "UPPER HEIGHT (mm)", "204");
            Field(t, 262, 300, "BOTTOM FILLING HEIGHT (mm)", "1");
            Field(t, 388, 300, "AUTOMATIC SPEED (%)", "95");
            Field(t, 514, 300, "NOZZLE BOTTOM UP (%)", "38");
            Field(t, 136, 210, "SERVO MIDDLE POSITION", "9   |   9");
            Field(t, 262, 210, "NOZZLE DISTANCE SPEED", "70");
            Field(t, 388, 210, "DOWNWARD DELAY (sec)", "0.6");
            Field(t, 514, 210, "UPWARD DELAY (sec)", "0.8");
            Field(t, 514, 120, "DRIP TIME (sec)", "0.5");
            Txt(t, "Read-only copy of the machine settings (twin does not write to the PLC).", 10, 10, 50, 480, 40, new Color(0.25f, 0.25f, 0.25f), TextAnchor.MiddleLeft);
        }

        void BuildCapping(GameObject p)
        {
            var t = p.transform;
            Field(t, 30, 290, "SHUTDOWN SENSOR\nDETECTION TIME", "1.0", 170);
            Field(t, 236, 290, "CAP TIGHTENING\nTIME", "2.0", 170);
            Field(t, 442, 290, "CAP TIGHTENING\nEND TIME", "2.0", 170);
            Field(t, 30, 200, "CAP TIGHTENING SPEED", "50.00", 170);
            Field(t, 236, 200, "BOTTLE HOLDER SPEED", "40.00", 170);
            Field(t, 442, 200, "CAP CRIMPING SPEED", "0.00", 170);
            var bh = Btn(t, "", 120, 60, 170, 64, On, () => bottleHolder = !bottleHolder, 13);
            var ct = Btn(t, "", 350, 60, 170, 64, Blue, () => capTightening = !capTightening, 13);
            refresh.Add(() =>
            {
                bh.color = bottleHolder ? On : Off; bh.GetComponentInChildren<Text>().text = "BOTTLE\nHOLDER\n" + (bottleHolder ? "ON" : "OFF");
                ct.color = capTightening ? Blue : Off; ct.GetComponentInChildren<Text>().text = "CAP LINEER\nTIGHTENING\n" + (capTightening ? "ON" : "OFF");
            });
        }

        void BuildService(GameObject p)
        {
            var t = p.transform;
            Txt(t, "DATE - TIME", 12, 330, 320, 290, 20, Color.black, TextAnchor.MiddleLeft);
            var date = Img(t, Yellow, 340, 284, 130, 30); var dt = Txt(date.transform, "", 12, 0, 0, 130, 30, Color.black);
            var time = Img(t, Yellow, 480, 284, 130, 30); var tt = Txt(time.transform, "", 12, 0, 0, 130, 30, Color.black);
            Txt(t, "LANGUAGE: ENGLISH", 12, 20, 290, 290, 24, Color.black, TextAnchor.MiddleLeft);
            Txt(t, "MACHINE DATA", 12, 20, 230, 290, 20, Color.black, TextAnchor.MiddleLeft);
            Txt(t, "WORKING TIME (min)", 11, 20, 196, 140, 26, Color.black, TextAnchor.MiddleLeft);
            var wt = Val(t, 166, 198, 140, "37493");
            Txt(t, "SHIFT", 11, 20, 160, 140, 26, Color.black, TextAnchor.MiddleLeft);
            var sh = Val(t, 166, 162, 140, "0");
            Txt(t, "TOTAL", 11, 20, 124, 140, 26, Color.black, TextAnchor.MiddleLeft);
            var to = Val(t, 166, 126, 140, "0");
            Txt(t, "PRODUCTION QUANTITY RESET", 12, 330, 230, 290, 20, Color.black, TextAnchor.MiddleLeft);
            Btn(t, "TOTAL PRODUCTION\nRESET", 340, 140, 130, 70, Idle, () => { var s = Cur; if (s != null && s.counters != null) totalOffset = s.counters.total; }, 11, Color.black);
            Btn(t, "SHIFT PRODUCTION\nRESET", 480, 140, 130, 70, Idle, () => { var s = Cur; if (s != null && s.counters != null) shiftOffset = s.counters.shift; }, 11, Color.black);
            refresh.Add(() =>
            {
                var now = System.DateTime.Now; dt.text = now.ToString("dd.MM.yyyy"); tt.text = now.ToString("HH:mm:ss");
                var s = Cur; if (s == null || s.counters == null) return;
                wt.text = (37493 + (int)(s.shiftTimeS / 60f)).ToString();   // hmi value + simulated minutes
                sh.text = (s.counters.shift - shiftOffset).ToString(); to.text = (s.counters.total - totalOffset).ToString();
            });
        }

        void BuildRecipe(GameObject p)
        {
            var t = p.transform;
            var num = Val(t, 10, 326, 50, "");
            var head = Img(t, Color.white, 66, 324, 400, 24); var headTxt = Txt(head.transform, "", 14, 0, 0, 400, 24, Color.black);
            Txt(t, "NO     REGISTERED RECIPE NAMES   (click a name, then UPLOAD)", 11, 10, 300, 460, 20, Color.black, TextAnchor.MiddleLeft);
            var rows = new Text[10]; var rowBg = new Image[10];
            for (int r = 0; r < 10; r++)
            {
                int rr = r;
                rowBg[r] = Btn(t, "", 40, 274 - r * 23, 420, 21, Color.white, () => { int i = recipePage * 10 + rr; if (i < Recipes.Names.Length) selected = i; });
                rows[r] = Txt(t, "", 11, 8, 274 - r * 23, 452, 21, Color.black, TextAnchor.MiddleLeft);
            }
            var pg = Txt(t, "", 11, 250, 38, 60, 22, Color.black);
            Btn(t, "<", 320, 38, 40, 22, Blue, () => recipePage = 0, 14);
            Btn(t, ">", 366, 38, 40, 22, Blue, () => recipePage = 1, 14);
            Btn(t, "WITHDRAW FROM MACHINE\nTO RECIPE", 478, 270, 156, 44, Idle, () => { }, 10, Color.black);
            Btn(t, "UPLOAD FROM RECIPE\nTO MACHINE", 478, 214, 156, 44, Blue, () => Recipes.Apply(Sim, Recipes.Names[selected]), 10);
            Btn(t, "CLICK TO DELETE\nSELECTED RECIPE", 478, 158, 156, 44, Idle, () => { }, 10, Color.black);
            var info = Txt(t, "", 10, 478, 50, 156, 100, new Color(0.25f, 0.25f, 0.25f));
            refresh.Add(() =>
            {
                pg.text = (recipePage + 1) + " / 2";
                num.text = (selected + 1).ToString(); headTxt.text = Recipes.Names[selected];
                var sh = Recipes.ShapeOf(Recipes.Names[selected]);
                info.text = Recipes.ShapeName(sh) + " bottle, " + Recipes.Ml(Recipes.Names[selected]).ToString("0", Inv) + " ml\n" +
                    (Recipes.Names[selected] == "STANDARD 650 ML" ? "measured on site" : "volume from the name,\nfill time scaled (assumption)");
                for (int r = 0; r < 10; r++)
                {
                    int i = recipePage * 10 + r;
                    rows[r].text = (i + 1).ToString().PadRight(6) + (i < Recipes.Names.Length ? "          " + Recipes.Names[i] : "");
                    rowBg[r].color = i < Recipes.Names.Length && Recipes.Names[i] == Recipes.Active ? Yellow : i == selected ? new Color(0.75f, 0.85f, 1f) : Color.white;
                }
            });
        }

        void BuildAlarm(GameObject p)
        {
            alarmText = Txt(p.transform, "No alarm", 12, 10, 44, W - 20, H - 90, Color.black, TextAnchor.UpperLeft);
        }

        // behaviour
        void SetAllNozzles(bool on)
        {
            if (Sim == null) return;
            var a = Sim.Engine.p.nozzleOn;
            for (int i = 0; i < a.Length; i++) a[i] = on;
        }

        bool AnyNozzleOn()
        {
            if (Sim == null) return true;
            foreach (bool b in Sim.Engine.p.nozzleOn) if (b) return true;
            return false;
        }

        void NozzleToggle(Transform t, float x, float y, int i, float w, float h)
        {
            Image img = Btn(t, "", x, y, w, h, On, () => { if (Sim != null) Sim.Engine.p.nozzleOn[i] = !Sim.Engine.p.nozzleOn[i]; }, 12);
            var label = img.GetComponentInChildren<Text>();
            refresh.Add(() =>
            {
                // linked to the dashboard: show the switches of the line it runs (last cycle: nozzles past the short row OFF)
                var cur = Cur;
                bool linked = TwinController.Instance != null && TwinController.Instance.Linked;
                bool on = linked && cur != null && cur.nozzles != null && i < cur.nozzles.Length ? cur.nozzles[i].on : Sim == null || Sim.Engine.p.nozzleOn[i];
                img.color = on ? On : Off; label.text = "NOZZLE " + (i + 1) + "\n" + (on ? "ON" : "OFF");
            });
        }

        void Tile(Transform t, float x, float y, string name, System.Func<LineStateDto, bool> on, string onTxt, string offTxt)
        {
            var img = Img(t, Off, x, y, 120, 48);
            var label = Txt(img.transform, name, 11, 0, 0, 120, 48, Color.white);
            refresh.Add(() =>
            {
                var s = Cur; bool v = s != null && on(s);
                img.color = v ? On : Off; label.text = name + "\n" + (v ? onTxt : offTxt);
            });
        }

        void Field(Transform t, float x, float y, string label, string value, float w = 116)
        {
            Txt(t, label, 10, x, y + 30, w, 30, Color.black);
            Val(t, x, y, w, value);
        }

        void Update()
        {
            if (!built) { Build(); return; }
            if (Sim != null && hooked != Sim)
            {
                hooked = Sim;
                Sim.AlertRaised += a =>
                {
                    alarms.Insert(0, System.DateTime.Now.ToString("HH:mm:ss") + "  " + a.severity + "  " + a.message);
                    if (alarms.Count > 14) alarms.RemoveAt(14);
                };
            }
            // screen values at 10 Hz: formatting every frame made garbage (GC spikes = hitches)
            if (Time.unscaledTime < nextRefresh) return;
            nextRefresh = Time.unscaledTime + 0.1f;
            clock.text = System.DateTime.Now.ToString("HH:mm:ss\ndd/MM/yyyy");
            foreach (var r in refresh) r();
            if (alarmText != null) alarmText.text = alarms.Count == 0 ? "No alarm" : string.Join("\n", alarms);
        }

        // uGUI helpers (pixel layout, origin bottom-left)
        Image Img(Transform p, Color c, float x, float y, float w, float h)
        {
            var g = new GameObject("Img", typeof(RectTransform), typeof(Image));
            g.transform.SetParent(p, false);
            var r = g.GetComponent<RectTransform>(); r.anchorMin = r.anchorMax = r.pivot = Vector2.zero;
            r.anchoredPosition = new Vector2(x, y); r.sizeDelta = new Vector2(w, h);
            var i = g.GetComponent<Image>(); i.color = c; return i;
        }

        Text Txt(Transform p, string s, int size, float x, float y, float w, float h, Color c, TextAnchor a = TextAnchor.MiddleCenter)
        {
            var g = new GameObject("Txt", typeof(RectTransform), typeof(Text));
            g.transform.SetParent(p, false);
            var r = g.GetComponent<RectTransform>(); r.anchorMin = r.anchorMax = r.pivot = Vector2.zero;
            r.anchoredPosition = new Vector2(x, y); r.sizeDelta = new Vector2(w, h);
            var t = g.GetComponent<Text>(); t.font = font; t.fontSize = size; t.fontStyle = FontStyle.Bold; t.text = s; t.color = c;
            t.alignment = a; t.raycastTarget = false; t.horizontalOverflow = HorizontalWrapMode.Wrap; t.verticalOverflow = VerticalWrapMode.Overflow;
            return t;
        }

        Text Val(Transform p, float x, float y, float w, string s)
        {
            var bg = Img(p, Blue, x, y, w, 24);
            return Txt(bg.transform, s, 13, 0, 0, w, 24, Color.white);
        }

        Image Btn(Transform p, string label, float x, float y, float w, float h, Color c, System.Action onClick, int size = 11, Color? txt = null)
        {
            var img = Img(p, c, x, y, w, h);
            var b = img.gameObject.AddComponent<Button>();
            b.onClick.AddListener(() => onClick());
            Txt(img.transform, label, size, 0, 0, w, h, txt ?? Color.white);
            return img;
        }

        static Transform FindDeep(Transform t, string name)
        {
            foreach (Transform c in t) { if (c.name == name) return c; var r = FindDeep(c, name); if (r) return r; }
            return null;
        }
    }
}
