// ExperimentRunner.cs
// Runs the experiment plan (web-preview/scenarios.json) "headless" (no graphics needed):
// every scenario x 30 replications x 22 shifts (one month), with common random numbers
// (replication r uses seed baseSeed + r in every scenario, so differences come from the
// scenario, not from luck). Writes two CSV files (comma separated, dot decimals):
//   <persistentDataPath>/flowguard-experiments-raw.csv
//   <persistentDataPath>/flowguard-experiments-summary.csv   (mean and 95 % CI per KPI)
// In the Editor it also copies them to digital-twin/experiments/
// Same plan and same numbers as web-preview/run-experiments.js + scenarios.json.
// It runs as a coroutine (a few shifts per frame) so the Editor stays responsive.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using UnityEngine;

namespace FlowGuard
{
    public class ExperimentRunner : MonoBehaviour
    {
        public int replications = 30;
        public int shiftsPerReplication = 22;
        public uint baseSeed = 20261130;
        public int shiftsPerFrame = 4;

        public bool Running { get; private set; }
        public string Progress { get; private set; }
        public string LastOutput { get; private set; }

        class Scenario
        {
            public string id, name, mode; public Action<SimParams, ModeParams> apply; public double faultAtS = -1; public string fault;
            public Scenario(string id, string name, string mode, Action<SimParams, ModeParams> apply) { this.id = id; this.name = name; this.mode = mode; this.apply = apply; }
            public Scenario WithFault(double atS, string f) { faultAtS = atS; fault = f; return this; }
        }

        static readonly string[] Reasons = { "CHANGEOVER", "OTHER", "JAM", "NO_BOTTLES", "CLEANING", "SPILL", "IBC_CHANGE", "MAINTENANCE" };
        static readonly string[] Metrics = { "availability", "performance", "quality", "oee", "bottles", "spills", "productLostL", "downtimeMin", "downtimeHPerMonth", "energyWhPerBottle" };
        static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        /// <summary>Keep in sync with web-preview/scenarios.json.</summary>
        static List<Scenario> Plan()
        {
            var l = new List<Scenario>();
            l.Add(new Scenario("S0", "baseline (calibration)", "AS_IS", delegate (SimParams p, ModeParams m) { }));
            l.Add(new Scenario("S1", "FlowGuard full FlowGuard", "TO_BE", delegate (SimParams p, ModeParams m) { }));
            l.Add(new Scenario("L1", "baseline + alignment camera + centred stopper", "AS_IS", delegate (SimParams p, ModeParams m) { m.camera = true; m.centreAtSetup = true; m.realignS = 180; }));
            l.Add(new Scenario("L2", "baseline + IBC level pod", "AS_IS", delegate (SimParams p, ModeParams m) { m.levelSensor = true; m.ibcDryS = 0; }));
            l.Add(new Scenario("L3", "baseline + condition monitoring (air, vibration, current)", "AS_IS", delegate (SimParams p, ModeParams m) { m.conditionMonitoring = true; m.alarmRate = 7; }));
            l.Add(new Scenario("L4", "baseline + guided setup (measured offsets)", "AS_IS", delegate (SimParams p, ModeParams m) { m.setupS = 900; }));
            l.Add(new Scenario("L5", "baseline + stop-reason buttons / andon (starvation)", "AS_IS", delegate (SimParams p, ModeParams m) { m.starveMeanS = 90; }));
            l.Add(new Scenario("SA1", "Sensitivity: spill cleaning 300 s (baseline)", "AS_IS", delegate (SimParams p, ModeParams m) { m.cleanS = 300; }));
            l.Add(new Scenario("SA2", "Sensitivity: neck tolerance 4 mm (baseline)", "AS_IS", delegate (SimParams p, ModeParams m) { p.neckTolMm = 4.0; }));
            l.Add(new Scenario("SA3", "Sensitivity: offset noise 1.0 mm (baseline)", "AS_IS", delegate (SimParams p, ModeParams m) { p.offsetNoiseSdMm = 1.0; }));
            l.Add(new Scenario("SA4", "Sensitivity: pitch mismatch 0.8 mm (FlowGuard)", "TO_BE", delegate (SimParams p, ModeParams m) { p.nozzlePitchMm = 72.8; }));
            l.Add(new Scenario("F1", "Fault: bottle 6 held at 2 h (baseline)", "AS_IS", delegate (SimParams p, ModeParams m) { }).WithFault(7200, "MISALIGN"));
            l.Add(new Scenario("F2", "Fault: bottle 6 missing at 2 h (FlowGuard)", "TO_BE", delegate (SimParams p, ModeParams m) { }).WithFault(7200, "MISALIGN"));
            l.Add(new Scenario("F3", "Fault: air pressure drop at 2 h (baseline)", "AS_IS", delegate (SimParams p, ModeParams m) { }).WithFault(7200, "AIR_DROP"));
            l.Add(new Scenario("F4", "Fault: air pressure drop at 2 h (FlowGuard)", "TO_BE", delegate (SimParams p, ModeParams m) { }).WithFault(7200, "AIR_DROP"));
            return l;
        }

        public void RunAll()
        {
            if (!Running) StartCoroutine(RunRoutine());
        }

        static string F(double x) { return (Math.Round(x * 1000) / 1000).ToString("0.###", Inv); }

        static double Metric(ShiftSummary s, string m)
        {
            switch (m)
            {
                case "availability": return s.availability;
                case "performance": return s.performance;
                case "quality": return s.quality;
                case "oee": return s.oee;
                case "bottles": return s.bottles;
                case "spills": return s.spills;
                case "productLostL": return s.productLostL;
                case "downtimeMin": return s.downtimeMin;
                case "downtimeHPerMonth": return s.downtimeHPerMonth;
                default: return s.energyWhPerBottle;
            }
        }

        IEnumerator RunRoutine()
        {
            Running = true;
            var plan = Plan();
            var raw = new StringBuilder();
            var sum = new StringBuilder();
            raw.Append("scenario,name,mode,replication,seed,").Append(string.Join(",", Metrics));
            foreach (var r in Reasons) raw.Append(",stopMin_").Append(r);
            raw.Append('\n');
            sum.Append("scenario,name,mode,n");
            foreach (var m in Metrics) sum.Append(',').Append(m).Append("_mean,").Append(m).Append("_ci95");
            sum.Append('\n');

            int done = 0, total = plan.Count * replications * shiftsPerReplication;
            foreach (var sc in plan)
            {
                var perRep = new List<double[]>();
                for (int rep = 0; rep < replications; rep++)
                {
                    uint seed = baseSeed + (uint)rep;
                    var prm = new SimParams();
                    sc.apply(prm, prm.For(sc.mode));
                    var eng = new FlowGuardEngine(prm);
                    eng.Reset(seed, sc.mode);
                    var shifts = new List<ShiftSummary>();
                    eng.ShiftEnded += shifts.Add;
                    for (int s = 0; s < shiftsPerReplication; s++)
                    {
                        int n = eng.ShiftNo;
                        if (sc.faultAtS >= 0) { eng.Step(sc.faultAtS - eng.T); eng.Inject(sc.fault); }
                        int guard = 0;
                        while (eng.ShiftNo == n && guard++ < 10) eng.Step(prm.shiftS - eng.T);
                        done++;
                        if (done % shiftsPerFrame == 0)
                        {
                            Progress = "Running " + sc.id + "  " + (100 * done / total) + " %";
                            yield return null;
                        }
                    }
                    var avg = new double[Metrics.Length];
                    for (int i = 0; i < Metrics.Length; i++) { double a = 0; foreach (var x in shifts) a += Metric(x, Metrics[i]); avg[i] = a / Math.Max(1, shifts.Count); }
                    perRep.Add(avg);
                    raw.Append(sc.id).Append(",\"").Append(sc.name).Append("\",").Append(sc.mode).Append(',').Append(rep).Append(',').Append(seed);
                    for (int i = 0; i < Metrics.Length; i++) raw.Append(',').Append(F(avg[i]));
                    foreach (var r in Reasons)
                    {
                        double a = 0; foreach (var x in shifts) { double v; if (x.stopMin.TryGetValue(r, out v)) a += v; }
                        raw.Append(',').Append(F(a / Math.Max(1, shifts.Count)));
                    }
                    raw.Append('\n');
                }
                sum.Append(sc.id).Append(",\"").Append(sc.name).Append("\",").Append(sc.mode).Append(',').Append(replications);
                for (int i = 0; i < Metrics.Length; i++)
                {
                    double mean = 0; foreach (var a in perRep) mean += a[i]; mean /= perRep.Count;
                    double ss = 0; foreach (var a in perRep) ss += (a[i] - mean) * (a[i] - mean);
                    double sd = Math.Sqrt(ss / Math.Max(1, perRep.Count - 1));
                    sum.Append(',').Append(F(mean)).Append(',').Append(F(1.96 * sd / Math.Sqrt(perRep.Count)));
                }
                sum.Append('\n');
                Debug.Log("[FlowGuard] " + sc.id + " " + sc.name + " done");
            }
            LastOutput = Write(raw.ToString(), sum.ToString());
            Progress = "Done";
            Running = false;
        }

        string Write(string raw, string summary)
        {
            string msg = "";
            try
            {
                string dir = Application.persistentDataPath;
                File.WriteAllText(Path.Combine(dir, "flowguard-experiments-raw.csv"), raw);
                File.WriteAllText(Path.Combine(dir, "flowguard-experiments-summary.csv"), summary);
                msg = "CSV written to " + dir;
#if UNITY_EDITOR
                // the project lives in digital-twin/unity-project: copy to digital-twin/experiments
                string exp = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", "experiments"));
                Directory.CreateDirectory(exp);
                File.WriteAllText(Path.Combine(exp, "flowguard-experiments-raw-unity.csv"), raw);
                File.WriteAllText(Path.Combine(exp, "flowguard-experiments-summary-unity.csv"), summary);
                msg = "CSV written to " + exp;
#endif
            }
            catch (Exception e) { msg = "Could not write CSV: " + e.Message; }
            Debug.Log("[FlowGuard] " + msg + "\n" + summary);
            return msg;
        }
    }
}
