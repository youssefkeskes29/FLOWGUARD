// IbcTank.cs
// The 1000 L IBC (intermediate bulk container) that feeds the pump:
// white tank inside a steel cage on a pallet, with a visible product level.
// The level turns amber below 20 % and blinks red below 5 %.
using UnityEngine;

namespace FlowGuard
{
    public class IbcTank : MonoBehaviour
    {
        // Real IBC outside size is about 1.2 x 1.0 x 1.16 m (assumption, standard IBC)
        public Vector3 size = new Vector3(1.0f, 1.0f, 1.2f);

        Transform level;
        Renderer levelRenderer;
        MaterialPropertyBlock mpb;
        AssetTag assetTag;
        float shownPct = -1f;
        float innerH;

        public void Build()
        {
            float palletH = 0.15f;
            Shapes.Box("Pallet", transform, new Vector3(0, palletH * 0.5f, 0), new Vector3(size.x, palletH, size.z), Palette.SteelDark, 0.2f, 0.3f, true);
            innerH = size.y - 0.08f;
            // tank shell (slightly smaller than the cage), drawn as a light box
            Shapes.Box("Tank", transform, new Vector3(0, palletH + innerH * 0.5f, 0), new Vector3(size.x - 0.06f, innerH, size.z - 0.06f), Palette.IbcWhite, 0f, 0.3f, true);
            // product level: a coloured block that sticks out a little in front (looks like a sight glass)
            level = Shapes.Box("Level", transform, new Vector3(0, palletH, -(size.z * 0.5f) + 0.02f), new Vector3(size.x * 0.5f, 0.01f, 0.02f), Palette.Liquid, 0f, 0.8f, false).transform;
            levelRenderer = level.GetComponent<Renderer>();
            // steel cage: vertical posts + horizontal bars
            float hx = size.x * 0.5f, hz = size.z * 0.5f, top = palletH + size.y;
            for (int i = 0; i < 4; i++)
            {
                float x = (i % 2 == 0) ? -hx : hx, z = (i < 2) ? -hz : hz;
                Shapes.Box("Post" + i, transform, new Vector3(x, palletH + size.y * 0.5f, z), new Vector3(0.03f, size.y, 0.03f), Palette.Steel, 0.9f, 0.6f, false);
            }
            for (int j = 1; j <= 3; j++)
            {
                float y = palletH + size.y * j / 3f;
                Shapes.Box("BarF" + j, transform, new Vector3(0, y, -hz), new Vector3(size.x, 0.02f, 0.02f), Palette.Steel, 0.9f, 0.6f, false);
                Shapes.Box("BarB" + j, transform, new Vector3(0, y, hz), new Vector3(size.x, 0.02f, 0.02f), Palette.Steel, 0.9f, 0.6f, false);
                Shapes.Box("BarL" + j, transform, new Vector3(-hx, y, 0), new Vector3(0.02f, 0.02f, size.z), Palette.Steel, 0.9f, 0.6f, false);
                Shapes.Box("BarR" + j, transform, new Vector3(hx, y, 0), new Vector3(0.02f, 0.02f, size.z), Palette.Steel, 0.9f, 0.6f, false);
            }
            Shapes.Cylinder("Lid", transform, new Vector3(0, top + 0.01f, 0), new Vector3(0.15f, 0.02f, 0.15f), Palette.Black, 0f, 0.3f, false);
            Shapes.Cylinder("Outlet", transform, new Vector3(hx * 0.4f, palletH + 0.08f, -hz - 0.05f), new Vector3(0.06f, 0.05f, 0.06f), Palette.Black, 0f, 0.3f, false);
            mpb = new MaterialPropertyBlock();
            assetTag = Shapes.Tag(gameObject, "ibc", "IBC 1000 L", new Vector3(0, top + 0.25f, 0));
        }

        /// <summary>levelPct 0..100, minutesToEmpty &lt; 0 = unknown (baseline has no level sensor).</summary>
        public void Apply(float levelPct, float litres, float minutesToEmpty)
        {
            float pct = Mathf.Clamp(levelPct, 0f, 100f);
            if (Mathf.Abs(pct - shownPct) > 0.05f)
            {
                shownPct = pct;
                float h = Mathf.Max(0.005f, innerH * pct / 100f);
                level.localPosition = new Vector3(0, 0.15f + h * 0.5f, level.localPosition.z);
                level.localScale = new Vector3(level.localScale.x, h, level.localScale.z);
            }
            Color c = Palette.Liquid;
            if (pct < 5f) c = (Mathf.Repeat(Time.unscaledTime, 1f) < 0.5f) ? Palette.Bad : Palette.Liquid;
            else if (pct < 20f) c = Palette.Warn;
            Shapes.Tint(levelRenderer, mpb, c);
            int l = Mathf.RoundToInt(litres), m = minutesToEmpty >= 0 ? Mathf.RoundToInt(minutesToEmpty) : -1;
            if (assetTag != null && (l != tagL || m != tagM))   // rebuild the label only when the shown numbers change
            {
                tagL = l; tagM = m;
                assetTag.liveText = Mathf.RoundToInt(litres) + " L" + (minutesToEmpty >= 0 ? "  empty in " + Mathf.RoundToInt(minutesToEmpty) + " min" : "  (no sensor)");
            }
        }

        int tagL = int.MinValue, tagM = int.MinValue;
    }
}
