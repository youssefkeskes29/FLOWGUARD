// LineVisualizer.cs
// Turns the current LineState (from the simulation OR the live line) into motion:
//   bottles sliding in (INDEXING), nozzles diving and filling (FILL_FAST / FILL_SLOW),
//   bottles leaving (RELEASING) to the capper and the outfeed, stoppers, pump, IBC level,
//   stack light colour, moving conveyor chain.
// It only READS TwinController.Current, so the same visuals work in STANDALONE and SHADOW.
// All references are filled in by FlowGuardBootstrap.
using System.Collections.Generic;
using UnityEngine;

namespace FlowGuard
{
    public class LineVisualizer : MonoBehaviour
    {
        [Header("Filled by FlowGuardBootstrap")]
        public NozzleController[] nozzles;
        public List<BottleAgent> pool = new List<BottleAgent>();
        public List<BottleAgent> queueBottles = new List<BottleAgent>();
        public StopperController inputStopper, middleStopper, outputStopper;
        public IbcTank ibc;
        public Transform pumpRotor, capperHead, capperDiscL, capperDiscR;
        public Renderer lampGreen, lampAmber, lampRed;
        public List<Transform> chainSlats = new List<Transform>();
        public AssetTag fillerTag;

        [Header("Layout (metres, world X along the conveyor)")]
        public float conveyorY = 0.85f;
        public float exitStopX = 0.25f;
        public float pitch = 0.0725f;
        public float bottleDia = 0.072f;
        public float queueFrontX = -0.30f;
        public float capperX = 1.6f;
        public float outfeedEndX = 3.6f;
        public float conveyorStartX = -3.2f;
        public float conveyorSpeed = 0.35f;   // m/s visual speed (not a measured value)

        TwinController ctrl;
        readonly List<BottleAgent> batch = new List<BottleAgent>();
        readonly List<BottleAgent> outfeed = new List<BottleAgent>();
        readonly Dictionary<BottleAgent, float> outX = new Dictionary<BottleAgent, float>();
        string lastPhase = "";
        float phaseStart;
        MaterialPropertyBlock mpb;
        string lastLamp = "";

        public float SlotX(int k) { return exitStopX - (k - 0.5f) * pitch; }        // nozzle k axis (k = 1 next to the exit stopper)
        public float QueueX(int j) { return queueFrontX - j * bottleDia; }         // j = 0 is the front of the queue

        void Start()
        {
            ctrl = TwinController.Instance;
            mpb = new MaterialPropertyBlock();
            for (int j = 0; j < queueBottles.Count; j++)
            {
                queueBottles[j].transform.position = new Vector3(QueueX(j), conveyorY, 0f);
                queueBottles[j].Show(true);
            }
            foreach (var b in pool) b.Show(false);
        }

        static float NominalDur(string phase)
        {
            switch (phase)
            {
                case "INDEXING": return 4f;
                case "FILL_FAST": return 5.8f;
                case "FILL_SLOW": return 6.2f;
                case "RELEASING": return 2f;
                default: return 9999f;
            }
        }

        void Update()
        {
            if (ctrl == null) ctrl = TwinController.Instance;
            if (ctrl == null || ctrl.Current == null || nozzles == null) return;
            var s = ctrl.Current;
            float dt = Time.deltaTime;
            string phase = string.IsNullOrEmpty(s.phase) ? "LOADING" : s.phase;
            bool running = s.state == "RUNNING";
            float simSpeed = (ctrl.runMode == RunMode.Standalone && ctrl.sim != null) ? Mathf.Max(ctrl.sim.speed, 0.0001f) : Mathf.Max(ctrl.ShadowSpeed, 0.0001f);
            if (ctrl.sim != null && ctrl.sim.Engine.Paused && ctrl.runMode == RunMode.Standalone) simSpeed = 0f;

            // phase changes
            if (phase != lastPhase)
            {
                OnPhaseEnter(phase, lastPhase);
                lastPhase = phase;
                phaseStart = Time.time;
            }
            float frac = s.phaseFrac >= 0f ? s.phaseFrac : Mathf.Clamp01((Time.time - phaseStart) / NominalDur(phase));

            // batch bottles
            float exag = ctrl.offsetExaggeration * 0.001f;
            for (int i = 0; i < batch.Count; i++)
            {
                var b = batch[i];
                int k = b.slot;
                NozzleDto n = (s.nozzles != null && k - 1 < s.nozzles.Length) ? s.nozzles[k - 1] : null;
                float off = n != null ? n.offsetMm : 0f;
                float slot = SlotX(k) + off * exag;
                // last cycle of the IBC: no bottle loaded under a nozzle switched OFF -> the slot stays empty
                bool notLoaded = n != null && !n.bottle && !n.on;
                b.Show(!notLoaded);
                if (notLoaded) continue;
                bool held = n != null && !n.bottle;
                // held: the entry verrin clamps the bottle one pitch before its slot and keeps it there
                if (held) slot = SlotX(k) - pitch;
                float x;
                if (phase == "INDEXING") x = Mathf.Lerp(QueueX(k - 1), slot, Mathf.SmoothStep(0f, 1f, frac));
                else if (phase == "RELEASING") x = held ? slot : slot + frac * 0.5f;
                else x = slot;
                // FlowGuard: bottle 6 was missing at the sync sensor and is now let in -> slide it into its slot
                if (!held && b.heldBack && phase == "INDEXING")
                {
                    x = Mathf.MoveTowards(b.transform.position.x, slot, 0.12f * Mathf.Max(1f, Mathf.Min(simSpeed, 20f)) * dt);
                    b.transform.position = new Vector3(x, conveyorY, 0f);
                    if (Mathf.Abs(x - slot) > 0.001f) continue;
                    b.heldBack = false; b.SetRing(0); continue;
                }
                b.transform.position = new Vector3(x, conveyorY, 0f);
                b.heldBack = held;
                if (held) { b.SetRing(3); continue; }
                if (n != null)
                {
                    bool filling = phase == "FILL_FAST" || phase == "FILL_SLOW" || phase == "RELEASING";
                    if (filling) b.SetFill(n.fillPct / 100f);
                    if (n.spill) b.SetSpilled(true);
                    b.SetRing(phase == "INDEXING" ? 0 : (n.spill ? 3 : (Mathf.Abs(n.offsetMm) > 3.5f ? 2 : 1)));
                }
            }

            // nozzles
            bool fillPhase = phase == "FILL_FAST" || phase == "FILL_SLOW";
            for (int i = 0; i < nozzles.Length; i++)
            {
                NozzleDto n = (s.nozzles != null && i < s.nozzles.Length) ? s.nozzles[i] : null;
                if (n == null) { nozzles[i].Apply(false, 0f, 0f, false, dt); continue; }
                nozzles[i].Apply(fillPhase, n.fillPct / 100f, n.offsetMm, n.spill && fillPhase, dt * Mathf.Max(1f, Mathf.Min(simSpeed, 20f)));
                nozzles[i].SetSpillWorldX(SlotX(i + 1) + n.offsetMm * exag);
            }

            // outfeed bottles move to the capper and away
            float v = conveyorSpeed * Mathf.Min(simSpeed, 20f) * (s.state == "STOPPED" && s.stopReason == "JAM" ? 0f : 1f);
            for (int i = outfeed.Count - 1; i >= 0; i--)
            {
                var b = outfeed[i];
                float x = outX[b] + v * dt;
                outX[b] = x;
                b.transform.position = new Vector3(x, conveyorY, 0f);
                if (!b.capped && x > capperX) b.SetCapped(true);
                if (x > outfeedEndX) Recycle(b);
            }

            // queue (operator loading): empty while starving
            bool starving = s.stopReason == "NO_BOTTLES";
            for (int j = 0; j < queueBottles.Count; j++) queueBottles[j].Show(!starving || j > 5);

            // stoppers, pump, capper, chain, lamp, IBC
            if (s.stoppers != null)
            {
                bool low = s.airBar > 0.01f && s.airBar < 5.5f;
                if (inputStopper != null) inputStopper.Apply(s.stoppers.input, low, dt);
                if (middleStopper != null) middleStopper.Apply(s.stoppers.middle, low, dt);
                if (outputStopper != null) outputStopper.Apply(s.stoppers.output, low, dt);
            }
            if (pumpRotor != null)
            {
                float rpm = phase == "FILL_FAST" ? s.pumpSpeed * 24f : phase == "FILL_SLOW" ? s.pumpSlowSpeed * 24f : 0f;
                pumpRotor.Rotate(0f, rpm * dt * Mathf.Min(simSpeed, 3f), 0f, Space.Self);
            }
            if (capperHead != null)
            {
                bool capping = running && HmiStartStop.CappingOn;   // CAPPING STOP on the HMI
                float bob = capping ? Mathf.Abs(Mathf.Sin(Time.time * 2.5f)) * 0.05f : 0f;
                capperHead.localPosition = new Vector3(capperHead.localPosition.x, 0.42f - bob, capperHead.localPosition.z);
                if (capperDiscL != null) capperDiscL.Rotate(0f, (capping ? 400f : 0f) * dt, 0f, Space.Self);
                if (capperDiscR != null) capperDiscR.Rotate(0f, (capping ? -400f : 0f) * dt, 0f, Space.Self);
            }
            bool chainMoves = running && (phase == "INDEXING" || phase == "RELEASING");
            if (chainMoves || (outfeed.Count > 0 && running))
            {
                float span = 3.6f - conveyorStartX;
                foreach (var slat in chainSlats)
                {
                    var p = slat.position;
                    float nx = p.x + conveyorSpeed * Mathf.Min(simSpeed, 20f) * dt * 0.5f;
                    if (nx > 3.6f) nx -= span;
                    slat.position = new Vector3(nx, p.y, p.z);
                }
            }
            if (ibc != null && s.ibc != null) ibc.Apply(s.ibc.levelPct, s.ibc.litres, s.ibc.minutesToEmpty);
            UpdateLamp(s.state);
            // label text only when it changes (no string building every frame)
            if (fillerTag != null && (s.state != tagState || s.stopReason != tagReason || phase != tagPhase))
            {
                tagState = s.state; tagReason = s.stopReason; tagPhase = phase;
                fillerTag.liveText = (s.state ?? "?") + (string.IsNullOrEmpty(s.stopReason) ? "" : " (" + s.stopReason + ")") + "  " + phase;
            }
        }

        string tagState = "", tagReason = "", tagPhase = "";

        void OnPhaseEnter(string phase, string previous)
        {
            // filled batch leaves the filler -> outfeed
            if (previous == "RELEASING" && batch.Count > 0)
            {
                foreach (var b in batch)
                {
                    // the held bottle is released with the next row: hide it, the next row's bottle 1 replaces it
                    if (b.heldBack) { b.heldBack = false; b.role = BottleAgent.Role.Hidden; b.ResetLook(); b.Show(false); continue; }
                    // last cycle: slot never loaded (hidden) -> back to the pool
                    if (!b.gameObject.activeSelf) { b.role = BottleAgent.Role.Hidden; b.ResetLook(); continue; }
                    b.role = BottleAgent.Role.Outfeed;
                    b.SetRing(0);
                    outfeed.Add(b);
                    outX[b] = b.transform.position.x;
                }
                batch.Clear();
            }
            if (phase == "INDEXING")
            {
                // a batch still here was interrupted (fault injected mid-cycle): remove it
                if (batch.Count > 0) { foreach (var b in batch) Recycle(b); batch.Clear(); }
                SpawnBatch();
            }
            else if ((phase == "FILL_FAST" || phase == "FILL_SLOW" || phase == "RELEASING") && batch.Count == 0)
            {
                SpawnBatch(); // joined in the middle of a cycle (e.g. SHADOW mode just connected)
            }
        }

        void SpawnBatch()
        {
            for (int k = 1; k <= 6; k++)
            {
                var b = Take();
                if (b == null) return;
                b.role = BottleAgent.Role.Batch;
                b.slot = k;
                b.ResetLook();
                b.transform.position = new Vector3(QueueX(k - 1), conveyorY, 0f);
                b.Show(true);
                batch.Add(b);
            }
        }

        BottleAgent Take()
        {
            foreach (var b in pool) if (b.role == BottleAgent.Role.Hidden) return b;
            // pool exhausted: recycle the oldest outfeed bottle
            if (outfeed.Count > 0) { var old = outfeed[0]; Recycle(old); return old; }
            return null;
        }

        void Recycle(BottleAgent b)
        {
            outfeed.Remove(b);
            outX.Remove(b);
            b.role = BottleAgent.Role.Hidden;
            b.ResetLook();
            b.Show(false);
        }

        void UpdateLamp(string state)
        {
            if (state == lastLamp || lampGreen == null) return;
            lastLamp = state;
            bool g = state == "RUNNING";
            bool a = state == "IDLE" || state == "CHANGEOVER" || state == "CLEANING";
            bool r = state == "STOPPED" || state == "FAULT";
            Shapes.Tint(lampGreen, mpb, g ? Palette.Ok : Palette.Black);
            Shapes.Tint(lampAmber, mpb, a ? Palette.Warn : Palette.Black);
            Shapes.Tint(lampRed, mpb, r ? Palette.Bad : Palette.Black);
        }
    }
}
