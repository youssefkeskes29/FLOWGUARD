// TwinController.cs
// The "switchboard" of the twin. Every visual script asks this component
// "what is the line doing right now?" (Current), without caring whether the answer
// comes from our own simulation (STANDALONE) or from the real line (SHADOW).
//
// It also:
//  - keeps the list of recent alerts for the HUD banner,
//  - forwards twin output (state, batches, alerts) to the dashboard
//    (WebSocket + window.parent.postMessage when running inside the dashboard iframe),
//  - handles "focus this asset" requests (camera presets).
using System;
using System.Collections.Generic;
using UnityEngine;

namespace FlowGuard
{
    public class TwinController : MonoBehaviour
    {
        public static TwinController Instance { get; private set; }

        [Tooltip("STANDALONE = own simulation. SHADOW = mirror the live line from ws://localhost:4000/ws.")]
        public RunMode runMode = RunMode.Standalone;
        [Tooltip("Publish the twin's own state/batches/alerts (src = twin) to the dashboard in STANDALONE mode.")]
        public bool publishTwinOutput = true;
        [Tooltip("Visual exaggeration of bottle offsets (mm are too small to see). Shown on the HUD.")]
        public float offsetExaggeration = 4f;

        public LineSimulation sim;
        public TwinBridge bridge;
        public CameraRig cameraRig;

        /// <summary>The state all visuals read. Never null after Start.</summary>
        public LineStateDto Current { get; private set; }
        /// <summary>Most recent alerts (newest first).</summary>
        public readonly List<AlertDto> RecentAlerts = new List<AlertDto>();
        public float LastAlertTime { get; private set; }
        public BatchDto LastBatch { get; private set; }
        public ShiftSummary LastShift { get; private set; }
        public float LastShadowMessageTime { get; private set; }
        /// <summary>Latest pod values in SHADOW mode (LineState has no air/vibration fields).</summary>
        public float liveAirBar = 6f, liveVibrationG = 0f;

        public event Action<string> RunModeChanged;

        LineStateDto shadowState;
        float nextPublish;

        void Awake()
        {
            Instance = this;
            LastShadowMessageTime = -999f;
            LastAlertTime = -999f;
        }

        void Start()
        {
            // the twin no longer sends its own simulated line as data: the dashboard line comes from the FlowGuard
            // demo or the prototype sensors; the twin's local baseline run is for comparison on screen only
            publishTwinOutput = false;
            if (sim == null) sim = FindFirstObjectByType<LineSimulation>();
            if (bridge == null) bridge = FindFirstObjectByType<TwinBridge>();
            if (cameraRig == null) cameraRig = FindFirstObjectByType<CameraRig>();
            if (sim != null)
            {
                sim.BatchCompleted += OnSimBatch;
                sim.AlertRaised += OnSimAlert;
                sim.ShiftEnded += delegate (ShiftSummary s) { LastShift = s; PostToHost("twinShift", "{\"shift\":" + s.shift + "}"); };
                Current = sim.Engine.State();
            }
            else Current = new LineStateDto();
            PostToHost("twinReady", "{\"runMode\":\"" + RunModeName + "\",\"mode\":\"" + (Current.mode ?? "") + "\"}");
        }

        public string RunModeName { get { return runMode == RunMode.Standalone ? "STANDALONE" : "SHADOW"; } }

        /// <summary>
        /// The real twin is linked to the FlowGuard line only:
        ///   FlowGuard + dashboard sending   -> SHADOW: mirror the dashboard's line (FlowGuard demo, later the prototype sensors)
        ///   baseline (or no dashboard)     -> STANDALONE: local simulation, for comparison only, never sent as line data
        /// </summary>
        public bool Linked { get { return runMode == RunMode.Shadow; } }
        float nextBeat;

        void LateUpdate()
        {
            bool fresh = bridge != null && bridge.Connected && Time.unscaledTime - LastShadowMessageTime < 3f;
            bool wantLink = fresh && sim != null && sim.Engine.Mode == "TO_BE";   //  linked to the dashboard in FlowGuard only; baseline is always the local simulation
            SetRunMode(wantLink ? RunMode.Shadow : RunMode.Standalone);
            if (bridge != null && bridge.Connected && Time.unscaledTime >= nextBeat)
            {
                nextBeat = Time.unscaledTime + 2f;
                bridge.SendAlways(Topics.TwinHeartbeat, "{\"ts\":\"" + FgJson.NowIso() + "\",\"src\":\"twin\",\"mode\":\"" + (sim != null ? sim.Engine.Mode : "") +
                    "\",\"runMode\":\"" + RunModeName + "\"}");
            }
        }

        void Update()
        {
            if (runMode == RunMode.Standalone && sim != null)
            {
                Current = sim.Engine.State();
                // contract: LineState at 1 Hz
                if (publishTwinOutput && Time.unscaledTime >= nextPublish)
                {
                    nextPublish = Time.unscaledTime + 1f;
                    string json = FgJson.Restore(JsonUtility.ToJson(Current));
                    if (bridge != null) bridge.SendEnvelope(Topics.LineState, json);
                    PostToHost("twinState", json);
                }
            }
            else if (runMode == RunMode.Shadow && shadowState != null)
            {
                SmoothShadow(shadowState, Time.unscaledTime, Time.unscaledDeltaTime);
                Current = shadowState;
            }
        }

        /// <summary>Simulated seconds per real second for the visuals: own sim speed (STANDALONE) or the dashboard's speed (SHADOW).</summary>
        public float PlaySpeed
        {
            get
            {
                if (runMode == RunMode.Shadow) return ShadowSpeed;
                if (sim == null) return 1f;
                return sim.Engine.Paused ? 0f : sim.speed;
            }
        }

        //  SHADOW smoothing. The dashboard publishes flowguard/line/state at 1 Hz, so the raw snapshot made
        //  bottles, nozzles and fill levels jump once per second. Between snapshots we extrapolate the phase
        //  progress with the known phase durations and the dashboard's speed (read from its sim clock), never
        //  go backwards inside a phase, start a new phase from 0 and catch up quickly, and ease the continuous
        //  values (fill %, IBC level). The dashboard stays the source of truth for phase, state, counters,
        //  alerts and IBC: only phaseFrac / fillPct / indexing sensor timing are filled in between snapshots.
        /// <summary>Speed of the dashboard line (1, 10, 60 x), measured from its clock (ts) between snapshots.</summary>
        public float ShadowSpeed { get; private set; } = 1f;
        static readonly string[] PhaseNames = { "INDEXING", "FILL_FAST", "FILL_SLOW", "RELEASING" };
        static readonly float[] KnownSpeeds = { 1f, 10f, 60f };
        readonly float[] learnedRate = new float[4];   // measured phaseFrac per real second, 0 = not learned yet
        readonly float[] fillScale = { 1f, 1f, 1f, 1f, 1f, 1f };
        float snapTime = -999f, snapFrac = -1f, ibcRawPct, ibcRawL, ibcPct, ibcL, lastFrameTime = -1f;
        string snapPhase, snapRecipe, dispPhase;
        bool snapRunning;
        float dispFrac;
        double lastSimTs = double.NaN; float lastSimTsArrival;

        /// <summary>The twin asked the dashboard for a new speed: use it at once (the clock confirms it later).</summary>
        public void HintShadowSpeed(float v) { if (v > 0f) { ShadowSpeed = v; Array.Clear(learnedRate, 0, 4); } }

        static int PhaseIndex(string ph) { return Array.IndexOf(PhaseNames, ph); }

        /// <summary>Nominal phase durations of the dashboard engine (index 4 s, fill 12 s x volume/650 split fast/slow, release 2 s).</summary>
        static float PhaseDur(int i, LineStateDto s)
        {
            if (i == 0) return 4f;
            if (i == 3) return 2f;
            float ml = s.bottleMl > 1f ? s.bottleMl : (float)Recipes.Ml(s.recipe ?? "650 ML");
            float fillS = Mathf.Max(2f, 12f * ml / 650f);
            float slow = s.fillSlowPct > 0f ? s.fillSlowPct : 70f, pump = s.pumpSpeed > 0f ? s.pumpSpeed : 30f, pslow = s.pumpSlowSpeed > 0f ? s.pumpSlowSpeed : 12f;
            float a = slow / pump, b = (100f - slow) / pslow;
            float fast = a + b > 0f ? a / (a + b) : 0.5f;
            return Mathf.Max(0.2f, fillS * (i == 1 ? fast : 1f - fast));
        }

        /// <summary>Fill fraction of a nozzle at a point of the cycle (same formula as the dashboard engine).</summary>
        static float FillModel(int i, float f, float slowPct)
        {
            float sp = (slowPct > 0f ? slowPct : 70f) / 100f;
            return i == 1 ? f * sp : i == 2 ? sp + f * (1f - sp) : i == 3 ? 1f : 0f;
        }

        float Rate(int i, LineStateDto s)
        {
            if (i < 0) return 0f;
            float nominal = ShadowSpeed / PhaseDur(i, s);
            float l = learnedRate[i];
            return l > 0f ? Mathf.Clamp(l, nominal * 0.5f, nominal * 2f) : nominal;
        }

        /// <summary>A new snapshot arrived: remember its raw values, measure the dashboard speed and the phase rates.</summary>
        void OnSnapshot(LineStateDto s, float now)
        {
            // dashboard speed from its simulated clock: sim seconds per real second
            DateTime dtTs;
            if (!string.IsNullOrEmpty(s.ts) && DateTime.TryParse(s.ts, System.Globalization.CultureInfo.InvariantCulture,
                    System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal, out dtTs))
            {
                double simT = dtTs.Ticks / 1e7;
                float dReal = now - lastSimTsArrival;
                if (!double.IsNaN(lastSimTs) && dReal > 0.3f && dReal < 5f)
                {
                    float obs = (float)((simT - lastSimTs) / dReal);
                    if (obs > 0.05f)
                    {
                        foreach (var k in KnownSpeeds) if (Mathf.Abs(obs - k) <= 0.3f * k) { obs = k; break; }
                        if (Mathf.Abs(obs - ShadowSpeed) > 0.25f * ShadowSpeed) Array.Clear(learnedRate, 0, 4);
                        ShadowSpeed = obs;
                    }
                }
                lastSimTs = simT; lastSimTsArrival = now;
            }

            string ph = string.IsNullOrEmpty(s.phase) ? "LOADING" : s.phase;
            bool running = s.state == "RUNNING";
            int pi = PhaseIndex(ph);
            if (s.recipe != snapRecipe) Array.Clear(learnedRate, 0, 4);
            float dt = now - snapTime;
            // learn the real phase rate (the Products page may use other cycle times than the nominal ones)
            if (pi >= 0 && running && snapRunning && ph == snapPhase && s.recipe == snapRecipe && dt > 0.4f && dt < 2.5f
                && s.phaseFrac > snapFrac && snapFrac > 0f && s.phaseFrac < 1f)
            {
                float obs = (s.phaseFrac - snapFrac) / dt;
                learnedRate[pi] = learnedRate[pi] > 0f ? Mathf.Lerp(learnedRate[pi], obs, 0.4f) : obs;
            }

            bool fresh = dispPhase == null || dt > 3f;
            if (fresh) { dispPhase = ph; dispFrac = Mathf.Clamp01(s.phaseFrac); }
            else if (ph != dispPhase) { dispPhase = ph; dispFrac = 0f; }                       // new phase: start from its beginning, catch up fast
            else if (s.phaseFrac < dispFrac - 0.5f) dispFrac = Mathf.Clamp01(s.phaseFrac);   // same phase name, next cycle (high speed)

            // per-nozzle fill scale (an under-filled row keeps its lower level, a nozzle OFF stays empty)
            float model = FillModel(pi, s.phaseFrac, s.fillSlowPct);
            if (pi == 0) for (int i = 0; i < fillScale.Length; i++) fillScale[i] = 1f;
            if (s.nozzles != null)
                for (int i = 0; i < s.nozzles.Length && i < fillScale.Length; i++)
                {
                    var n = s.nozzles[i];
                    if (n == null) continue;
                    if (!n.on || !running) fillScale[i] = 0f;
                    else if (model > 0.1f) fillScale[i] = Mathf.Clamp(n.fillPct / (100f * model), 0f, 1.2f);
                    else if (fillScale[i] <= 0f) fillScale[i] = 1f;
                }

            if (s.ibc != null)
            {
                ibcRawPct = s.ibc.levelPct; ibcRawL = s.ibc.litres;
                if (fresh) { ibcPct = ibcRawPct; ibcL = ibcRawL; }
            }
            snapTime = now; snapFrac = s.phaseFrac; snapPhase = ph; snapRecipe = s.recipe; snapRunning = running;
            lastFrameTime = -1f;
        }

        /// <summary>Each frame: fill the snapshot in between with extrapolated, eased values (no allocation).</summary>
        void SmoothShadow(LineStateDto s, float now, float dt)
        {
            if (lastFrameTime == now) return;
            lastFrameTime = now;
            if (s.ibc != null && snapTime > 0f)
            {
                float a = 1f - Mathf.Exp(-dt / 0.6f);
                ibcPct = Mathf.Lerp(ibcPct, ibcRawPct, a);   // a new IBC fills up over ~2 s instead of popping
                ibcL = Mathf.Lerp(ibcL, ibcRawL, a);
                s.ibc.levelPct = ibcPct; s.ibc.litres = ibcL;
            }
            if (snapFrac < 0f || dispPhase == null) return;   // prototype (src pod): no phase progress, LineVisualizer runs its own timer
            int pi = PhaseIndex(dispPhase);
            bool running = s.state == "RUNNING";
            float rate = running ? Rate(pi, s) : 0f;
            float target = Mathf.Min(1f, snapFrac + (now - snapTime) * rate);
            float next = dispFrac + rate * dt;
            float err = target - next;
            next += err * (1f - Mathf.Exp(-dt / (err > 0f ? 0.25f : 0.5f)));   // catch up fast, slow down gently
            dispFrac = Mathf.Clamp01(Mathf.Max(dispFrac, next));                // never backwards inside a phase
            s.phaseFrac = dispFrac;

            if (s.nozzles == null || pi < 0) return;
            float model = FillModel(pi, dispFrac, s.fillSlowPct) * 100f;
            for (int i = 0; i < s.nozzles.Length && i < fillScale.Length; i++)
                if (s.nozzles[i] != null) s.nozzles[i].fillPct = model * fillScale[i];

            // photo-cells and exit verrin follow the bottles while indexing (same rule as the dashboard engine)
            if (pi == 0 && running && s.sensors != null)
            {
                int rowMax = 0;
                for (int i = 0; i < s.nozzles.Length; i++) if (s.nozzles[i] != null && s.nozzles[i].bottle) rowMax++;
                float f7 = dispFrac * 7f;
                int cnt = Mathf.Min(rowMax, Mathf.FloorToInt(f7));
                s.sensors.entryCount = cnt;
                s.sensors.entry = cnt < rowMax && (f7 - Mathf.Floor(f7)) < 0.6f;
                s.sensors.exit = dispFrac >= 0.8f;
                if (s.stoppers != null) s.stoppers.output = cnt >= 1;
            }
            else if (pi == 3 && running && s.sensors != null) s.sensors.exit = dispFrac < 0.5f;
        }

        // run mode
        public void SetRunMode(RunMode m)
        {
            if (runMode == m) return;
            runMode = m;
            if (m == RunMode.Shadow && shadowState == null) shadowState = Current; // keep the picture until live data arrives
            if (RunModeChanged != null) RunModeChanged(RunModeName);
            PostToHost("twinRunMode", "{\"runMode\":\"" + RunModeName + "\"}");
        }

        public void SetRunMode(string name)
        {
            if (string.IsNullOrEmpty(name)) return;
            SetRunMode(name.ToUpperInvariant().StartsWith("SHADOW") ? RunMode.Shadow : RunMode.Standalone);
        }

        // inputs from the live line
        /// <summary>Called by TwinBridge for flowguard/line/state messages.</summary>
        public void OnLiveState(LineStateDto s)
        {
            if (s == null || s.src == "twin") return; // never mirror ourselves
            LastShadowMessageTime = Time.unscaledTime;
            if (s.nozzles == null) s.nozzles = new NozzleDto[0];
            if (s.ibc == null) s.ibc = new IbcDto();
            if (s.kpi == null) s.kpi = new KpiDto();
            if (s.counters == null) s.counters = new CountersDto();
            if (s.scenario == null) s.scenario = new ScenarioDto();
            if (s.bottle6 == null) s.bottle6 = new Bottle6Dto();
            if (s.stoppers == null) s.stoppers = new StoppersDto();
            // the dashboard's FlowGuard demo sends the phase progress; the prototype (src pod) does not -> own timer
            if (s.src != "sim") s.phaseFrac = -1f;
            if (s.sensors == null) s.sensors = new SensorsDto { syncFitted = true, sync = true };
            if (s.airBar <= 0f) s.airBar = liveAirBar;
            if (s.vibrationG <= 0f) s.vibrationG = liveVibrationG;
            OnSnapshot(s, Time.unscaledTime);
            shadowState = s;
        }

        public void OnLiveAlert(AlertDto a)
        {
            if (a == null || a.src == "twin") return;
            if (runMode == RunMode.Shadow) AddAlert(a);
        }

        public void OnLiveBatch(BatchDto b)
        {
            if (b == null || b.src == "twin") return;
            if (runMode == RunMode.Shadow) LastBatch = b;
        }

        // outputs of our own simulation
        void OnSimBatch(BatchDto b)
        {
            LastBatch = b;
            if (!publishTwinOutput) return;
            string json = JsonUtility.ToJson(b);
            if (bridge != null) bridge.SendEnvelope(Topics.BatchComplete, json);
            PostToHost("twinBatch", json);
        }

        void OnSimAlert(AlertDto a)
        {
            AddAlert(a);
            if (!publishTwinOutput) return;
            string json = JsonUtility.ToJson(a);
            if (bridge != null) bridge.SendEnvelope(Topics.Alert, json);
            PostToHost("twinAlert", json);
        }

        void AddAlert(AlertDto a)
        {
            RecentAlerts.Insert(0, a);
            if (RecentAlerts.Count > 20) RecentAlerts.RemoveAt(RecentAlerts.Count - 1);
            LastAlertTime = Time.unscaledTime;
        }

        // focus
        /// <summary>Move the camera to an asset: "nozzle-6", "ibc", "pump", "pneumatics", "conveyor", "capper", "filler", "overview".</summary>
        public void FocusAsset(string asset)
        {
            if (cameraRig != null) cameraRig.Focus(asset);
        }

        /// <summary>Called when the user clicks an asset in 3D: tell the dashboard.</summary>
        public void NotifyAssetClicked(string asset)
        {
            PostToHost("assetClicked", "{\"asset\":\"" + FgJson.Escape(asset) + "\"}");
        }

        /// <summary>window.parent.postMessage({type, payload}) when embedded in the dashboard (WebGL only).</summary>
        public void PostToHost(string type, string payloadJson)
        {
            if (bridge != null) bridge.PostToParent("{\"type\":\"" + type + "\",\"payload\":" + (string.IsNullOrEmpty(payloadJson) ? "{}" : payloadJson) + "}");
        }
    }
}
