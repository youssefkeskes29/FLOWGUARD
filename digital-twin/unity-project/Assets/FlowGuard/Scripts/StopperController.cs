// StopperController.cs
// A pneumatic stopper (KDNT 32x50 cylinder) mounted beside the conveyor.
// Engaged = the rod is pushed across the conveyor and holds the bottles.
// The body is drawn red while the air pressure is too low (AIR_DROP fault).
using UnityEngine;

namespace FlowGuard
{
    public class StopperController : MonoBehaviour
    {
        public string stopperName = "output";
        Transform rod;
        Renderer body;
        MaterialPropertyBlock mpb;
        float extended = 1f;
        int lastLow = -1;

        /// <summary>Origin = conveyor centre line at the stopper position, on the conveyor surface.</summary>
        public void Build(string name, float conveyorWidth)
        {
            stopperName = name;
            float side = conveyorWidth * 0.5f + 0.09f;
            var b = Shapes.Box("Cylinder", transform, new Vector3(0, 0.08f, side), new Vector3(0.05f, 0.05f, 0.14f), Palette.Steel, 0.9f, 0.6f, true);
            body = b.GetComponent<Renderer>();
            rod = Shapes.Group("Rod", transform, new Vector3(0, 0.08f, side - 0.07f));
            Shapes.Box("RodBar", rod, new Vector3(0, 0, -conveyorWidth * 0.5f), new Vector3(0.012f, 0.012f, conveyorWidth), Palette.SteelDark, 0.9f, 0.6f, false);
            Shapes.Box("Lever", transform, new Vector3(0.04f, 0.04f, side + 0.05f), new Vector3(0.02f, 0.08f, 0.02f), Palette.Orange, 0f, 0.5f, false);
            Shapes.Box("Bracket", transform, new Vector3(0, 0.03f, side), new Vector3(0.06f, 0.06f, 0.03f), Palette.Black, 0f, 0.3f, false);
            mpb = new MaterialPropertyBlock();
            Shapes.Tag(gameObject, "pneumatics", name.ToUpperInvariant() + " stopper", new Vector3(0, 0.30f, side));
        }

        public void Apply(bool engaged, bool lowPressure, float dt)
        {
            extended = Mathf.MoveTowards(extended, engaged ? 1f : 0f, dt * 8f);
            // retracted = rod pulled back out of the conveyor
            rod.localScale = new Vector3(1f, 1f, Mathf.Lerp(0.15f, 1f, extended));
            int low = lowPressure ? 1 : 0;
            if (low != lastLow)
            {
                lastLow = low;
                Shapes.Tint(body, mpb, lowPressure ? Palette.Bad : Palette.Steel);
            }
        }
    }
}
