// Shapes.cs
// Tiny helpers to build the line out of Unity's built-in primitives (cube, cylinder,
// sphere) with coloured materials. Works with URP ("Universal Render Pipeline/Lit")
// and falls back to the Built-in "Standard" shader.
//
// Why a "template" material? In a WebGL build Unity removes shaders that no asset uses.
// FlowGuard ▸ Setup Scene saves a material asset (Assets/FlowGuard/Materials/FG_Base.mat)
// and links it to FlowGuardBootstrap, so the Lit shader is guaranteed to be in the build.
using System.Collections.Generic;
using UnityEngine;

namespace FlowGuard
{
    /// <summary>Colours used everywhere (kept close to the real line).</summary>
    public static class Palette
    {
        public static readonly Color Steel = new Color(0.78f, 0.80f, 0.82f);
        public static readonly Color SteelDark = new Color(0.55f, 0.57f, 0.60f);
        public static readonly Color ChainBlue = new Color(0.10f, 0.35f, 0.85f);
        public static readonly Color Bottle = new Color(1.00f, 0.56f, 0.80f);
        public static readonly Color BottleDirty = new Color(0.80f, 0.35f, 0.55f);
        public static readonly Color Liquid = new Color(0.86f, 0.18f, 0.56f);
        public static readonly Color Cap = new Color(0.97f, 0.97f, 0.97f);
        public static readonly Color Orange = new Color(1.00f, 0.45f, 0.05f);
        public static readonly Color Floor = new Color(0.42f, 0.44f, 0.46f);
        public static readonly Color Black = new Color(0.08f, 0.08f, 0.09f);
        public static readonly Color IbcWhite = new Color(0.93f, 0.93f, 0.90f);
        public static readonly Color PumpBlue = new Color(0.15f, 0.30f, 0.55f);
        public static readonly Color HmiBlue = new Color(0.20f, 0.45f, 0.95f);
        public static readonly Color Ok = new Color(0.15f, 0.80f, 0.30f);
        public static readonly Color Warn = new Color(1.00f, 0.70f, 0.10f);
        public static readonly Color Bad = new Color(0.95f, 0.15f, 0.12f);
        public static readonly Color Cardboard = new Color(0.72f, 0.55f, 0.35f);
    }

    public static class Shapes
    {
        /// <summary>Material all others are copied from. Set by FlowGuardBootstrap (may be null).</summary>
        public static Material Template;
        static readonly Dictionary<string, Material> cache = new Dictionary<string, Material>();
        static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        static readonly int ColorId = Shader.PropertyToID("_Color");

        public static void ClearCache() { cache.Clear(); }

        /// <summary>A shared material of a given colour (cached, so 100 bottles = 1 material).</summary>
        public static Material Mat(Color c, float metallic, float smoothness, Renderer fallbackFrom)
        {
            string key = ColorUtility.ToHtmlStringRGBA(c) + "_" + metallic.ToString("0.00") + "_" + smoothness.ToString("0.00");
            Material m;
            if (cache.TryGetValue(key, out m) && m != null) return m;

            Material src = Template;
            if (src == null && fallbackFrom != null) src = fallbackFrom.sharedMaterial; // pipeline default material
            if (src != null) m = new Material(src);
            else
            {
                Shader sh = Shader.Find("Universal Render Pipeline/Lit");
                if (sh == null) sh = Shader.Find("Standard");
                m = new Material(sh);
            }
            m.name = "FG_" + key;
            if (m.HasProperty(BaseColorId)) m.SetColor(BaseColorId, c);
            if (m.HasProperty(ColorId)) m.SetColor(ColorId, c);
            if (m.HasProperty("_Metallic")) m.SetFloat("_Metallic", Mathf.Min(metallic, 0.6f)); // fully metallic looks black without reflections
            if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", smoothness);   // URP
            if (m.HasProperty("_Glossiness")) m.SetFloat("_Glossiness", smoothness);   // Built-in
            cache[key] = m;
            return m;
        }

        /// <summary>Change the colour of one renderer without creating a new material.</summary>
        public static void Tint(Renderer r, MaterialPropertyBlock mpb, Color c)
        {
            if (r == null) return;
            mpb.Clear();
            mpb.SetColor(BaseColorId, c);
            mpb.SetColor(ColorId, c);
            r.SetPropertyBlock(mpb);
        }

        static GameObject Make(PrimitiveType type, string name, Transform parent, Vector3 localPos, Vector3 localScale, Color c, float metallic, float smooth, bool keepCollider)
        {
            var go = GameObject.CreatePrimitive(type);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            go.transform.localScale = localScale;
            var r = go.GetComponent<Renderer>();
            r.sharedMaterial = Mat(c, metallic, smooth, r);
            if (!keepCollider)
            {
                var col = go.GetComponent<Collider>();
                if (col != null) Object.Destroy(col);
            }
            return go;
        }

        /// <summary>Box. Scale = real size in metres.</summary>
        public static GameObject Box(string name, Transform parent, Vector3 localPos, Vector3 size, Color c, float metallic, float smooth, bool keepCollider)
        { return Make(PrimitiveType.Cube, name, parent, localPos, size, c, metallic, smooth, keepCollider); }

        /// <summary>Vertical cylinder. Scale = (diameter, HALF height, diameter) because Unity's cylinder is 2 m tall.</summary>
        public static GameObject Cylinder(string name, Transform parent, Vector3 localPos, Vector3 diaHalfHeightDia, Color c, float metallic, float smooth, bool keepCollider)
        { return Make(PrimitiveType.Cylinder, name, parent, localPos, diaHalfHeightDia, c, metallic, smooth, keepCollider); }

        public static GameObject Sphere(string name, Transform parent, Vector3 localPos, Vector3 size, Color c, float metallic, float smooth, bool keepCollider)
        { return Make(PrimitiveType.Sphere, name, parent, localPos, size, c, metallic, smooth, keepCollider); }

        /// <summary>A cylinder lying between two points (pipes, rails).</summary>
        public static GameObject Pipe(string name, Transform parent, Vector3 a, Vector3 b, float diameter, Color c, float metallic, float smooth)
        {
            var go = Make(PrimitiveType.Cylinder, name, parent, (a + b) * 0.5f, Vector3.one, c, metallic, smooth, false);
            Vector3 dir = b - a;
            go.transform.localRotation = Quaternion.FromToRotation(Vector3.up, dir.normalized);
            go.transform.localScale = new Vector3(diameter, dir.magnitude * 0.5f, diameter);
            return go;
        }

        /// <summary>Empty GameObject used as a group / pivot.</summary>
        public static Transform Group(string name, Transform parent, Vector3 localPos)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            return go.transform;
        }

        /// <summary>Adds an AssetTag (click target + floating label).</summary>
        public static AssetTag Tag(GameObject go, string id, string label, Vector3 labelOffset)
        {
            var t = go.GetComponent<AssetTag>();
            if (t == null) t = go.AddComponent<AssetTag>();
            t.assetId = id; t.label = label; t.labelOffset = labelOffset;
            return t;
        }
    }
}
