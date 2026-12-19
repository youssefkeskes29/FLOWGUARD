// ScenarioBanner.cs — big alert banners in the scene (uGUI, top centre), added by ControlPanel.
// Banners:
//   red   : FlowGuard, bottle 6 not detected (bottle6.alarm, or scenario step ALARM / OPERATOR_STOP), 2nd line = spilled ml / stopped in time
//   amber : FlowGuard, "Brief cleaning" (scenario step CLEANING) ; green: "Bottle 6 placed, restarting" (step RESTART)
//   amber : FlowGuard, final filling cycle (scenario step LAST_CYCLE / LAST_ROW, or the line's lastCycle planned / active)
//   grey  : baseline, scenario step SPILL or DRY: "baseline: nobody is warned" (no sensors, so no alert), + "650 ml lost" during SPILL / CLEANING
// Reads only TwinController.Instance.Current, so it works the same in STANDALONE and SHADOW.
// Buzzer: while the red "Sixth bottle missing!" banner is shown (FlowGuard only, baseline never shows red) a generated beep-beep-beep
// clip (no audio asset) plays once when the alarm starts, then every ~1.5 s until it clears. 2D AudioSource on this object.
using UnityEngine;
using UnityEngine.UI;

namespace FlowGuard
{
    public class ScenarioBanner : MonoBehaviour
    {
        enum Kind { None, Red, Amber, Grey, Green }

        static readonly Color RedBg = new Color32(0xD0, 0x1F, 0x2E, 0xF2);
        static readonly Color AmberBg = new Color32(0xE0, 0x9A, 0x00, 0xF2);
        static readonly Color GreyBg = new Color32(0x4A, 0x50, 0x68, 0xE6);
        static readonly Color GreenBg = new Color32(0x19, 0x8A, 0x5E, 0xF2);

        Font font;
        CanvasGroup group;
        Image bg;
        Text title, sub;
        Kind kind = Kind.None;
        float nextText;
        static Sprite rounded;

        void Start()
        {
            font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            Build();
        }

        void Build()
        {
            var cv = new GameObject("FG_ScenarioBanner", typeof(Canvas), typeof(CanvasScaler));
            cv.transform.SetParent(transform, false);
            var canvas = cv.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 25;
            var sc = cv.GetComponent<CanvasScaler>();
            sc.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            sc.referenceResolution = new Vector2(1600, 900);
            sc.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            sc.matchWidthOrHeight = 1f;

            var panel = new GameObject("Banner", typeof(RectTransform), typeof(Image), typeof(CanvasGroup));
            panel.transform.SetParent(cv.transform, false);
            bg = panel.GetComponent<Image>();
            bg.sprite = Rounded(); bg.type = Image.Type.Sliced; bg.raycastTarget = false;
            group = panel.GetComponent<CanvasGroup>();
            group.alpha = 0f; group.interactable = false; group.blocksRaycasts = false;
            var rt = panel.GetComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = rt.pivot = new Vector2(0.5f, 1f);
            rt.anchoredPosition = new Vector2(0f, -16f);
            rt.sizeDelta = new Vector2(840f, 0f);
            var v = panel.AddComponent<VerticalLayoutGroup>();
            v.padding = new RectOffset(24, 24, 14, 16); v.spacing = 4;
            v.childControlWidth = v.childControlHeight = true; v.childForceExpandHeight = false;
            panel.AddComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;

            title = MakeText(panel.transform, 34, FontStyle.Bold);
            sub = MakeText(panel.transform, 22, FontStyle.Normal);
        }

        Text MakeText(Transform parent, int size, FontStyle style)
        {
            var go = new GameObject("Text", typeof(RectTransform), typeof(Text));
            go.transform.SetParent(parent, false);
            var t = go.GetComponent<Text>();
            t.font = font; t.fontSize = size; t.fontStyle = style; t.color = Color.white;
            t.alignment = TextAnchor.MiddleCenter; t.raycastTarget = false;
            t.horizontalOverflow = HorizontalWrapMode.Wrap; t.verticalOverflow = VerticalWrapMode.Overflow;
            return t;
        }

        void Update()
        {
            if (group == null) return;
            var ctrl = TwinController.Instance;
            var cur = ctrl != null ? ctrl.Current : null;
            Kind want = Kind.None;
            string t1 = "", t2 = "";
            if (cur != null) want = Decide(cur, out t1, out t2);

            if (want != kind || Time.unscaledTime >= nextText)
            {
                nextText = Time.unscaledTime + 0.25f;
                if (want != Kind.None)
                {
                    title.text = t1; sub.text = t2; sub.gameObject.SetActive(t2.Length > 0);
                    bg.color = want == Kind.Red ? RedBg : want == Kind.Amber ? AmberBg : want == Kind.Green ? GreenBg : GreyBg;
                    title.fontSize = want == Kind.Grey ? 26 : 34;
                }
                kind = want;
            }
            UpdateBuzzer(kind == Kind.Red);
            float target = kind == Kind.None ? 0f : 1f;
            if (kind == Kind.Red) target = 0.85f + 0.15f * Mathf.Abs(Mathf.Sin(Time.unscaledTime * 3f));   // red pulses
            group.alpha = Mathf.MoveTowards(group.alpha, target, Time.unscaledDeltaTime * 6f);
        }

        AudioSource buzzer;
        static AudioClip buzzClip;
        float nextBuzz;

        void UpdateBuzzer(bool alarm)
        {
            if (!alarm) { nextBuzz = 0f; return; }
            if (Time.unscaledTime < nextBuzz) return;
            nextBuzz = Time.unscaledTime + 1.5f;   // first call = alarm edge, then repeat while active
            if (buzzer == null)
            {
                if (FindFirstObjectByType<AudioListener>() == null && Camera.main != null) Camera.main.gameObject.AddComponent<AudioListener>();
                buzzer = gameObject.AddComponent<AudioSource>();
                buzzer.playOnAwake = false; buzzer.spatialBlend = 0f; buzzer.volume = 0.6f;
            }
            if (buzzClip == null)
            {
                const int rate = 44100;
                float on = 0.15f, off = 0.1f;
                int n = Mathf.CeilToInt(rate * (3 * on + 2 * off));
                var d = new float[n];
                for (int i = 0; i < n; i++)
                {
                    float t = (float)i / rate, cyc = t % (on + off);
                    if (cyc >= on) continue;
                    float s = Mathf.Sin(2f * Mathf.PI * 2400f * t);
                    d[i] = Mathf.Clamp(s * 2f, -1f, 1f) * 0.5f;   // square-ish
                }
                buzzClip = AudioClip.Create("FG_Buzzer", n, 1, rate, false);
                buzzClip.SetData(d, 0);
            }
            buzzer.PlayOneShot(buzzClip);
        }

        static Kind Decide(LineStateDto s, out string t1, out string t2)
        {
            t1 = t2 = "";
            var sc = s.scenario;
            string step = sc != null && !string.IsNullOrEmpty(sc.id) ? sc.step : "";
            string mode = !string.IsNullOrEmpty(s.mode) ? s.mode : (sc != null ? sc.mode : "");
            bool tobe = mode == "TO_BE";

            var res = sc != null && sc.result != null && sc.result.Known ? sc.result : null;
            if (tobe)
            {
                if (step == "CLEANING")
                {
                    t1 = "Brief cleaning";
                    if (res != null) t2 = "Spilled " + res.spilledMl.ToString("0", System.Globalization.CultureInfo.InvariantCulture) + " ml";
                    return Kind.Amber;
                }
                if (step == "RESTART")
                {
                    t1 = "Bottle 6 placed, restarting";
                    return Kind.Green;
                }
                if ((s.bottle6 != null && s.bottle6.alarm) || step == "ALARM" || step == "OPERATOR_STOP")
                {
                    t1 = "Sixth bottle missing! Stop the filling now.";
                    if (res != null) t2 = res.spilledMl > 0f ? "Spilled " + res.spilledMl.ToString("0", System.Globalization.CultureInfo.InvariantCulture) + " ml" : "Stopped in time: no spill";
                    return Kind.Red;
                }
                var lc = s.lastCycle;
                // early alert: the rows before the short one are still running (<= 3 full rows left)
                if (lc != null && lc.alert && !lc.planned && !lc.active && lc.rowsLeft > 0 && step != "LAST_CYCLE" && step != "LAST_ROW")
                {
                    string rowsTxt = lc.rowsLeft == 1 ? "1 row" : lc.rowsLeft + " rows";
                    if (lc.bottles > 0)
                    {
                        int eb = Mathf.Clamp(lc.bottles, 1, 5);
                        int etotal = lc.nozzles > 0 ? lc.nozzles : 6;
                        t1 = "Final filling cycle in " + rowsTxt + ": " + eb + (eb == 1 ? " bottle" : " bottles") + " left.";
                        t2 = "Keep " + (eb == 1 ? "nozzle 1" : "nozzles 1–" + eb) + ", switch " + (eb + 1 >= etotal ? "nozzle " + etotal : "nozzles " + (eb + 1) + "–" + etotal) + " OFF on the HMI.";
                    }
                    else
                    {
                        t1 = "Last full row in " + rowsTxt + ".";
                        t2 = "Prepare the next mixture or the tank refill.";
                    }
                    return Kind.Amber;
                }
                bool last = step == "LAST_CYCLE" || step == "LAST_ROW" || (lc != null && (lc.planned || lc.active) && lc.bottles > 0);
                if (last)
                {
                    int n = lc != null ? lc.bottles : 0;
                    if (n <= 0 && s.nozzles != null) foreach (var nz in s.nozzles) if (nz != null && nz.on) n++;
                    n = Mathf.Clamp(n, 1, 5);
                    int total = s.nozzles != null && s.nozzles.Length > 0 ? s.nozzles.Length : 6;
                    string keep = n == 1 ? "nozzle 1" : "nozzles 1–" + n;
                    string off = n + 1 >= total ? "nozzle " + total : "nozzles " + (n + 1) + "–" + total;
                    t1 = "Final filling cycle: " + n + (n == 1 ? " bottle" : " bottles") + " left.";
                    t2 = "Keep " + keep + ", switch " + off + " OFF on the HMI.";
                    return Kind.Amber;
                }
            }
            else if (step == "SPILL" || step == "DRY" || (step == "CLEANING" && sc != null && sc.id == "BOTTLE6"))
            {
                t1 = "baseline: nobody is warned";
                if (step != "DRY") t2 = (res != null ? res.spilledMl.ToString("0", System.Globalization.CultureInfo.InvariantCulture) : "650") + " ml lost";
                return Kind.Grey;
            }
            return Kind.None;
        }

        /// <summary>White rounded rectangle (9-sliced), tinted by Image.color.</summary>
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
    }
}
