// NozzleController.cs
// One of the 6 bottom-up diving nozzles of the filler.
//  - dives into the bottle at the start of filling, then rises with the liquid level,
//  - its collar colour shows the bottle alignment: green ok / amber > warn mm / red = spill,
//  - emits a pink "spill" particle burst when the nozzle misses the neck.
// The particle system is created in code (no prefab needed).
using UnityEngine;

namespace FlowGuard
{
    public class NozzleController : MonoBehaviour
    {
        public int nozzleId = 1;
        [Tooltip("Height of the nozzle tip when parked (above the bottles), local metres.")]
        public float upY = 0.40f;
        [Tooltip("Height of the nozzle tip at the bottom of the bottle, local metres.")]
        public float downY = 0.03f;
        [Tooltip("Offset (mm) above which the collar turns amber.")]
        public float warnMm = 3.5f;

        Transform rod;
        Renderer collar;
        MaterialPropertyBlock mpb;
        ParticleSystem spillFx;
        bool lastSpill;
        int lastLevel = -1;
        float currentY;

        /// <summary>Builds the nozzle under this GameObject (origin = conveyor surface at the nozzle axis).</summary>
        public void Build(int id, float manifoldY)
        {
            nozzleId = id;
            rod = Shapes.Group("Rod", transform, new Vector3(0, upY, 0));
            float len = manifoldY - downY;    // long enough to reach the bottom
            Shapes.Cylinder("Tube", rod, new Vector3(0, len * 0.5f, 0), new Vector3(0.016f, len * 0.5f, 0.016f), Palette.Steel, 0.9f, 0.7f, true);
            Shapes.Cylinder("Tip", rod, new Vector3(0, 0.01f, 0), new Vector3(0.012f, 0.01f, 0.012f), Palette.SteelDark, 0.9f, 0.6f, false);
            var col = Shapes.Cylinder("Collar", rod, new Vector3(0, 0.36f, 0), new Vector3(0.05f, 0.03f, 0.05f), Palette.Ok, 0.3f, 0.6f, true);
            collar = col.GetComponent<Renderer>();
            mpb = new MaterialPropertyBlock();
            currentY = upY;
            BuildSpillFx();
            Shapes.Tag(gameObject, "nozzle-" + id, "N" + id, new Vector3(0, upY + 0.55f, 0));
        }

        void BuildSpillFx()
        {
            var go = new GameObject("SpillFx");
            go.transform.SetParent(transform, false);
            go.transform.localPosition = new Vector3(0, BottleAgent.Height + 0.01f, 0);
            spillFx = go.AddComponent<ParticleSystem>();
            spillFx.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear); // must stop before changing duration
            var main = spillFx.main;
            main.duration = 1f;
            main.loop = true;
            main.playOnAwake = false;
            main.startLifetime = 1.2f;
            main.startSpeed = 0.6f;
            main.startSize = 0.012f;
            main.gravityModifier = 1f;
            main.maxParticles = 200;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.startColor = new ParticleSystem.MinMaxGradient(Palette.Liquid);
            var emission = spillFx.emission;
            emission.enabled = false;               // we emit bursts manually with Emit()
            var shape = spillFx.shape;
            shape.shapeType = ParticleSystemShapeType.Cone;
            shape.angle = 35f;
            shape.radius = 0.01f;
            go.transform.localRotation = Quaternion.Euler(-90f, 0f, 0f); // cone points up, gravity brings drops down
            var pr = go.GetComponent<ParticleSystemRenderer>();
            pr.sharedMaterial = Shapes.Mat(Palette.Liquid, 0f, 0.8f, null);
            spillFx.Play();
        }

        /// <summary>
        /// Called every frame by LineVisualizer.
        /// filling = a fill phase is running; fill01 = liquid level 0..1; offsetMm = bottle offset; spill = nozzle missed the neck.
        /// </summary>
        public void Apply(bool filling, float fill01, float offsetMm, bool spill, float dt)
        {
            // 1) position: dive down quickly, then rise with the liquid ("bottom-up" filling)
            float targetY = filling ? Mathf.Lerp(downY, downY + 0.20f, fill01) : upY;
            currentY = Mathf.MoveTowards(currentY, targetY, dt * (filling ? 1.5f : 0.8f));
            rod.localPosition = new Vector3(0, currentY, 0);

            // 2) collar colour = alignment status
            int level = spill ? 3 : (Mathf.Abs(offsetMm) > warnMm ? 2 : 1);
            if (level != lastLevel)
            {
                lastLevel = level;
                Shapes.Tint(collar, mpb, level == 1 ? Palette.Ok : level == 2 ? Palette.Warn : Palette.Bad);
            }

            // 3) spill burst when a spill starts
            if (spill && !lastSpill && spillFx != null) spillFx.Emit(60);
            lastSpill = spill;
        }

        /// <summary>Moves the spill effect over the (offset) bottle so drops fall next to the neck.</summary>
        public void SetSpillWorldX(float x)
        {
            if (spillFx == null) return;
            var p = spillFx.transform.position;
            spillFx.transform.position = new Vector3(x, p.y, p.z);
        }
    }
}
