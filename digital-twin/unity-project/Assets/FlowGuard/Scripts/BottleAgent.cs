// BottleAgent.cs
// One pink 650 ml bottle made of Unity primitives (no 3D model needed):
//   body (cylinder) + shoulder (sphere) + neck (cylinder) + cap (hidden until capped)
//   + "liquid" cylinder that grows with the fill level
//   + coloured ring at the base = alignment status (green ok / amber warning / red spill).
// LineVisualizer moves the bottles and tells them what to show.
// To use a real 3D model later, see ASSETS-UPGRADE.md: replace the children, keep this script.
using UnityEngine;

namespace FlowGuard
{
    public class BottleAgent : MonoBehaviour
    {
        public enum Role { Hidden, Queue, Batch, Outfeed }

        public Role role = Role.Hidden;
        public int slot;                 // 1..6 when in a batch
        public bool heldBack;            // clamped by the entry verrin, its slot is empty
        public bool capped;
        public bool spilled;

        Transform liquid, cap, ring, body;
        Renderer ringRenderer, bodyRenderer;
        MaterialPropertyBlock mpb;
        float fill01 = -1f;
        int ringLevel = -1;

        public const float Height = 0.27f;

        /// <summary>Builds the bottle geometry under this GameObject. Called once by FlowGuardBootstrap.</summary>
        public void Build(float diameter)
        {
            float d = diameter;
            body = Shapes.Cylinder("Body", transform, new Vector3(0, 0.095f, 0), new Vector3(d, 0.095f, d), Palette.Bottle, 0f, 0.55f, false).transform;
            bodyRenderer = body.GetComponent<Renderer>();
            Shapes.Sphere("Shoulder", transform, new Vector3(0, 0.19f, 0), new Vector3(d, 0.055f, d), Palette.Bottle, 0f, 0.55f, false);
            Shapes.Cylinder("Neck", transform, new Vector3(0, 0.235f, 0), new Vector3(0.03f, 0.025f, 0.03f), Palette.Bottle, 0f, 0.55f, false);
            cap = Shapes.Cylinder("Cap", transform, new Vector3(0, 0.263f, 0), new Vector3(0.036f, 0.012f, 0.036f), Palette.Cap, 0f, 0.4f, false).transform;
            liquid = Shapes.Cylinder("Liquid", transform, new Vector3(0, 0.001f, 0), new Vector3(d * 1.03f, 0.001f, d * 1.03f), Palette.Liquid, 0f, 0.8f, false).transform;
            ring = Shapes.Cylinder("AlignRing", transform, new Vector3(0, 0.002f, 0), new Vector3(d * 1.35f, 0.002f, d * 1.35f), Palette.Ok, 0f, 0.2f, false).transform;
            ringRenderer = ring.GetComponent<Renderer>();
            mpb = new MaterialPropertyBlock();
            SetFill(0f); SetCapped(false); SetRing(0);
        }

        /// <summary>Fill level 0..1 (0.7 = end of fast fill).</summary>
        public void SetFill(float f)
        {
            f = Mathf.Clamp01(f);
            if (Mathf.Abs(f - fill01) < 0.002f) return;
            fill01 = f;
            float h = Mathf.Max(0.001f, 0.095f * f);
            liquid.localPosition = new Vector3(0, h, 0);
            liquid.localScale = new Vector3(liquid.localScale.x, h, liquid.localScale.z);
            liquid.gameObject.SetActive(f > 0.01f);
        }

        public void SetCapped(bool c) { capped = c; cap.gameObject.SetActive(c); }

        /// <summary>Fit the liquid column and the cap to the Blender bottle form (round / oval / jerrycan).</summary>
        public void SetForm(BottleShape s)
        {
            float sx = s == BottleShape.Oval ? 0.046f : s == BottleShape.Jerrycan ? 0.064f : 0.070f;   // along the flow
            float sz = s == BottleShape.Oval ? 0.080f : s == BottleShape.Jerrycan ? 0.105f : 0.070f;   // across
            liquid.localScale = new Vector3(sx, liquid.localScale.y, sz);
            cap.localPosition = new Vector3(0, Recipes.Height(s) - 0.007f, 0);
            float neck = s == BottleShape.Jerrycan ? 0.042f : s == BottleShape.Oval ? 0.032f : 0.036f;
            cap.localScale = new Vector3(neck, 0.012f, neck);
        }

        /// <summary>0 = hidden ring, 1 = aligned (green), 2 = warning (amber), 3 = spill (red).</summary>
        public void SetRing(int level)
        {
            if (level == ringLevel) return;
            ringLevel = level;
            ring.gameObject.SetActive(level > 0);
            if (level <= 0) return;
            Color c = level == 1 ? Palette.Ok : level == 2 ? Palette.Warn : Palette.Bad;
            Shapes.Tint(ringRenderer, mpb, c);
        }

        /// <summary>Darker body when the bottle is dirty from a spill.</summary>
        public void SetSpilled(bool s)
        {
            if (s == spilled) return;
            spilled = s;
            Shapes.Tint(bodyRenderer, mpb, s ? Palette.BottleDirty : Palette.Bottle);
        }

        public void ResetLook()
        {
            SetFill(0f); SetCapped(false); SetRing(0); SetSpilled(false);
        }

        public void Show(bool v) { if (gameObject.activeSelf != v) gameObject.SetActive(v); }
    }
}
