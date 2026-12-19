// LineSimulation.cs
// The "brain" of the twin: a deterministic simulation of the filling line.
//
//  * FlowGuardEngine  = pure C# (no Unity), so it can run thousands of shifts quickly
//                       (ExperimentRunner uses it directly). It is a line-by-line port of
//                       web-preview/engine.js: same parameters, same random stream, same rules.
//  * LineSimulation   = the Unity component that advances the engine every frame
//                       (with a speed factor 1x / 10x / 60x) and publishes its output.
//
// Every number below is explained and tagged (measured / hmi / site / assumption)
// in the model parameters. If you change a number here, change it in engine.js too.
using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;

namespace FlowGuard
{
    /// <summary>Parameters that differ between Baseline (today) and FlowGuard (with FlowGuard).</summary>
    [Serializable]
    public class ModeParams
    {
        public double setupS, alarmRate, alarmS, jamRate, jamMeanS, starveRate, starveMeanS, cleanS, ibcDryS, ibcChangeS, realignS;
        public int spillsToReact = 3;
        public bool centreAtSetup, camera, levelSensor, conditionMonitoring;
        // FlowGuard hardware  bottle-6 detection sensor (alarm only, never blocks the machine) + IBC level sensor.
        // The transfer pump exists in both modes.
        public bool syncSensor, transferPump;
        public double alignWarnMm = 3.5; public int alignWindow = 5; public int reactBatches = 2; public double ibcWarnPct = 10;   //  IBC low warning at 10 %

        public ModeParams Clone() { return (ModeParams)MemberwiseClone(); }

        public static ModeParams AsIs()
        {
            var m = new ModeParams();
            // jamRate 0: operators report no bottle jams on this line (site data, 2026-11)
            m.setupS = 2400; m.alarmRate = 10; m.alarmS = 12; m.jamRate = 0; m.jamMeanS = 132;
            m.starveRate = 4; m.starveMeanS = 180; m.cleanS = 900;   // spill cleaning 15 min (site): nobody is alerted, the product spreads
            m.ibcDryS = 240; m.ibcChangeS = 90;
            m.realignS = 600; m.transferPump = true; m.spillsToReact = 3; m.centreAtSetup = false; m.camera = false; m.levelSensor = false; m.conditionMonitoring = false;
            return m;
        }

        /// <summary>FlowGuard = baseline + only the two added sensors: bottle-6 sensor and IBC level sensor.
        /// Everything else (including the existing transfer pump) is kept equal so the gain comes only from them.
        ///  FlowGuard never controls the machine. The entry verrin can still hold bottle 6 back; the sensor only raises
        /// the alarm, the operator stops the machine by hand before the fill (no spill).</summary>
        public static ModeParams ToBe()
        {
            var m = AsIs();
            m.syncSensor = true;      // bottle 6 not detected in time -> BOTTLE6_MISSING alarm, operator stop
            m.levelSensor = true;     // IBC level known -> warned before it runs dry
            m.ibcDryS = 0;            // the tank is changed before the pump sucks air
            return m;
        }
    }

    /// <summary>All model parameters. Defaults = values of web-preview/engine.js defaultParams().</summary>
    [Serializable]
    public class SimParams
    {
        public uint seed = 20261130;
        public double shiftS = 8 * 3600;           // assumption
        public double daysPerMonth = 22;           // assumption
        public string recipe = "STANDARD 650 ML";
        public int nozzles = 6;                    // measured
        public double bottleNominalMl = 650;       // measured (label)
        public double[] setpoints = { 610, 603, 610, 600, 602, 605 }; // hmi
        public double volSdMl = 2.0;               // assumption
        public double bottleDiameterMm = 72.0;     // assumption (to measure)
        public double nozzlePitchMm = 72.5;        // assumption (to measure)
        public double neckTolMm = 5.0;             // assumption
        public double offsetNoiseSdMm = 0.8;       // assumption
        public double driftRateMmPerMin = 0.04;    // assumption
        public double driftMaxMm = 1.2;            // assumption
        public double driftRatePerRunH = 0.38;     // assumption (calibrated)
        public double indexS = 4.0, releaseS = 2.0, indexNoiseSdS = 0.4, fillS = 12.0; // measured (18 s cycle)
        public double pumpSpeed = 30, pumpSlowSpeed = 12, fillSlowPct = 70;              // hmi
        public double idealCycleS = 18.0;
        public double ibcCapacityL = 1000, ibcStartL = 1000;                              // measured
        public double pumpW = 750, conveyorW = 180, baseW = 150;                          // assumption
        // faults (assumption)
        public double airDropS = 900, airFixS = 180, airAlarmMult = 5, airNoiseMult = 1.8;
        public double vibS = 1200, vibJamMult = 4, vibCheckS = 300;
        // bottle 6 misalignment: when the input verrin closes behind the row it shoves bottle 6 towards
        // the exit, so its neck misses the nozzle and spills (site data: "generally the 6th bottle").
        // Magnitudes and probability are assumptions until measured on site.
        // pushProb = chance per batch that the entry verrin holds bottle 6 back. Same value as the dashboard: derived from
        // the site data / reference figure of 6 spilled bottles a day (6 / ~1500 batches per shift). Use the scenario button to show it.
        public double pushProb = 0.004, pushSdMm = 0.8;
        // No neck misalignment on this line: the bottles touch each other and the nozzles are fixed,
        // so the row always lands under the nozzles. The only bottle-6 problem is the entry verrin holding it back.
        public bool misalignment = false;
        // All times counted from the moment the entry verrin closes on a held bottle 6
        public double bottle6TolS = 0.3;     // FlowGuard: alarm this long after the verrin closes (assumption: sensor counts one by one, buzzer at the machine)
        public double fillWindowS = 1.1;     // the machine starts filling this long after the verrin closes (HMI down delay 0.6 s [hmi] + nozzle dive 0.5 s [assumption]); FlowGuard never changes it
        public double reactionS = 2.5;       // typical operator reaction between the alarm and pressing stop (assumption); random rows: 0.6 - 3.5 s
        public double opStopHoldS = 3.0;     // the stopped machine is shown as "operator stop" for this long before cleaning / restart (assumption)
        public double restartS = 20.0;       // operator places bottle 6 and restarts (assumption)
        public bool[] nozzleOn = { true, true, true, true, true, true };   // HMI: NOZZLE k ON/OFF
        // Last cycle of an IBC (FlowGuard: less than one full row left -> the operator switches the unused
        // nozzles OFF on the HMI FILLING SETTING page (one ON/OFF switch per nozzle and fills only
        // the bottles the product allows. Same rule as dashboard/backend/src/domain/ibc-plan.js.
        public double ibcDeadL = 3.0;          // assumption: product the transfer pump cannot pick up
        public double lastCycleSetupS = 20.0;  // assumption: operator switches the nozzles OFF on the HMI
        public int finalAlertRows = 3;         // assumption: IBC_LAST_CYCLE is raised when at most this many full rows are left
        public double cleanScenarioS = 60.0;   // assumption: planned "Cleaning stop" scenario / CLEANING inject (not a spill cleaning)
        // Product temperature (FlowGuard probe in the IBC, on the level sensor board): measured and shown only, no range, no alert.
        public double ambientC = 22.0, tempTauS = 4 * 3600;   // assumptions until measured
        public ModeParams asIs = ModeParams.AsIs();
        public ModeParams toBe = ModeParams.ToBe();

        public SimParams Clone()
        {
            var c = (SimParams)MemberwiseClone();
            c.setpoints = (double[])setpoints.Clone();
            c.nozzleOn = (bool[])nozzleOn.Clone();
            c.asIs = asIs.Clone(); c.toBe = toBe.Clone();
            return c;
        }

        public ModeParams For(string mode) { return mode == "TO_BE" ? toBe : asIs; }
    }

    /// <summary>Result of one simulated shift (one row of the experiment CSV).</summary>
    public class ShiftSummary
    {
        public int shift; public string mode;
        public double plannedMin, runMin, availability, performance, quality, oee, bottles, spills, productLostL;
        public double downtimeMin, downtimeHPerMonth, energyWhPerBottle;
        public Dictionary<string, double> stopMin = new Dictionary<string, double>();
        public Dictionary<string, int> stopCount = new Dictionary<string, int>();
    }

    /// <summary>Pure simulation engine (no Unity calls). Port of web-preview/engine.js.</summary>
    public class FlowGuardEngine
    {
        static readonly string[] Phases = { "INDEXING", "FILL_FAST", "FILL_SLOW", "RELEASING" };
        static readonly HashSet<string> DowntimeReasons = new HashSet<string> { "OTHER", "JAM", "CLEANING", "SPILL", "IBC_CHANGE", "MAINTENANCE", "BOTTLE6_MISSING" };

        class StopItem { public string state, reason, tag; public double durS; }
        class Activity
        {
            public bool isCycle; public int phase; public double left, elapsed, total; public double[] durs;
            public string state, reason, tag;
        }
        class BatchRun
        {
            public int id; public double[] offsets, volumes; public List<int> spilled; public double cycleS; public int heldSlot;
            public bool syncBlocked, syncAlerted; public double syncIdx;   // FlowGuard: bottle 6 missing at the bottle-6 sensor (alarm + operator stop)
            public double bottleInS;   // bottle 6 is placed by the operator after the cleaning (visual timing)
            //  FlowGuard held row, seconds after the verrin closes (syncIdx): stop pressed, operator-stop shown until opEnd, cleaning until cleanEnd, restart until restartEnd
            public double stopAt, opEnd, cleanEnd, restartEnd, spillMl, cleaningS, reactionS; public bool stopLogged;
            public double dryF = 1.0;  // baseline: share of the dose the IBC could still deliver (< 1 = pump sucks air, under-filled bottles)
            public int rowN = 6; public bool lastCycle;   // FlowGuard last cycle: only rowN bottles in the row
            public double BottleInS { get { return bottleInS; } }
        }
        class Kpis
        {
            public double runS, energyWh, lostL, idealS; public int batches, good, spilled, inputB;
            public Dictionary<string, double> stopS = new Dictionary<string, double>();
            public Dictionary<string, int> stops = new Dictionary<string, int>();
        }

        public SimParams p;
        public string Mode { get; private set; }
        public bool Paused;
        /// <summary>Interactive twin: start running at once (no opening changeover after Reset / new shift).</summary>
        public bool SkipOpeningSetup;
        int forcePushCycles;
        public double T { get { return t; } }

        // per-process timer (what is running now, how long it has run, how long it lasts)
        public string ActivityName { get { return activity == null ? "" : activity.isCycle ? Phases[activity.phase] : activity.reason; } }
        public double ActivityElapsed { get { return activity == null ? 0 : activity.isCycle ? activity.durs[activity.phase] - activity.left : activity.total - activity.left; } }
        public double ActivityTotal { get { return activity == null ? 0 : activity.isCycle ? activity.durs[activity.phase] : activity.total; } }
        /// <summary>Durations (s) of the current cycle: index, fill fast, fill slow, release.</summary>
        public double[] CycleDurs { get { return activity != null && activity.isCycle ? activity.durs : lastDurs; } }
        public double CycleElapsed { get { return activity != null && activity.isCycle ? activity.elapsed : 0; } }
        double[] lastDurs = new double[4];
        public int ShiftNo { get { return shiftNo; } }
        public ShiftSummary LastShift { get; private set; }

        public event Action<BatchDto> BatchCompleted;
        public event Action<AlertDto> AlertRaised;
        public event Action<ShiftSummary> ShiftEnded;

        Mulberry32 rng, rngT;   // rngT: temperature only, so the line events stay the same as before
        double t, ibcL, mismatch, centreShift, tempC;
        int lastCycleN; bool lastCyclePlanned; int lastCycles;
        int earlyRows = -1, earlyB;   // FlowGuard early final-cycle alert: full rows left (-1 = none) and B_final
        //  scenario: "" = none
        string scenId = "", scenMode = ""; bool scenDone, scenArmed, scenSpilled; int scenBatchId, scenLastN;
        double scenReactionS = 2.5;                                        // BOTTLE6 = 2.5 s, BOTTLE6_INTIME = 0.5 s
        bool scenResSet, scenResInTime; double scenResSpillMl, scenResCleanS;   // FlowGuard result of the held row, known once the operator has stopped
        public string ScenarioId { get { return scenId; } }
        public double TempC { get { return tempC; } }
        int totalCounter, batchId, alertSeq, shiftNo, pendingRealignIn;
        bool driftActive; double driftRunS;
        bool airActive; double airElapsedS, airBar;
        double vibLeftS, vibG; bool vibAlerted;
        double cdAlarm, cdJam, cdStarve, cdDrift;
        readonly HashSet<string> alertsActive = new HashSet<string>();
        Kpis k;
        List<double> spillTimes = new List<double>();
        List<double[]> recentOffsets = new List<double[]>();
        List<StopItem> queue = new List<StopItem>();
        BatchRun batch;
        Activity activity;

        public FlowGuardEngine(SimParams parameters)
        {
            p = parameters ?? new SimParams();
            Mode = "AS_IS";
            Reset(p.seed, "AS_IS");
        }

        ModeParams Cfg { get { return p.For(Mode); } }

        public void Reset(uint seed, string mode)
        {
            rng = new Mulberry32(seed);
            rngT = new Mulberry32(seed ^ 0x51ed270bu);
            tempC = p.ambientC; lastCycleN = 0; lastCyclePlanned = false; lastCycles = 0; earlyRows = -1; earlyB = 0;
            ClearScenario();
            for (int i = 0; i < p.nozzleOn.Length; i++) p.nozzleOn[i] = true;
            if (mode == "AS_IS" || mode == "TO_BE") Mode = mode;
            Paused = false;
            totalCounter = 24329;   // hmi (service page 13:28)
            batchId = 0; alertSeq = 0; shiftNo = 0;
            ibcL = p.ibcStartL;
            mismatch = p.nozzlePitchMm - p.bottleDiameterMm;
            centreShift = 0;
            driftActive = false; driftRunS = 0;
            airActive = false; airElapsedS = 0; airBar = 6.0;
            vibLeftS = 0; vibG = 0.35; vibAlerted = false;
            cdAlarm = rng.Expo(3600 / Cfg.alarmRate);
            cdJam = rng.Expo(3600 / Math.Max(Cfg.jamRate, 1e-9));   // jamRate 0 = never
            forcePushCycles = 0;
            cdStarve = rng.Expo(3600 / Cfg.starveRate);
            cdDrift = rng.Expo(3600 / p.driftRatePerRunH);
            alertsActive.Clear();
            LastShift = null;
            StartShift();
        }

        void StartShift()
        {
            shiftNo++;
            t = 0;
            k = new Kpis();
            spillTimes = new List<double>();
            recentOffsets = new List<double[]>();
            pendingRealignIn = -1;
            queue = new List<StopItem>();
            batch = null; activity = null;
            if (SkipOpeningSetup) Realign();
            else PushStop("CHANGEOVER", "CHANGEOVER", Cfg.setupS, "setup");
            NextActivity();
        }

        void PushStop(string state, string reason, double durS, string tag)
        {
            if (durS > 0) queue.Add(new StopItem { state = state, reason = reason, durS = durS, tag = tag ?? "" });
        }

        /// <summary>SET_MODE: switch the line mode, reset the line and clear any scenario (contract section 2).</summary>
        public void SetMode(string mode)
        {
            if (mode != "AS_IS" && mode != "TO_BE") return;
            if (mode == Mode) return;
            Reset(p.seed, mode);   // Reset sets the mode and clears the scenario
        }

        void ClearScenario()
        {
            scenId = ""; scenMode = ""; scenDone = false; scenArmed = false; scenSpilled = false; scenBatchId = 0; scenLastN = 0;
            scenReactionS = 2.5; scenResSet = false; scenResInTime = false; scenResSpillMl = 0; scenResCleanS = 0;
        }

        /// <summary>STOP_SCENARIO: the scenario is cleared, the line goes on normally.</summary>
        public void StopScenario() { ClearScenario(); forcePushCycles = 0; }

        /// <summary>RUN_SCENARIO "IBC_END" | "BOTTLE6" | "BOTTLE6_INTIME": reset to the scenario start state and run it in the current mode.
        /// BOTTLE6_INTIME is Case 2 with a fast operator (stop 0.5 s after the alarm, before the fill starts).</summary>
        public void RunScenario(string id)
        {
            if (id != "IBC_END" && id != "BOTTLE6" && id != "BOTTLE6_INTIME") return;
            bool inTime = id == "BOTTLE6_INTIME";
            if (inTime) id = "BOTTLE6";
            Reset(p.seed, Mode);
            scenId = id; scenMode = Mode;
            if (id == "BOTTLE6") { scenArmed = true; scenReactionS = inTime ? 0.5 : 2.5; }   // first row normal, bottle 6 is held back on the next one
            else
            {
                // about 3 full rows + the short row of 3 bottles left (below 10 %)
                int n = Math.Max(2, p.nozzles);
                double ml = p.bottleNominalMl / 1000.0;
                ibcL = p.ibcDeadL + (3 * n + Math.Min(3, n - 1)) * ml + 0.4 * ml;
                lastCyclePlanned = false; lastCycleN = 0; earlyRows = -1; earlyB = 0;
            }
        }

        static readonly double[] StandardSetpoints = { 610, 603, 610, 600, 602, 605 };   // hmi

        /// <summary>Load a recipe from the HMI list (takes effect from the next cycle). Only STANDARD 650 ML
        /// is measured; other recipes: setpoints scaled from STANDARD, fill time proportional to the volume (assumption).</summary>
        public void SetRecipe(string name, double nominalMl)
        {
            p.recipe = name; p.bottleNominalMl = nominalMl;
            if (name == "STANDARD 650 ML") p.setpoints = (double[])StandardSetpoints.Clone();
            else { double s = nominalMl * 605.0 / 650.0; p.setpoints = new[] { s, s, s, s, s, s }; }
            p.fillS = 12.0 * nominalMl / 650.0;
            p.idealCycleS = p.indexS + p.fillS + p.releaseS;
        }

        double DriftMm() { return driftActive ? Math.Min(p.driftMaxMm, p.driftRateMmPerMin * driftRunS / 60.0) : 0.0; }

        /// <summary>Expected offset of bottle k (1..6) in mm. + = towards the exit stopper.</summary>
        public double OffsetMean(int k) { return (k - 1) * (mismatch + DriftMm()) - centreShift; }

        void Realign()
        {
            driftActive = false; driftRunS = 0;
            centreShift = Cfg.centreAtSetup ? 2.5 * mismatch : 0;
            spillTimes.Clear(); recentOffsets.Clear(); pendingRealignIn = -1;
            alertsActive.Remove("ALIGN_DRIFT");
        }

        void Alert(string severity, string code, string message, string asset, double value, double threshold)
        {
            alertSeq++;
            var a = new AlertDto
            {
                ts = FgJson.NowIso(), src = "twin", id = "twin-" + alertSeq, severity = severity, code = code,
                message = message, asset = asset, value = (float)Round2(value), threshold = (float)threshold, acknowledged = false
            };
            if (AlertRaised != null) AlertRaised(a);
        }

        static double Round2(double x) { return Math.Round(x * 100.0) / 100.0; }

        // activities
        void NextActivity()
        {
            // scenario end: the cleaning (Case 2 baseline) or the IBC change (Case 1) that was running is over
            if (scenId.Length > 0 && !scenDone && activity != null && !activity.isCycle)
            {
                if ((scenId == "IBC_END" && activity.tag == "ibc") || (scenId == "BOTTLE6" && activity.tag == "clean" && scenSpilled)) scenDone = true;
            }
            if (queue.Count > 0)
            {
                var s = queue[0]; queue.RemoveAt(0);
                if (s.tag == "setup" || s.tag == "realign") Realign();
                if (s.tag == "ibc" || s.tag == "drain") NewIbc();   // the next product comes in a full IBC
                // last cycle: the operator switches the nozzles past the short row OFF on the HMI
                if (s.tag == "lastcycle") for (int i = 0; i < p.nozzleOn.Length; i++) p.nozzleOn[i] = i < lastCycleN;
                activity = new Activity { isCycle = false, state = s.state, reason = s.reason, left = s.durS, total = s.durS, tag = s.tag };
                int n; k.stops.TryGetValue(s.reason, out n); k.stops[s.reason] = n + 1;
                return;
            }
            StartCycle();
        }

        /// <summary>A new IBC: full, all nozzles back ON, product at its storage temperature (6 °C colder to 2 °C warmer, assumption).</summary>
        void NewIbc()
        {
            ibcL = p.ibcCapacityL;
            lastCycleN = 0; lastCyclePlanned = false; earlyRows = -1; earlyB = 0;
            for (int i = 0; i < p.nozzleOn.Length; i++) p.nozzleOn[i] = true;
            tempC = p.ambientC - 6.0 + 8.0 * rngT.Next();
        }

        /// <summary>Full rows still in the IBC and the bottles of the short row after them (same rule as the dashboard).</summary>
        public void Plan(out int fullRows, out int lastRow, out double leftoverL)
        {
            // Tank logic: V_remaining = ibcL ; V_usable = V_remaining - V_dead ; N_remaining = floor(V_usable x 1000 / V_bottle) ;
            // R_complete = N_remaining / 6 ; B_final = N_remaining mod 6 ; N_active = 6 if B_final = 0 else B_final.
            double usable = Math.Max(0, ibcL - p.ibcDeadL);
            int bottles = p.bottleNominalMl > 0 ? (int)Math.Floor((usable * 1000 + 1e-6) / p.bottleNominalMl) : 0;
            int n = Math.Max(1, p.nozzles);
            fullRows = bottles / n; lastRow = bottles % n;
            leftoverL = Math.Max(0, ibcL - bottles * p.bottleNominalMl / 1000.0);
        }

        /// <summary>What the level sensor lets us tell the operator: V_remaining (L), V_usable (L), N_remaining (bottles), N_active.</summary>
        public void PlanFigures(out double remainingL, out double usableL, out int fillable, out int activeNozzles)
        {
            remainingL = Math.Max(0, ibcL);
            usableL = Math.Max(0, ibcL - p.ibcDeadL);
            int n = Math.Max(1, p.nozzles);
            fillable = p.bottleNominalMl > 0 ? (int)Math.Floor((usableL * 1000 + 1e-6) / p.bottleNominalMl) : 0;
            activeNozzles = fillable % n == 0 ? n : fillable % n;
        }

        static string Plural(int n, string w) { return n + " " + w + (n == 1 ? "" : "s"); }

        /// <summary>Same sentences as the dashboard (ibc-plan.js finalCycleMessage).</summary>
        static string FinalMessage(int rowsLeft, int b, int nozzles)
        {
            if (b <= 0) return "Last full row in " + Plural(rowsLeft, "row") + ": prepare the next mixture or the tank refill.";
            string head = rowsLeft > 0 ? "Final filling cycle after " + Plural(rowsLeft, "full row") : "Final filling cycle is the next row";
            return head + ": " + b + " bottle" + (b == 1 ? "" : "s") + " left for the last row. Keep " + Plural(b, "nozzle") + " active, switch " + OffLabel(b, nozzles) + " OFF on the HMI before the final cycle, and prepare the next mixture.";
        }

        static string OffLabel(int n, int nozzles) { return n + 1 == nozzles ? "nozzle " + nozzles : "nozzles " + (n + 1) + "-" + nozzles; }

        void StartCycle()
        {
            int n = p.nozzles;
            bool lastCycle = Cfg.levelSensor && lastCycleN > 0 && lastCycleN < n;
            int rowN = lastCycle ? lastCycleN : n;
            lastCycleN = 0;
            double idx = p.indexS + Math.Abs(rng.Gauss(0, p.indexNoiseSdS));
            double fastShare = (p.fillSlowPct / p.pumpSpeed) / (p.fillSlowPct / p.pumpSpeed + (100 - p.fillSlowPct) / p.pumpSlowSpeed);
            var durs = new[] { idx, p.fillS * fastShare, p.fillS * (1 - fastShare), p.releaseS };
            var offsets = new double[n]; var volumes = new double[n]; var spilled = new List<int>(); int heldSlot = 0;
            bool syncBlocked = false, scenPick = false; var c = Cfg;
            double sumSp = 0; for (int i = 0; i < n; i++) sumSp += p.setpoints[i];
            double meanSp = sumSp / n, doseL = 0;
            for (int i = 0; i < n; i++)
            {
                double off = OffsetMean(i + 1) + rng.Gauss(0, p.offsetNoiseSdMm * (airActive ? p.airNoiseMult : 1));
                double vol = p.bottleNominalMl * p.setpoints[i] / meanSp + rng.Gauss(0, p.volSdMl);
                bool held = false;
                if (i == n - 1 && !lastCycle)   // last cycle: slot 6 is empty on purpose, nothing to clamp or check
                {
                    // the entry verrin closes on bottle 6: usually a small nudge (+ = towards the exit),
                    // but sometimes it clamps bottle 6 itself and keeps it back -> slot 6 stays empty
                    double nudge = Math.Abs(rng.Gauss(0, p.pushSdMm));
                    if (p.misalignment) off += nudge;
                    bool forced = forcePushCycles > 0;
                    if (forced) forcePushCycles--;
                    bool clamp = rng.Next() < p.pushProb;
                    //  the machine is never controlled. The verrin can hold bottle 6 back in both modes.
                    // FlowGuard: the bottle-6 sensor raises an alarm, the operator stops the machine and places it (no spill).
                    // baseline: nobody sees it, nozzle 6 fills the empty place (spill).
                    if (forced && scenId == "BOTTLE6" && scenBatchId == 0) scenPick = true;
                    if (c.syncSensor) syncBlocked = clamp || forced;
                    else held = clamp || forced;
                }
                offsets[i] = off;
                if (!p.nozzleOn[i] || i >= rowN) { volumes[i] = 0; continue; }   // nozzle switched off on the HMI / no bottle
                doseL += vol / 1000.0;
                if (held) { heldSlot = i + 1; spilled.Add(i + 1); volumes[i] = 0; continue; }   // full dose onto the conveyor
                if (p.misalignment && Math.Abs(off) > p.neckTolMm) { spilled.Add(i + 1); vol = vol * (0.4 + 0.4 * rng.Next()); }
                volumes[i] = vol;
            }
            // baseline has no level sensor: when the IBC cannot deliver the whole dose the pump sucks air and the bottles are under-filled
            double dryF = 1.0, avail = Math.Max(0, ibcL - p.ibcDeadL);
            if (!c.levelSensor && doseL > avail + 1e-9) dryF = doseL > 0 ? avail / doseL : 1.0;
            if (dryF < 1.0) for (int i = 0; i < n; i++) volumes[i] *= dryF;
            ibcL = Math.Max(0, ibcL - doseL * dryF);
            k.inputB += rowN;
            batchId++;
            if (scenPick) scenBatchId = batchId;
            double idxOnly = durs[0];
            //  FlowGuard held row: the machine timing is NOT changed (fill starts fillWindowS after the verrin closes). The operator
            // stops reactionS after the alarm; nozzle 6 spills what it delivered between the fill start and the stop.
            double stopAt = 0, opEnd = 0, cleanEnd = 0, restartEnd = 0, spillMl = 0, cleaningS = 0, reaction = 0;
            if (syncBlocked)
            {
                reaction = scenPick ? scenReactionS : 0.6 + 2.9 * rng.Next();   // random rows: uniform 0.6 - 3.5 s (assumption)
                stopAt = p.bottle6TolS + reaction;
                double x = Math.Max(0, stopAt - p.fillWindowS);   // seconds of filling before the stop
                double v6 = volumes[n - 1], share = p.fillSlowPct / 100.0;
                if (x > 0 && v6 > 0)
                {
                    spillMl = x <= durs[1] ? v6 * share * x / Math.Max(1e-9, durs[1]) : v6 * share + v6 * (1 - share) * Math.Min(1.0, (x - durs[1]) / Math.Max(1e-9, durs[2]));
                    spillMl = Math.Min(v6, Math.Round(spillMl));
                }
                if (spillMl > 0) cleaningS = Math.Max(20.0, c.cleanS * spillMl / Math.Max(1.0, p.bottleNominalMl));   // brief cleaning, only if something spilled
                opEnd = stopAt + p.opStopHoldS; cleanEnd = opEnd + cleaningS; restartEnd = cleanEnd + p.restartS;
                durs[0] += restartEnd;
                ibcL = Math.Max(0, ibcL - spillMl / 1000.0);
            }
            batch = new BatchRun { id = batchId, offsets = offsets, volumes = volumes, spilled = spilled, cycleS = durs[0] + durs[1] + durs[2] + durs[3], heldSlot = heldSlot,
                                   syncBlocked = syncBlocked, syncIdx = idxOnly, bottleInS = idxOnly + cleanEnd, rowN = rowN, lastCycle = lastCycle, dryF = dryF,
                                   stopAt = stopAt, opEnd = opEnd, cleanEnd = cleanEnd, restartEnd = restartEnd, spillMl = spillMl, cleaningS = cleaningS, reactionS = reaction };
            activity = new Activity { isCycle = true, phase = 0, left = durs[0], durs = durs, elapsed = 0 };
            lastDurs = durs;
        }

        int OnCount() { int c = 0; foreach (bool b in p.nozzleOn) if (b) c++; return c; }

        void FinishBatch()
        {
            var b = batch; var c = Cfg;
            int good = OnCount() - b.spilled.Count;
            k.batches++; k.good += good; k.spilled += b.spilled.Count; k.idealS += p.idealCycleS;
            k.lostL += b.spilled.Count * p.bottleNominalMl / 1000.0 + b.spillMl / 1000.0;   // baseline: the whole dose; FlowGuard: the partial spill before the stop
            totalCounter += OnCount();

            if (BatchCompleted != null)
            {
                var dto = new BatchDto { ts = FgJson.NowIso(), src = "twin", batchId = b.id, cycleS = (float)Round2(b.cycleS), ok = b.spilled.Count == 0 && b.spillMl <= 0 && b.dryF >= 1.0 };
                dto.volumesMl = new float[b.volumes.Length]; dto.offsetsMm = new float[b.offsets.Length];
                for (int i = 0; i < b.volumes.Length; i++) { dto.volumesMl[i] = (float)Round2(b.volumes[i]); dto.offsetsMm[i] = (float)Round2(b.offsets[i]); }
                dto.spilledNozzles = b.spilled.ToArray();
                BatchCompleted(dto);
            }

            // scenario bookkeeping
            if (scenId == "BOTTLE6")
            {
                if (b.id == scenBatchId) { if (b.spilled.Count > 0) scenSpilled = true; else scenDone = true; }
                else if (scenArmed && scenBatchId == 0) { scenArmed = false; forcePushCycles = 1; }   // the row after this one lacks bottle 6
            }

            // what happens before the next cycle (order matters for reproducibility)
            if (b.spilled.Count > 0)
            {
                foreach (int nz in b.spilled)
                {
                    string why = nz == b.heldSlot ? ": entry verrin held bottle " + nz + " back, nozzle filled an empty place" : "";
                    Alert("ALARM", "SPILL_DETECTED", "Spill at nozzle " + nz + why + (c.camera ? " (camera)" : " (seen by operator)"),
                        "nozzle-" + nz, b.offsets[nz - 1], p.neckTolMm);
                    spillTimes.Add(k.runS);
                }
                PushStop("CLEANING", "CLEANING", c.cleanS, "clean");
            }
            // baseline rule: the operator re-aligns after N spills within 30 run-minutes
            double now = k.runS;
            spillTimes.RemoveAll(delegate (double x) { return now - x > 1800; });
            if (!c.camera && spillTimes.Count >= c.spillsToReact) PushStop("STOPPED", "SPILL", c.realignS, "realign");
            // FlowGuard rule: the camera sees the drift trend before it spills
            if (c.camera)
            {
                recentOffsets.Add((double[])b.offsets.Clone());
                if (recentOffsets.Count > c.alignWindow) recentOffsets.RemoveAt(0);
                if (pendingRealignIn < 0 && recentOffsets.Count == c.alignWindow)
                {
                    double worst = 0; int worstK = 1;
                    for (int kk = 0; kk < p.nozzles; kk++)
                    {
                        double m = 0;
                        for (int j = 0; j < recentOffsets.Count; j++) m += recentOffsets[j][kk];
                        m /= recentOffsets.Count;
                        if (Math.Abs(m) > Math.Abs(worst)) { worst = m; worstK = kk + 1; }
                    }
                    if (Math.Abs(worst) > c.alignWarnMm)
                    {
                        alertsActive.Add("ALIGN_DRIFT");
                        Alert("WARNING", "ALIGN_DRIFT", "Bottle " + worstK + " drifting " + worst.ToString("0.0", CultureInfo.InvariantCulture) +
                            " mm from nozzle axis: re-align guide rail", "nozzle-" + worstK, Math.Abs(worst), c.alignWarnMm);
                        pendingRealignIn = c.reactBatches;
                    }
                }
                else if (pendingRealignIn > 0)
                {
                    pendingRealignIn--;
                    if (pendingRealignIn == 0) PushStop("STOPPED", "SPILL", c.realignS, "realign");
                }
            }
            // IBC tank
            double batchL = p.nozzles * p.bottleNominalMl / 1000.0;
            double ibcPct = ibcL / p.ibcCapacityL * 100.0;
            if (c.levelSensor && !alertsActive.Contains("IBC_LOW") && ibcPct < c.ibcWarnPct)
            {
                alertsActive.Add("IBC_LOW");
                Alert("WARNING", "IBC_LOW", "IBC level " + ibcPct.ToString("0.0", CultureInfo.InvariantCulture) + " % (below " + c.ibcWarnPct.ToString("0", CultureInfo.InvariantCulture) + " %): prepare the next tank",
                    "ibc", ibcPct, c.ibcWarnPct);
            }
            if (c.levelSensor)
            {
                // FlowGuard: the level sensor knows what is left. Less than one full row -> a short last row with only the
                // nozzles the product can fill (operator switches the others OFF on the HMI), then the IBC change.
                if (b.lastCycle)
                {
                    lastCycles++;
                    PushStop("STOPPED", "IBC_CHANGE", c.ibcChangeS, "ibc");
                    alertsActive.Remove("IBC_LOW"); alertsActive.Remove("IBC_LAST_CYCLE");
                    earlyRows = -1; earlyB = 0;
                }
                else if (!lastCyclePlanned)
                {
                    int rows, lastRow; double left;
                    Plan(out rows, out lastRow, out left);
                    if (rows == 0)
                    {
                        lastCyclePlanned = true;
                        if (lastRow > 0)
                        {
                            lastCycleN = lastRow; scenLastN = lastRow; earlyRows = -1;
                            // the alert normally went up earlier (<= finalAlertRows full rows left); raise it now if it did not
                            if (alertsActive.Add("IBC_LAST_CYCLE"))
                                Alert("WARNING", "IBC_LAST_CYCLE", FinalMessage(0, lastRow, p.nozzles), "ibc", lastRow, p.nozzles);
                            PushStop("CHANGEOVER", "IBC_CHANGE", p.lastCycleSetupS, "lastcycle");
                        }
                        else { PushStop("STOPPED", "IBC_CHANGE", c.ibcChangeS, "ibc"); alertsActive.Remove("IBC_LOW"); alertsActive.Remove("IBC_LAST_CYCLE"); earlyRows = -1; }
                    }
                    else if (rows <= p.finalAlertRows)
                    {
                        // early alert: the rows before the short one are still running
                        earlyRows = rows; earlyB = lastRow;
                        if (alertsActive.Add("IBC_LAST_CYCLE"))
                            Alert("WARNING", "IBC_LAST_CYCLE", FinalMessage(rows, lastRow, p.nozzles), "ibc", lastRow > 0 ? lastRow : p.nozzles, p.nozzles);
                    }
                }
            }
            else if (ibcL < batchL)
            {
                // baseline: nobody knows the level, all nozzles fire on the last row -> under-filled bottles, pump runs dry
                if (c.ibcDryS > 0)
                {
                    Alert("CRITICAL", "IBC_EMPTY", "IBC ran dry: pump sucking air", "ibc", ibcL, 0);
                    PushStop("FAULT", "IBC_CHANGE", c.ibcDryS, "dry");
                }
                PushStop("STOPPED", "IBC_CHANGE", c.ibcChangeS, "ibc");
                alertsActive.Remove("IBC_LOW");
            }
            // vibration fault: FlowGuard inspects as soon as it is alerted
            if (vibLeftS > 0 && c.conditionMonitoring && !vibAlerted)
            {
                vibAlerted = true;
                Alert("WARNING", "VIBRATION_HIGH", "Filler vibration " + vibG.ToString("0.00", CultureInfo.InvariantCulture) + " g RMS: inspect conveyor drive", "conveyor", vibG, 0.8);
                PushStop("STOPPED", "MAINTENANCE", p.vibCheckS, "vibfix");
            }
            // random stops: each has a countdown, redrawn after it fires
            if (cdAlarm <= 0) { PushStop("FAULT", "OTHER", c.alarmS, "alarm"); cdAlarm = rng.Expo(3600 / c.alarmRate); }
            if (cdJam <= 0) { PushStop("STOPPED", "JAM", rng.Expo(c.jamMeanS), "jam"); cdJam = rng.Expo(3600 / Math.Max(c.jamRate, 1e-9)); }
            if (cdStarve <= 0) { PushStop("IDLE", "NO_BOTTLES", rng.Expo(c.starveMeanS), "starve"); cdStarve = rng.Expo(3600 / c.starveRate); }
            if (cdDrift <= 0) { driftActive = p.misalignment; cdDrift = rng.Expo(3600 / p.driftRatePerRunH); }
        }

        // time advance (exact, any step size)
        /// <summary>Advance the simulation by dt simulated seconds.</summary>
        public void Step(double dt)
        {
            if (Paused) return;
            int guard = 0;
            while (dt > 1e-9 && guard++ < 100000)
            {
                var a = activity;
                double h = Math.Min(dt, Math.Min(a.left, p.shiftS - t));
                Advance(h);
                dt -= h; t += h; a.left -= h;
                if (t >= p.shiftS - 1e-9) { EndShift(); continue; }
                if (a.left <= 1e-9)
                {
                    if (a.isCycle)
                    {
                        a.phase++;
                        if (a.phase < 4) a.left = a.durs[a.phase];
                        else { FinishBatch(); batch = null; NextActivity(); }
                    }
                    else NextActivity();
                }
            }
        }

        void Advance(double h)
        {
            var a = activity; var c = Cfg;
            double w = p.baseW;
            if (a.isCycle)
            {
                var bb = batch;
                // FlowGuard: from the moment the operator presses stop, the machine is stopped by hand (counted as a stop, not as run time)
                bool opStop = a.phase == 0 && bb != null && bb.syncBlocked && a.elapsed >= bb.syncIdx + bb.stopAt - 1e-9;
                a.elapsed += h;
                if (a.phase == 0 && bb != null && bb.syncBlocked)
                {
                    double e = a.elapsed - bb.syncIdx;
                    if (!bb.syncAlerted && e >= p.bottle6TolS - 1e-9)
                    {
                        bb.syncAlerted = true;
                        Alert("CRITICAL", "BOTTLE6_MISSING", "Sixth bottle missing! Stop the filling now.", "sensor-bottle6", e, p.bottle6TolS);
                        int nb; k.stops.TryGetValue("BOTTLE6_MISSING", out nb); k.stops["BOTTLE6_MISSING"] = nb + 1;
                    }
                    if (!bb.stopLogged && e >= bb.stopAt - 1e-9)
                    {
                        bb.stopLogged = true;   // the operator has pressed stop: the result of this event is known
                        if (scenId == "BOTTLE6" && bb.id == scenBatchId)
                        {
                            scenResSet = true; scenResSpillMl = bb.spillMl; scenResCleanS = bb.cleaningS; scenResInTime = bb.spillMl <= 0;
                        }
                    }
                }
                if (opStop)
                {
                    double so; k.stopS.TryGetValue("BOTTLE6_MISSING", out so); k.stopS["BOTTLE6_MISSING"] = so + h;
                }
                else
                {
                    k.runS += h;
                    w += p.conveyorW + ((a.phase == 1 || a.phase == 2) ? p.pumpW : 0);
                    double alarmMult = airActive ? p.airAlarmMult : 1;
                    double jamMult = vibLeftS > 0 ? p.vibJamMult : 1;
                    cdAlarm -= h * alarmMult; cdJam -= h * jamMult; cdStarve -= h;
                    if (driftActive) driftRunS += h; else cdDrift -= h;
                }
            }
            else
            {
                double s; k.stopS.TryGetValue(a.reason, out s); k.stopS[a.reason] = s + h;
            }
            k.energyWh += w * h / 3600.0;
            // product temperature follows the workshop slowly (FlowGuard probe: displayed only)
            tempC += (p.ambientC - tempC) * h / p.tempTauS;
            if (airActive)
            {
                airElapsedS += h;
                if (airElapsedS >= (c.conditionMonitoring ? p.airFixS : p.airDropS)) { airActive = false; airBar = 6.0; airElapsedS = 0; }
            }
            if (vibLeftS > 0)
            {
                vibLeftS -= h;
                if (vibAlerted && !a.isCycle && a.tag == "vibfix" && a.left - h <= 1e-9) vibLeftS = 0;
                if (vibLeftS <= 0) { vibLeftS = 0; vibG = 0.35; vibAlerted = false; }
            }
        }

        void EndShift()
        {
            LastShift = Summary();
            if (ShiftEnded != null) ShiftEnded(LastShift);
            StartShift();
        }

        // fault injection
        /// <summary>SimCommand INJECT_FAULT: MISALIGN (verrin shoves bottle 6 for 3 cycles), IBC_EMPTY, AIR_DROP, VIBRATION, CLEANING.</summary>
        public void Inject(string fault)
        {
            var c = Cfg;
            switch (fault)
            {
                case "BOTTLE6_HELD":
                case "MISALIGN": forcePushCycles = 3; break;   // old name kept for the dashboard / experiments
                case "DRIFT": if (!p.misalignment) break; driftActive = true; driftRunS = Math.Max(driftRunS, 0.6 / p.driftRateMmPerMin * 60); break;
                case "IBC_EMPTY": ibcL = Math.Min(ibcL, 22); lastCyclePlanned = false; lastCycleN = 0; earlyRows = -1; earlyB = 0; alertsActive.Remove("IBC_LAST_CYCLE"); break;   // same as the dashboard: a few rows left
                case "NO_BOTTLES": queue.Insert(0, new StopItem { state = "IDLE", reason = "NO_BOTTLES", durS = 120, tag = "starve" }); Interrupt(); break;
                case "AIR_DROP":
                    airActive = true; airElapsedS = 0; airBar = 3.8;
                    if (c.conditionMonitoring) Alert("ALARM", "AIR_PRESSURE_LOW", "Air pressure 3.8 bar (min 5.5): stoppers may misfire", "pneumatics", 3.8, 5.5);
                    break;
                case "VIBRATION": vibLeftS = p.vibS; vibG = 1.45; vibAlerted = false; break;
                case "CLEANING": queue.Insert(0, new StopItem { state = "CLEANING", reason = "CLEANING", durS = p.cleanScenarioS, tag = "clean" }); Interrupt(); break;
                case "PRODUCT_CHANGE":   // drain + rinse of the machine between two products: 1 h planned stop (site data), same as the dashboard
                    if ((activity != null && activity.tag == "drain") || queue.Exists(q => q.tag == "drain")) break;   // one at a time
                    queue.Insert(0, new StopItem { state = "CHANGEOVER", reason = "CHANGEOVER", durS = ProductDrainS, tag = "drain" }); Interrupt(); break;
            }
        }

        public const double ProductDrainS = 3600.0;   // [site] "il existe une pause de vidange de la machine entre les produits, 1 hour"

        void Interrupt()
        {
            if (activity != null && activity.isCycle) { batch = null; NextActivity(); }
        }

        /// <summary>Apply a SimCommand (same as the dashboard's POST /api/sim/cmd).</summary>
        public void Command(string cmd, string arg)
        {
            switch (cmd)
            {
                case "SET_MODE": SetMode(arg); break;
                case "RUN_SCENARIO": RunScenario(arg); break;
                case "STOP_SCENARIO": StopScenario(); break;
                case "INJECT_FAULT": Inject(arg); break;
                case "RESET":
                    uint s;
                    Reset(uint.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out s) ? s : p.seed, Mode);
                    break;
                case "PAUSE": Paused = true; break;
                case "RESUME": Paused = false; break;
            }
        }

        // outputs
        /// <summary>Minutes until the IBC is empty, or -1 if unknown (baseline has no level sensor).</summary>
        public double MinutesToEmpty()
        {
            if (!Cfg.levelSensor) return -1;
            double lPerMin = p.nozzles * p.bottleNominalMl / 1000.0 / p.idealCycleS * 60.0;
            return ibcL / lPerMin;
        }

        public void Kpi(out double A, out double P, out double Q, out double oee, out double bph, out double whPerBottle)
        {
            double tt = Math.Max(t, 1e-6);
            A = k.runS / tt;
            P = k.runS > 0 ? Math.Min(1, k.idealS / k.runS) : 0;
            int tot = k.good + k.spilled;
            Q = tot > 0 ? (double)k.good / tot : 1;
            oee = A * P * Q * 100; A *= 100; P *= 100; Q *= 100;
            bph = k.good / (tt / 3600.0);
            whPerBottle = k.good > 0 ? k.energyWh / k.good : 0;
        }

        public ShiftSummary Summary()
        {
            double A, P, Q, oee, bph, wh;
            Kpi(out A, out P, out Q, out oee, out bph, out wh);
            double down = 0;
            foreach (var kv in k.stopS) if (DowntimeReasons.Contains(kv.Key)) down += kv.Value;
            var s = new ShiftSummary
            {
                shift = shiftNo, mode = Mode, plannedMin = t / 60, runMin = k.runS / 60, availability = A, performance = P, quality = Q, oee = oee,
                bottles = k.good, spills = k.spilled, productLostL = k.lostL, downtimeMin = down / 60, downtimeHPerMonth = down / 3600 * p.daysPerMonth,
                energyWhPerBottle = wh
            };
            foreach (var kv in k.stopS) s.stopMin[kv.Key] = kv.Value / 60;
            foreach (var kv in k.stops) s.stopCount[kv.Key] = kv.Value;
            return s;
        }

        /// <summary>Build a LineState message (contract shape) describing "right now".</summary>
        public LineStateDto State()
        {
            var a = activity; var b = batch;
            string phase = "LOADING", st = "RUNNING", reason = "";
            double progress = 0, frac = 0;
            if (a.isCycle)
            {
                phase = Phases[a.phase];
                double tot = a.durs[0] + a.durs[1] + a.durs[2] + a.durs[3];
                progress = Math.Min(1, a.elapsed / tot);
                frac = 1 - a.left / a.durs[a.phase];
                // blocked by the sync sensor: the row arrives at the normal speed, then waits for bottle 6
                if (a.phase == 0 && b != null && b.syncBlocked) frac = Math.Min(1, a.elapsed / b.syncIdx);
            }
            else { st = a.state; reason = a.reason; frac = a.total > 0 ? 1 - a.left / a.total : 0; }
            bool waiting6 = a.isCycle && a.phase == 0 && b != null && b.syncBlocked && a.elapsed < b.BottleInS;   // slot 6 still empty
            // FlowGuard: bottle 6 not detected -> alarm, then the operator stops the machine by hand (machine state STOPPED)
            //  from the operator's stop until the restart ends; during the brief cleaning the reason is CLEANING
            double e6 = b != null ? a.elapsed - b.syncIdx : 0;
            bool b6stop = a.isCycle && a.phase == 0 && b != null && b.syncBlocked && e6 >= b.stopAt;
            if (b6stop) { st = "STOPPED"; reason = e6 >= b.opEnd && e6 < b.cleanEnd ? "CLEANING" : "BOTTLE6_MISSING"; }

            var s = new LineStateDto();
            s.ts = FgJson.NowIso(); s.src = "twin"; s.mode = Mode; s.recipe = p.recipe; s.state = st; s.stopReason = reason; s.phase = phase;
            s.phaseProgress = (float)(Math.Round(progress * 1000) / 1000); s.phaseFrac = (float)Math.Max(0, Math.Min(1, frac));
            s.pumpSpeed = (float)p.pumpSpeed; s.pumpSlowSpeed = (float)p.pumpSlowSpeed; s.fillSlowPct = (float)p.fillSlowPct;
            s.nozzles = new NozzleDto[p.nozzles];
            for (int i = 0; i < p.nozzles; i++)
            {
                double fill = 0, off = 0; bool spill = false;
                if (b != null && a.isCycle)
                {
                    off = b.offsets[i];
                    if (a.phase == 1) fill = p.fillSlowPct * (1 - a.left / a.durs[1]);
                    else if (a.phase == 2) fill = p.fillSlowPct + (100 - p.fillSlowPct) * (1 - a.left / a.durs[2]);
                    else if (a.phase == 3) fill = 100;
                    spill = b.spilled.Contains(i + 1) && a.phase >= 1;
                    if (spill && b.heldSlot != i + 1) fill = Math.Min(fill, 60);   // held slot: full dose, onto the conveyor
                    if (b.dryF < 1.0) fill *= b.dryF;   // baseline, IBC empty: the bottles stay under-filled
                    if (!p.nozzleOn[i]) fill = 0;
                }
                bool bottle = b == null || (b.heldSlot != i + 1 && !(waiting6 && i == p.nozzles - 1) && i < b.rowN);
                s.nozzles[i] = new NozzleDto { id = i + 1, on = p.nozzleOn[i], setpointMl = (float)p.setpoints[i], fillPct = (float)(Math.Round(fill * 10) / 10), offsetMm = (float)Round2(off), spill = spill, bottle = bottle };
            }
            // FlowGuard held row: nozzle 6 has started to fill the empty place before the operator stopped it (partial spill)
            if (b != null && a.isCycle && a.phase == 0 && b.syncBlocked && b.spillMl > 0 && e6 >= p.fillWindowS && e6 < b.cleanEnd && s.nozzles.Length > 0)
                s.nozzles[s.nozzles.Length - 1].spill = true;
            int rowMax = (b != null && b.heldSlot > 0) || waiting6 ? 5 : 6;   // entry sensor only counts 5 when bottle 6 is clamped / missing
            bool lastRow = b != null && b.lastCycle;
            if (lastRow) rowMax = Math.Min(rowMax, b.rowN);
            bool tobe = Cfg.syncSensor && !lastRow;   // last cycle: slot 6 empty on purpose, the sync check is skipped
            // Verrins follow the two sensors (true = closed):
            //  RELEASING : bottles filled -> exit verrin opens, the filled row leaves.
            //  INDEXING  : the exit verrin (right, next to the HMI) closes as soon as the entry sensor (left)
            //              sees the first bottle of the new row; the entry verrin closes after 6 are counted.
            //  FILLING   : both closed, both sensors see a bottle.
            //  FlowGuard     : a third cell (sync sensor) looks at slot 6. The entry verrin waits for it, and the
            //              nozzles never go down while it sees nothing (filling interlock).
            var sen = new SensorsDto();
            sen.syncFitted = Cfg.syncSensor;
            if (a.isCycle)
            {
                double f = 1 - a.left / a.durs[a.phase];
                if (a.phase == 0)
                {
                    double fi = b != null && b.syncBlocked ? Math.Min(1, a.elapsed / b.syncIdx) : f;
                    int cnt = Math.Min(rowMax, (int)(fi * 7));
                    bool exitSeen = fi >= 0.8;
                    sen.entryCount = cnt; sen.entry = cnt < rowMax && (fi * 7) % 1 < 0.6; sen.exit = exitSeen;
                    bool entryClose;
                    if (tobe)
                    {
                        // bottle-6 sensor: sync = bottle seen at position 6, syncFault = alarm (not detected after the tolerance)
                        sen.sync = cnt >= 6;
                        sen.syncFault = b != null && b.syncAlerted && waiting6;
                    }
                    if (lastRow) entryClose = cnt >= rowMax && fi >= 0.93;   // short row: closes on the bottles counted
                    else entryClose = cnt >= rowMax;   // baseline: closes as soon as the entry cell has counted the row
                    s.stoppers = new StoppersDto { input = entryClose, middle = entryClose, output = cnt >= 1 };
                }
                else if (a.phase == 3)
                {
                    sen.entryCount = 0; sen.entry = true; sen.exit = f < 0.5; sen.sync = tobe && f < 0.15;
                    s.stoppers = new StoppersDto { input = true, middle = true, output = false };
                }
                else
                {
                    sen.entryCount = rowMax; sen.entry = true; sen.exit = true; sen.sync = tobe;
                    s.stoppers = new StoppersDto { input = true, middle = true, output = true };
                }
            }
            else
            {
                sen.entry = a.reason != "NO_BOTTLES"; sen.exit = false;
                s.stoppers = new StoppersDto { input = true, middle = true, output = true };
            }
            s.sensors = sen;
            s.activity = ActivityName; s.activityElapsedS = (float)ActivityElapsed; s.activityTotalS = (float)ActivityTotal;
            if (b6stop)
            {
                double t0, t1; string lab;
                if (e6 < b.opEnd) { t0 = b.stopAt; t1 = b.opEnd; lab = b.spillMl > 0 ? "Operator stopped the filling: " + b.spillMl.ToString("0", Inv) + " ml spilled" : "Operator stopped in time: no spill"; }
                else if (e6 < b.cleanEnd) { t0 = b.opEnd; t1 = b.cleanEnd; lab = "Brief cleaning (" + b.spillMl.ToString("0", Inv) + " ml)"; }
                else { t0 = b.cleanEnd; t1 = b.restartEnd; lab = "Bottle 6 placed, machine restarted"; }
                s.activity = "BOTTLE6_MISSING"; s.activityElapsedS = (float)Math.Max(0, e6 - t0); s.activityTotalS = (float)Math.Max(0, t1 - t0);
                s.stopRemainingS = (float)Math.Max(0, t1 - e6);
                s.stopLabel = lab;
            }
            else if (!a.isCycle)
            {
                s.stopRemainingS = (float)Math.Max(0, a.left);
                s.stopLabel = a.tag;
                if (a.tag == "drain") s.changeover = new ChangeoverDto { active = true, nextProduct = p.recipe, leftMin = (float)Math.Ceiling(Math.Max(0, a.left) / 60.0) };
            }
            s.counters = new CountersDto { input = k.inputB, output = k.good, shift = k.good + k.spilled, total = totalCounter, spillsShift = k.spilled, productLostMlShift = (int)Math.Round(k.lostL * 1000.0) };
            double mte = MinutesToEmpty();
            s.ibc = new IbcDto { levelPct = (float)(Math.Round(ibcL / p.ibcCapacityL * 1000) / 10), litres = (float)(Math.Round(ibcL * 10) / 10), minutesToEmpty = mte < 0 ? -1f : (float)(Math.Round(mte * 10) / 10) };
            if (Cfg.levelSensor)
            {
                int rows, lr; double left;
                Plan(out rows, out lr, out left);
                s.ibc.tempC = R1(tempC); s.ibc.fullCyclesLeft = rows; s.ibc.lastCycleBottles = lr; s.ibc.leftoverL = R1(left);
                double remL, useL; int fill, actN;
                PlanFigures(out remL, out useL, out fill, out actN);
                s.ibc.remainingL = R1(remL); s.ibc.usableL = R1(useL); s.ibc.fillableBottles = fill; s.ibc.activeNozzles = actN;
                int lcN = lastRow ? b.rowN : lastCycleN;
                bool early = !lastRow && lastCycleN == 0 && earlyRows >= 1;
                s.lastCycle = new LastCycleDto
                {
                    planned = lcN > 0, active = lastRow, alert = lcN > 0 || early, rowsLeft = early ? earlyRows : 0,
                    bottles = early ? earlyB : lcN, nozzles = p.nozzles, offLabel = (early ? earlyB : lcN) > 0 ? OffLabel(early ? earlyB : lcN, p.nozzles) : ""
                };
            }
            double A, P, Q, oee, bph, wh;
            Kpi(out A, out P, out Q, out oee, out bph, out wh);
            s.kpi = new KpiDto { availability = R1(A), performance = R1(P), quality = R1(Q), oee = R1(oee), bottlesPerHour = (float)Math.Round(bph), energyWhPerBottle = (float)Round2(wh) };
            s.shiftTimeS = (float)Math.Round(t); s.shiftNo = shiftNo; s.airBar = (float)airBar; s.vibrationG = (float)vibG;

            //  contract: bottle6 (FlowGuard sensor only) and scenario. Inactive = default object (FgJson.Restore turns it into JSON null).
            s.bottle6 = new Bottle6Dto();
            if (Cfg.syncSensor)
            {
                bool late = a.isCycle && a.phase == 0 && b != null && b.syncBlocked && waiting6;
                s.bottle6 = new Bottle6Dto
                {
                    expected = 6, detected = !late,
                    lateS = late ? (float)Round2(Math.Max(0, a.elapsed - b.syncIdx)) : 0f,
                    alarm = late && b.syncAlerted
                };
            }
            s.scenario = new ScenarioDto();
            if (scenId.Length > 0)
            {
                string step = ScenarioStep(a, b, lastRow);
                s.scenario = new ScenarioDto
                {
                    id = scenId, mode = scenMode, step = step, done = scenDone || step == "DONE",
                    title = scenId == "IBC_END" ? "Case 1: IBC end + last row" : "Case 2: sixth bottle alarm",
                    note = ScenarioNote(scenId, scenMode, step)
                };
                // result of Case 2: FlowGuard once the operator has stopped; baseline once the spill has happened (the whole bottle, full cleaning)
                if (scenId == "BOTTLE6")
                {
                    if (scenMode == "TO_BE") { if (scenResSet) s.scenario.result = new ScenarioResultDto { spilledMl = (float)scenResSpillMl, cleaningS = (float)scenResCleanS, stoppedInTime = scenResInTime }; }
                    else if (step == "SPILL" || step == "CLEANING" || (step == "DONE" && scenSpilled))
                        s.scenario.result = new ScenarioResultDto { spilledMl = (float)p.bottleNominalMl, cleaningS = (float)p.asIs.cleanS, stoppedInTime = false };
                }
            }
            return s;
        }

        /// <summary>Current step code of the running scenario (contract section 4).</summary>
        string ScenarioStep(Activity a, BatchRun b, bool lastRow)
        {
            bool tobe = scenMode == "TO_BE";
            if (scenDone) return "DONE";
            if (scenId == "BOTTLE6")
            {
                if (b != null && b.id == scenBatchId && a.isCycle)
                {
                    if (tobe)
                    {
                        if (a.phase >= 1) return "DONE";
                        double e = a.elapsed - b.syncIdx;
                        if (e < p.bottle6TolS) return "RUNNING";
                        if (e < b.stopAt) return "ALARM";
                        if (e < b.opEnd) return "OPERATOR_STOP";
                        if (e < b.cleanEnd) return "CLEANING";
                        return "RESTART";
                    }
                    return a.phase == 0 ? "HELD" : "SPILL";
                }
                if (!tobe && scenSpilled && !a.isCycle && a.tag == "clean") return "CLEANING";
                return "RUNNING";
            }
            // IBC_END
            if (!a.isCycle && a.tag == "ibc") return "IBC_CHANGE";
            if (tobe)
            {
                if (lastRow && a.isCycle) return "LAST_ROW";
                if (lastCycleN > 0 || (!a.isCycle && a.tag == "lastcycle")) return "LAST_CYCLE";
                if (alertsActive.Contains("IBC_LOW")) return "IBC_LOW";
                return "RUNNING";
            }
            if ((a.isCycle && b != null && b.dryF < 1.0) || (!a.isCycle && a.tag == "dry")) return "DRY";
            return "RUNNING";
        }

        string ScenarioNote(string id, string mode, string step)
        {
            bool tobe = mode == "TO_BE";
            int n = Math.Max(1, scenLastN);
            switch (step)
            {
                case "DONE":
                    return id == "BOTTLE6" ? (tobe ? (scenResSpillMl > 0 ? "Stopped late: " + scenResSpillMl.ToString("0", Inv) + " ml lost, brief cleaning only." : "No spill: the operator stopped the machine before the fill.") : "Spill cleaned: product and time lost.")
                                           : (tobe ? "IBC changed as planned, no product wasted." : "IBC changed after a fault, bottles were lost.");
                case "RUNNING":
                    return id == "BOTTLE6" ? "Normal filling. Bottle 6 will be held back on the next row."
                                           : (tobe ? "Filling normally, the IBC is almost empty." : "Filling normally. No level sensor: nobody sees the IBC end.");
                case "ALARM": return "Critical alarm " + p.bottle6TolS.ToString("0.0", Inv) + " s after the verrin closed. The machine starts filling after " + p.fillWindowS.ToString("0.0", Inv) + " s.";
                case "OPERATOR_STOP": return scenResSpillMl > 0 ? "The operator stopped the filling " + scenResSpillMl.ToString("0", Inv) + " ml too late." : "The operator stopped the machine before the fill: no spill.";
                case "RESTART": return "Bottle 6 placed, machine restarted (assumed " + p.restartS.ToString("0", Inv) + " s).";
                case "FILLING": return "Row filled with 6 bottles.";
                case "HELD": return "The entry verrin holds bottle 6 back. No sensor: nobody knows.";
                case "SPILL": return "Nozzle 6 fills the empty place: product on the conveyor.";
                case "CLEANING": return tobe ? "Brief cleaning of the small spill." : "Machine stopped to clean the spill.";
                case "IBC_LOW": return "IBC level below " + Cfg.ibcWarnPct.ToString("0", Inv) + " %: prepare the next tank.";
                case "LAST_CYCLE": return "Final filling cycle: keep nozzles 1-" + n + ", switch " + OffLabel(n, p.nozzles) + " OFF on the HMI.";
                case "LAST_ROW": return "Last row: " + n + " bottle" + (n > 1 ? "s" : "") + " on nozzles 1-" + n + ", the others are OFF.";
                case "DRY": return "All 6 nozzles keep filling: bottles under-filled, the pump sucks air.";
                case "IBC_CHANGE": return tobe ? "Planned IBC change." : "Unplanned IBC change after the fault.";
            }
            return "";
        }

        static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        static float R1(double x) { return (float)(Math.Round(x * 10) / 10); }
    }

    /// <summary>
    /// Unity component: owns a FlowGuardEngine and advances it in real time x speed.
    /// Only active in STANDALONE run mode (in SHADOW mode the live line drives the visuals).
    /// </summary>
    public class LineSimulation : MonoBehaviour
    {
        [Tooltip("Random seed. Same seed = same simulated day (also in the web preview).")]
        public int seed = 20261130;
        [Tooltip("AS_IS = today's line. TO_BE = line with FlowGuard.")]
        public string startMode = "AS_IS";
        [Tooltip("Simulated seconds per real second (1, 10, 60...).")]
        public float speed = 1f;

        public FlowGuardEngine Engine { get; private set; }

        /// <summary>Raised on the main thread for every finished batch / alert / shift.</summary>
        public event Action<BatchDto> BatchCompleted;
        public event Action<AlertDto> AlertRaised;
        public event Action<ShiftSummary> ShiftEnded;

        void Awake()
        {
            var prm = new SimParams();
            prm.seed = (uint)seed;
            Engine = new FlowGuardEngine(prm);
            Engine.SkipOpeningSetup = true;   // interactive twin: Reset / Start runs at once (the changeover is counted in the experiments)
            Engine.Reset((uint)seed, startMode);
            Engine.BatchCompleted += delegate (BatchDto b) { if (BatchCompleted != null) BatchCompleted(b); };
            Engine.AlertRaised += delegate (AlertDto a) { if (AlertRaised != null) AlertRaised(a); };
            Engine.ShiftEnded += delegate (ShiftSummary s) { if (ShiftEnded != null) ShiftEnded(s); };
        }

        void Update()
        {
            var ctrl = TwinController.Instance;
            if (ctrl != null && ctrl.runMode != RunMode.Standalone) return;
            // Time.deltaTime is capped by Unity (Maximum Allowed Timestep), so a slow frame never "jumps" too far.
            Engine.Step(Time.deltaTime * Mathf.Max(0f, speed));
        }

        public void SetSpeed(float s) { speed = Mathf.Clamp(s, 0f, 600f); }
        public void SetMode(string mode) { Engine.SetMode(mode); }
        public void Inject(string fault) { Engine.Inject(fault); }
        public void RunScenario(string id) { Engine.RunScenario(id); }
        public void StopScenario() { Engine.StopScenario(); }
        public void ResetSim() { Engine.Reset((uint)seed, Engine.Mode); }
    }
}
