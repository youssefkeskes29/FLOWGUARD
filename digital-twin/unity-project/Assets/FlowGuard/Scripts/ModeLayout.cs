// ModeLayout.cs — the physical difference between baseline and FlowGuard on the Blender line.
// Follows the mode of the simulation (LineStateDto.mode) and changes the scene live:
//
//  The transfer pump and the flat IBC are existing equipment in both modes.
//  Baseline (today): nothing watches slot 6 or the IBC level.
//  FlowGuard:
//    * IBC level sensor on the top of the tank, with its live reading, rows left and the short last row;
//    * product temperature probe (dip tube through the top cap, cable to the level sensor board);
//    * sync sensor: a small position sensor between the entry and exit cells, aimed at bottle 6 (olive):
//      green = bottle 6 in place, red = slot empty -> nozzles stay up + alert.
// Sizes, angles and colours here are visual. The old baseline variant (IBC tilted 45 degrees on a wooden wedge, no pump)
// is kept behind asIsTilted = false and is not shown.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace FlowGuard
{
    public class ModeLayout : MonoBehaviour
    {
        [Tooltip("baseline IBC tilt on the wedge (site data: about 45 degrees).")]
        public float asIsTiltDeg = 45f;
        [Tooltip("Show the old baseline variant: IBC tilted on a wedge, no pump. Off: the pump exists in both modes.")]
        public bool asIsTilted = false;

        static readonly string[] IbcParts = { "GEO-ibc_pallet", "GEO-ibc_cage", "GEO-ibc_container", "GEO-ibc_liquid_level", "GEO-ibc_top_cap", "GEO-ibc_outlet_valve", "GEO-ibc_valve_lever" };
        static readonly string[] PumpParts = { "GEO-pump_baseplate", "GEO-pump_motor", "GEO-pump_body", "GEO-pump_coupling_guard", "GEO-pipe_supply_main", "GEO-pipe_fittings_flanges", "GEO-pipe_supports" };
        static readonly Color Olive = new Color(0.36f, 0.70f, 0.42f);

        TwinController ctrl;
        Transform root, ibcPivot;
        Quaternion pivotBase;
        float tiltSign = 1f, tiltNow = -1f;
        readonly List<GameObject> pump = new List<GameObject>();
        GameObject wedge, hose, levelSensor, syncSensor, tempProbe;
        Renderer syncLed, probeLed; LineRenderer syncBeam;
        Canvas levelCanvas, syncCanvas; Text levelText, syncText;
        Font font;
        string appliedMode = "";
        float nextText;
        bool ready;

        void Update()
        {
            if (!ready) { TrySetup(); return; }
            var s = ctrl.Current;
            if (s == null) return;
            bool tobe = s.mode == "TO_BE";
            if (s.mode != appliedMode) { appliedMode = s.mode; Apply(tobe); }

            // IBC: flat (FlowGuard) or tilted on the wedge (baseline), animated when the mode changes
            bool tiltMode = !tobe && asIsTilted;
            float target = tiltMode ? asIsTiltDeg : 0f;
            tiltNow = tiltNow < 0f ? target : Mathf.MoveTowards(tiltNow, target, 40f * Time.deltaTime);
            ibcPivot.rotation = Quaternion.AngleAxis(tiltSign * tiltNow, Vector3.forward) * pivotBase;
            bool tilted = Mathf.Abs(tiltNow - asIsTiltDeg) < 0.5f;
            if (wedge.activeSelf != tiltMode) wedge.SetActive(tiltMode);
            if (hose.activeSelf != (tiltMode && tilted)) hose.SetActive(tiltMode && tilted);

            if (!tobe) return;
            // level sensor reading (text at 4 Hz: no string building every frame)
            bool textNow = Time.unscaledTime >= nextText;
            if (textNow) nextText = Time.unscaledTime + 0.25f;
            if (s.ibc != null && textNow)
            {
                var inv = System.Globalization.CultureInfo.InvariantCulture;
                var lc = s.lastCycle;
                string rows = lc != null && lc.planned && lc.bottles > 0
                    ? (lc.active ? string.Format(inv, "LAST CYCLE: {0} bottles, {1} OFF", lc.bottles, lc.offLabel)
                                 : string.Format(inv, "NEXT = LAST CYCLE: {0} bottles\nswitch {1} OFF on the HMI", lc.bottles, lc.offLabel))
                    : s.ibc.fullCyclesLeft >= 0 ? string.Format(inv, "{0} full rows left{1}", s.ibc.fullCyclesLeft,
                        s.ibc.lastCycleBottles > 0 ? string.Format(inv, " + last row of {0}", s.ibc.lastCycleBottles) : "") : "";
                // temperature removed from the twin (as on the dashboard): level, time to empty and rows only
                levelText.text = string.Format(inv, "IBC LEVEL (FlowGuard)\n{0:0} %  ·  {1:0} L{2}{3}",
                    s.ibc.levelPct, s.ibc.litres,
                    s.ibc.minutesToEmpty >= 0 ? string.Format(inv, "  ·  empty in {0:0} min", s.ibc.minutesToEmpty) : "",
                    rows.Length > 0 ? "\n" + rows : "");
                levelText.color = lc != null && lc.planned && !lc.active ? new Color(1f, 0.78f, 0.25f) : Color.white;
                // temperature is only measured and shown (no range, no alert): LED green while the probe reads
                if (probeLed) probeLed.material.SetColor("_EmissionColor", s.ibc.HasTemp ? new Color(0.1f, 1f, 0.3f) * 3f : Color.black);
            }
            // sync sensor
            var se = s.sensors;
            bool fault = (se != null && se.syncFault) || (s.bottle6 != null && s.bottle6.alarm);
            bool seen = se != null && se.sync && !fault;
            bool blink = fault && Mathf.Repeat(Time.time, 0.5f) < 0.25f;
            Color led = seen ? new Color(0.1f, 1f, 0.3f) * 4f : fault ? (blink ? new Color(1f, 0.1f, 0.05f) * 5f : Color.black) : Color.black;
            if (syncLed) syncLed.material.SetColor("_EmissionColor", led);
            if (syncBeam) syncBeam.enabled = seen || fault;
            if (syncBeam) syncBeam.startColor = syncBeam.endColor = seen ? new Color(0.1f, 1f, 0.3f) : new Color(1f, 0.1f, 0.05f);
            if (textNow) syncText.text = fault ? "BOTTLE 6 SENSOR\nNOT DETECTED - ALARM" : seen ? "BOTTLE 6 SENSOR\nbottle 6 in place - OK" : "BOTTLE 6 SENSOR\nwaiting for bottle 6";
            syncText.color = fault ? new Color(1f, 0.35f, 0.3f) : seen ? new Color(0.55f, 1f, 0.6f) : Color.white;

            var cam = Camera.main;
            if (cam)
            {
                Billboard(levelCanvas.transform, cam);
                Billboard(syncCanvas.transform, cam);
            }
        }

        static void Billboard(Transform t, Camera cam) { t.rotation = Quaternion.LookRotation(t.position - cam.transform.position, Vector3.up); }

        void Apply(bool tobe)
        {
            foreach (var g in pump) if (g) g.SetActive(tobe || !asIsTilted);
            levelSensor.SetActive(tobe); syncSensor.SetActive(tobe); if (tempProbe) tempProbe.SetActive(false);   // temperature probe removed from the solution
            levelCanvas.gameObject.SetActive(tobe); syncCanvas.gameObject.SetActive(tobe);
        }

        // setup
        void TrySetup()
        {
            ctrl = TwinController.Instance;
            var rootGo = GameObject.Find("BlenderLine");
            if (ctrl == null || rootGo == null || ctrl.Current == null) return;
            // wait for BlenderLineAnimator to hang the nozzles on the carriage first
            if (GetComponent<BlenderLineAnimator>() == null || Find(rootGo.transform, "GEO-nozzle_carriage") == null) return;
            root = rootGo.transform;
            font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");

            foreach (var n in PumpParts) { var t = Find(root, n); if (t) pump.Add(t.gameObject); }

            // IBC pivot on the bottom edge of the pallet, outlet side
            var pallet = Find(root, "GEO-ibc_pallet"); var valve = Find(root, "GEO-ibc_outlet_valve");
            var pb = Bounds(pallet); var vb = Bounds(valve);
            float side = Mathf.Sign(vb.center.x - pb.center.x); if (side == 0f) side = 1f;
            Vector3 pivot = new Vector3(side > 0 ? pb.max.x : pb.min.x, pb.min.y, pb.center.z);
            var pgo = new GameObject("TOBE-ibc_pivot");
            pgo.transform.SetParent(pallet.parent, false);
            pgo.transform.position = pivot;
            ibcPivot = pgo.transform; pivotBase = ibcPivot.rotation;
            foreach (var n in IbcParts) { var t = Find(root, n); if (t) t.SetParent(ibcPivot, true); }
            // pick the rotation sign that lifts the far side (valve side goes down)
            tiltSign = (Quaternion.AngleAxis(asIsTiltDeg, Vector3.forward) * new Vector3(-side, 0f, 0f)).y > 0f ? 1f : -1f;

            float L = pb.size.x, a = asIsTiltDeg * Mathf.Deg2Rad;
            Quaternion q = Quaternion.AngleAxis(tiltSign * asIsTiltDeg, Vector3.forward);

            // wooden wedge (baseline) under the raised side
            Vector3 A = pivot, B = pivot + new Vector3(-side * L * Mathf.Cos(a), 0f, 0f), C = B + new Vector3(0f, L * Mathf.Sin(a), 0f);
            wedge = Prism("TOBE-asis_wedge", A, B, C, pb.size.z * 0.85f, new Color(0.58f, 0.40f, 0.22f));

            // flexible hose (baseline): tilted IBC valve -> filler base
            Vector3 vOut = pivot + q * (vb.center - pivot);
            Vector3 dirOut = q * new Vector3(side, 0f, 0f);
            Vector3 start = vOut + dirOut * (vb.extents.x + 0.02f);
            var cab = Find(root, "GEO-filler_base_cabinet");
            Vector3 end;
            if (cab) { var cb = Bounds(cab); end = cb.ClosestPoint(new Vector3(start.x, 0.25f, start.z)); end.y = 0.25f; }
            else end = new Vector3(pb.center.x + side * 2.2f, 0.25f, 0f);
            Vector3 toward = new Vector3(end.x - start.x, 0f, end.z - start.z).normalized;
            float floorY = pb.min.y + 0.025f;
            var pts = new List<Vector3> {
                start, start + dirOut * 0.12f,
                new Vector3(start.x, floorY, start.z) + toward * 0.35f,
                new Vector3(end.x, floorY, end.z) - toward * 0.30f,
                end - toward * 0.06f, end };
            hose = Tube("TOBE-asis_hose", CatmullRom(pts, 10), 0.022f, new Color(0.80f, 0.88f, 0.82f));

            // IBC level sensor (FlowGuard) on the top of the tank
            var cap = Find(root, "GEO-ibc_top_cap");
            var capB = Bounds(cap);
            levelSensor = new GameObject("TOBE-ibc_level_sensor");
            levelSensor.transform.SetParent(ibcPivot, false);
            Vector3 top = new Vector3(capB.center.x + side * 0.22f, capB.min.y, capB.center.z);
            levelSensor.transform.position = top;
            var ls = levelSensor.transform;
            Shapes.Cylinder("Flange", ls, new Vector3(0, 0.006f, 0), new Vector3(0.10f, 0.006f, 0.10f), new Color(0.75f, 0.77f, 0.80f), 0.6f, 0.6f, false);
            Shapes.Cylinder("Body", ls, new Vector3(0, 0.07f, 0), new Vector3(0.065f, 0.06f, 0.065f), new Color(0.82f, 0.84f, 0.86f), 0.5f, 0.6f, false);
            Shapes.Cylinder("Head", ls, new Vector3(0, 0.145f, 0), new Vector3(0.075f, 0.018f, 0.075f), Olive, 0f, 0.5f, false);
            var lled = Shapes.Sphere("Led", ls, new Vector3(0, 0.17f, -0.03f), Vector3.one * 0.012f, new Color(0.1f, 1f, 0.3f), 0f, 0.8f, false).GetComponent<Renderer>();
            lled.material.EnableKeyword("_EMISSION"); lled.material.SetColor("_EmissionColor", new Color(0.1f, 1f, 0.3f) * 3f);
            levelCanvas = Label("TOBE-level_label", top + Vector3.up * 0.62f, 0.004f, 330, 118, out levelText);

            // product temperature probe (FlowGuard): stainless dip tube through the top cap into the product,
            //      small head with a cable to the level sensor board (DS18B20 type, same ESP32) ----
            tempProbe = new GameObject("TOBE-ibc_temp_probe");
            tempProbe.transform.SetParent(ibcPivot, false);
            Vector3 ptop = new Vector3(capB.center.x - side * 0.18f, capB.min.y, capB.center.z + 0.12f);
            tempProbe.transform.position = ptop;
            var tp = tempProbe.transform;
            Color steel = new Color(0.78f, 0.80f, 0.83f);
            Shapes.Cylinder("Gland", tp, new Vector3(0, 0.01f, 0), new Vector3(0.035f, 0.01f, 0.035f), steel, 0.7f, 0.6f, false);
            Shapes.Cylinder("Tube", tp, new Vector3(0, -0.20f, 0), new Vector3(0.008f, 0.22f, 0.008f), steel, 0.8f, 0.7f, false);   // goes down into the product
            Shapes.Cylinder("Head", tp, new Vector3(0, 0.05f, 0), new Vector3(0.03f, 0.03f, 0.03f), Olive, 0f, 0.5f, false);
            probeLed = Shapes.Sphere("Led", tp, new Vector3(0, 0.085f, 0), Vector3.one * 0.01f, new Color(0.1f, 1f, 0.3f), 0f, 0.8f, false).GetComponent<Renderer>();
            probeLed.material.EnableKeyword("_EMISSION"); probeLed.material.SetColor("_EmissionColor", new Color(0.1f, 1f, 0.3f) * 3f);
            // cable from the probe head to the level sensor board
            Vector3 c0 = ptop + Vector3.up * 0.06f, c1 = top + Vector3.up * 0.07f;
            var cable = Tube("Cable", CatmullRom(new List<Vector3> { c0, c0 + Vector3.up * 0.06f, (c0 + c1) * 0.5f + Vector3.up * 0.10f, c1 + Vector3.up * 0.06f, c1 }, 8), 0.004f, new Color(0.1f, 0.1f, 0.12f));
            cable.transform.SetParent(tp, true);

            // sync sensor (FlowGuard): one small position sensor between the entry and exit cells, aimed at
            //      the place of bottle 6 (not a copy of the big photo-cells: compact body on a short bracket) ----
            var bell6 = Find(root, "GEO-nozzle_06_bell");
            var entryHead = Find(root, "GEO-sensor_entry_head");
            var entryClamp = Find(root, "GEO-sensor_entry_clamp");
            syncSensor = new GameObject("TOBE-sensor_sync");
            if (bell6 && entryHead)
            {
                var eh = Bounds(entryHead);
                float clampY = entryClamp ? Bounds(entryClamp).center.y : eh.center.y - 0.09f;
                float zs = Mathf.Sign(eh.center.z); if (zs == 0f) zs = -1f;   // same side of the chain as the existing cells
                float sx = Bounds(bell6).center.x;
                float headY = eh.center.y - 0.03f;                              // looks at the bottle body
                float headZ = zs * 0.060f;                                      // just outside the bottle path / guide rail
                var ss = syncSensor.transform;
                ss.position = new Vector3(sx, headY, headZ);
                Color dark = new Color(0.12f, 0.12f, 0.13f);
                // post from the rail clamp up to the head, small angle bracket, compact sensor body
                float postH = headY - clampY;
                Shapes.Box("Clamp", ss, new Vector3(0f, -postH, zs * 0.012f), new Vector3(0.018f, 0.016f, 0.022f), dark, 0.2f, 0.4f, false);
                Shapes.Cylinder("Post", ss, new Vector3(0f, -postH * 0.5f, zs * 0.012f), new Vector3(0.006f, postH * 0.5f, 0.006f), new Color(0.75f, 0.77f, 0.80f), 0.7f, 0.6f, false);
                Shapes.Box("Bracket", ss, new Vector3(0f, -0.004f, zs * 0.006f), new Vector3(0.016f, 0.003f, 0.020f), new Color(0.75f, 0.77f, 0.80f), 0.7f, 0.6f, false);
                var head = Shapes.Box("TOBE-sensor_sync_head", ss, Vector3.zero, new Vector3(0.012f, 0.014f, 0.018f), Olive, 0f, 0.5f, false).transform;
                Shapes.Cylinder("Lens", ss, new Vector3(0f, 0f, -zs * 0.0095f), new Vector3(0.007f, 0.0012f, 0.007f), dark, 0f, 0.9f, false).transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
                syncLed = Shapes.Sphere("Led", ss, new Vector3(0f, 0.0075f, zs * 0.004f), Vector3.one * 0.004f, Color.white, 0f, 0.8f, false).GetComponent<Renderer>();
                syncLed.material.EnableKeyword("_EMISSION"); syncLed.material.SetColor("_EmissionColor", Color.black);
                syncBeam = Beam(head);
                syncCanvas = Label("TOBE-sync_label", new Vector3(sx, headY + 0.06f, zs * 0.10f), 0.0006f, 300, 60, out syncText);
            }
            else syncCanvas = Label("TOBE-sync_label", Vector3.zero, 0.001f, 300, 60, out syncText);

            Debug.Log(string.Format(System.Globalization.CultureInfo.InvariantCulture,
                "[FG-TOBE] pallet={0} valve={1} side={2} pivot={3} tiltSign={4} wedge A={5} B={6} C={7} hose {8} -> {9} rootScale={10}",
                pb, vb.center, side, pivot, tiltSign, A, B, C, start, end, root.lossyScale));
            ready = true;
            appliedMode = "";
        }

        LineRenderer Beam(Transform head)
        {
            var go = new GameObject("Beam");
            go.transform.SetParent(head, false);
            var lr = go.AddComponent<LineRenderer>();
            var h = Bounds(head);
            Vector3 a = new Vector3(h.center.x, h.center.y, h.center.z > 0f ? h.min.z : h.max.z);
            lr.positionCount = 2; lr.SetPosition(0, a); lr.SetPosition(1, new Vector3(a.x, a.y, 0f));
            lr.startWidth = lr.endWidth = 0.003f;
            lr.sharedMaterial = Shapes.Mat(Color.white, 0f, 0.5f, null);
            lr.enabled = false;
            return lr;
        }

        Canvas Label(string name, Vector3 pos, float scale, float w, float h, out Text text)
        {
            var go = new GameObject(name, typeof(Canvas));
            var cv = go.GetComponent<Canvas>();
            cv.renderMode = RenderMode.WorldSpace; cv.worldCamera = Camera.main;
            go.GetComponent<RectTransform>().sizeDelta = new Vector2(w, h);
            go.transform.position = pos; go.transform.localScale = Vector3.one * scale;
            var bg = new GameObject("Bg", typeof(RectTransform), typeof(Image));
            bg.transform.SetParent(go.transform, false);
            bg.GetComponent<Image>().color = new Color(0.05f, 0.18f, 0.40f, 0.88f);   // navy (dashboard palette)
            Stretch(bg.GetComponent<RectTransform>());
            var tg = new GameObject("Text", typeof(RectTransform), typeof(Text));
            tg.transform.SetParent(go.transform, false);
            text = tg.GetComponent<Text>();
            text.font = font; text.fontSize = 18; text.fontStyle = FontStyle.Bold; text.alignment = TextAnchor.MiddleCenter;
            text.color = Color.white; text.horizontalOverflow = HorizontalWrapMode.Overflow; text.verticalOverflow = VerticalWrapMode.Overflow;
            Stretch(tg.GetComponent<RectTransform>());
            go.SetActive(false);
            return cv;
        }

        static void Stretch(RectTransform r) { r.anchorMin = Vector2.zero; r.anchorMax = Vector2.one; r.offsetMin = r.offsetMax = Vector2.zero; }

        // meshes
        GameObject Prism(string name, Vector3 a, Vector3 b, Vector3 c, float depth, Color col)
        {
            Vector3 dz = new Vector3(0f, 0f, depth * 0.5f);
            Vector3[] f = { a - dz, b - dz, c - dz }, k = { a + dz, b + dz, c + dz };
            var v = new List<Vector3>(); var tri = new List<int>();
            void Quad(Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3) { int i = v.Count; v.AddRange(new[] { p0, p1, p2, p3 }); tri.AddRange(new[] { i, i + 1, i + 2, i, i + 2, i + 3, i, i + 2, i + 1, i, i + 3, i + 2 }); }
            void Tri(Vector3 p0, Vector3 p1, Vector3 p2) { int i = v.Count; v.AddRange(new[] { p0, p1, p2 }); tri.AddRange(new[] { i, i + 1, i + 2, i, i + 2, i + 1 }); }
            Tri(f[0], f[1], f[2]); Tri(k[0], k[1], k[2]);
            Quad(f[0], f[1], k[1], k[0]); Quad(f[1], f[2], k[2], k[1]); Quad(f[2], f[0], k[0], k[2]);
            return MeshObject(name, v, tri, col, 0f, 0.25f);
        }

        GameObject Tube(string name, List<Vector3> path, float r, Color col)
        {
            const int seg = 12;
            var v = new List<Vector3>(); var tri = new List<int>();
            for (int i = 0; i < path.Count; i++)
            {
                Vector3 t = (path[Mathf.Min(i + 1, path.Count - 1)] - path[Mathf.Max(i - 1, 0)]).normalized;
                Vector3 n = Vector3.Cross(t, Vector3.up); if (n.sqrMagnitude < 1e-4f) n = Vector3.Cross(t, Vector3.right);
                n.Normalize(); Vector3 bn = Vector3.Cross(t, n);
                for (int j = 0; j < seg; j++) { float ang = j * Mathf.PI * 2f / seg; v.Add(path[i] + (n * Mathf.Cos(ang) + bn * Mathf.Sin(ang)) * r); }
                if (i == 0) continue;
                int b0 = (i - 1) * seg, b1 = i * seg;
                for (int j = 0; j < seg; j++)
                {
                    int j1 = (j + 1) % seg;
                    tri.AddRange(new[] { b0 + j, b1 + j, b1 + j1, b0 + j, b1 + j1, b0 + j1 });
                    tri.AddRange(new[] { b0 + j, b1 + j1, b1 + j, b0 + j, b0 + j1, b1 + j1 });   // both sides (no culling issues)
                }
            }
            return MeshObject(name, v, tri, col, 0f, 0.7f);
        }

        GameObject MeshObject(string name, List<Vector3> verts, List<int> tris, Color col, float metal, float smooth)
        {
            var go = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
            // scene root, identity transform: the vertices are world coordinates
            var m = new Mesh { name = name };
            // one vertex per triangle corner: front and back faces keep their own normals (no black shading)
            var fv = new List<Vector3>(tris.Count); var ft = new List<int>(tris.Count);
            for (int i = 0; i < tris.Count; i++) { fv.Add(verts[tris[i]]); ft.Add(i); }
            m.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            m.SetVertices(fv); m.SetTriangles(ft, 0); m.RecalculateNormals(); m.RecalculateBounds();
            go.GetComponent<MeshFilter>().sharedMesh = m;
            go.GetComponent<MeshRenderer>().sharedMaterial = Shapes.Mat(col, metal, smooth, null);
            return go;
        }

        static List<Vector3> CatmullRom(List<Vector3> p, int steps)
        {
            var o = new List<Vector3>();
            for (int i = 0; i < p.Count - 1; i++)
            {
                Vector3 p0 = p[Mathf.Max(i - 1, 0)], p1 = p[i], p2 = p[i + 1], p3 = p[Mathf.Min(i + 2, p.Count - 1)];
                for (int s = 0; s < steps; s++)
                {
                    float t = s / (float)steps, t2 = t * t, t3 = t2 * t;
                    o.Add(0.5f * (2f * p1 + (-p0 + p2) * t + (2f * p0 - 5f * p1 + 4f * p2 - p3) * t2 + (-p0 + 3f * p1 - 3f * p2 + p3) * t3));
                }
            }
            o.Add(p[p.Count - 1]);
            return o;
        }

        static Bounds Bounds(Transform t)
        {
            var rs = t.GetComponentsInChildren<Renderer>(true);
            if (rs.Length == 0) return new Bounds(t.position, Vector3.zero);
            var b = rs[0].bounds; for (int i = 1; i < rs.Length; i++) b.Encapsulate(rs[i].bounds);
            return b;
        }

        static Transform Find(Transform t, string name)
        {
            foreach (Transform c in t) { if (c.name == name) return c; var r = Find(c, name); if (r) return r; }
            return null;
        }
    }
}
