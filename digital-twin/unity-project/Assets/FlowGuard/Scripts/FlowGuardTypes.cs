// FlowGuardTypes.cs
// Plain data classes that mirror the FlowGuard data contract, plus small helpers:
//  - the seeded random generator (identical to web-preview/engine.js)
//  - JSON helpers (Unity's JsonUtility cannot handle "null" numbers, so we patch them)
// Beginner note: [Serializable] + public fields = JsonUtility can read/write the class.
// Field names MUST stay exactly as in the contract (camelCase), do not rename them.
using System;
using System.Globalization;
using System.Text.RegularExpressions;
using UnityEngine;

namespace FlowGuard
{
    /// <summary>STANDALONE = the twin runs its own simulation. SHADOW = the twin mirrors the live line.</summary>
    public enum RunMode { Standalone, Shadow }

    // LineState
    [Serializable] public class NozzleDto
    {
        public int id; public bool on; public float setpointMl; public float fillPct; public float offsetMm; public bool spill;
        public bool bottle = true;   // false = no bottle under the nozzle (bottle 6 held back by the entry verrin)
    }

    [Serializable] public class StoppersDto { public bool input; public bool middle; public bool output; }   // true = verrin closed (blocks)

    /// <summary>The two photo-cells on the orange hoses: entry counts the 6 bottles, exit sees the first bottle.
    /// FlowGuard adds the sync sensor at slot 6: sync = bottle 6 in place, syncFault = slot 6 empty -> filling blocked.</summary>
    [Serializable] public class SensorsDto
    {
        public bool entry; public bool exit; public int entryCount;
        public bool syncFitted; public bool sync; public bool syncFault;
    }

    [Serializable] public class CountersDto
    {
        public int input; public int output; public int shift; public int total; public int spillsShift;
        public int productLostMlShift;   //  product spilled this shift, in ml (both modes)
    }

    [Serializable] public class IbcDto
    {
        public float levelPct; public float litres;
        public float minutesToEmpty = -1f;   // -1 means "unknown" (JSON null)
        // FlowGuard sensor board on the IBC: product temperature (measured and shown only, no range / alert) + what is left in rows
        public float tempC = -999f;          // -999 means "no probe" (JSON null)
        public int fullCyclesLeft = -1;      // full rows of the recipe still in the IBC, -1 = unknown
        public int lastCycleBottles = -1;    // bottles of the short row after them
        public float leftoverL = -1f;
        // tank logic (FlowGuard): V_remaining, V_usable (L), N_remaining (bottles), N_active (nozzles of the final cycle); -1 = unknown
        public float remainingL = -1f; public float usableL = -1f;
        public int fillableBottles = -1; public int activeNozzles = -1;
        public bool HasTemp { get { return tempC > -100f; } }
    }

    /// <summary>FlowGuard short last row of the IBC. planned = operator must switch nozzles OFF on the HMI; active = being filled.</summary>
    [Serializable] public class LastCycleDto
    {
        public bool planned; public bool active; public int bottles; public int nozzles = 6; public string offLabel = "";
        public bool alert; public int rowsLeft;   // alert = IBC_LAST_CYCLE is on; rowsLeft = full rows still before the short row (early alert)
    }

    /// <summary>Planned drain between the two products of a day (dashboard plan, state CHANGEOVER). JSON null = none.</summary>
    [Serializable] public class ChangeoverDto
    {
        public bool active; public string nextProduct = ""; public float leftMin = -1f;
    }

    [Serializable] public class KpiDto
    {
        public float availability; public float performance; public float quality; public float oee;
        public float bottlesPerHour; public float energyWhPerBottle;
    }

    [Serializable] public class LineStateDto
    {
        public string ts; public string src; public string mode; public string recipe; public string state;
        public string stopReason; public string phase; public float phaseProgress;
        public float pumpSpeed; public float pumpSlowSpeed; public float fillSlowPct;
        public NozzleDto[] nozzles; public StoppersDto stoppers; public CountersDto counters; public IbcDto ibc; public KpiDto kpi;
        // Extra fields (allowed by the contract: unknown fields are ignored by other layers)
        public float phaseFrac;    // 0..1 progress inside the current phase (twin only, used for smooth animation)
        public float shiftTimeS; public int shiftNo; public float airBar; public float vibrationG;
        public SensorsDto sensors;
        public string activity; public float activityElapsedS; public float activityTotalS;   // per-process timer
        public string stopLabel; public float stopRemainingS = -1f;   // running stop (cleaning, IBC change, drain): time left in line seconds, -1 = no stop
        public LastCycleDto lastCycle;   // null / not planned on baseline (no level sensor)
        public ChangeoverDto changeover; // null = no changeover (JSON null is read as an inactive one, see FgJson)
        public float bottleMl;           // bottle volume of the recipe (dashboard), used to time the fill between snapshots
        public ScenarioDto scenario;     //  running scenario; JSON null = none (read as an object with id "")
        public Bottle6Dto bottle6;       //  FlowGuard bottle-6 sensor; JSON null = baseline (read as an object with expected 0)
    }

    /// <summary> scenario. id "" = no scenario.</summary>
    [Serializable] public class ScenarioDto
    {
        public string id = ""; public string mode = ""; public string step = ""; public string title = ""; public string note = ""; public bool done;
        public ScenarioResultDto result = new ScenarioResultDto();   //  JSON null = not known yet (read as spilledMl -1)
        public bool Active { get { return !string.IsNullOrEmpty(id); } }
    }

    /// <summary> outcome of Case 2 (contract section 7.3). spilledMl -1 = not known yet (JSON null).</summary>
    [Serializable] public class ScenarioResultDto
    {
        public float spilledMl = -1f; public float cleaningS; public bool stoppedInTime;
        public bool Known { get { return spilledMl >= 0f; } }
    }

    /// <summary> FlowGuard sensor at the 6th filling position. expected 0 = no sensor (baseline, JSON null).</summary>
    [Serializable] public class Bottle6Dto
    {
        public int expected; public bool detected; public float lateS; public bool alarm;
    }

    // Batch / Alert
    [Serializable] public class BatchDto
    {
        public string ts; public string src; public int batchId; public float cycleS;
        public float[] volumesMl; public float[] offsetsMm; public int[] spilledNozzles; public bool ok;
    }

    [Serializable] public class AlertDto
    {
        public string ts; public string src; public string id; public string severity; public string code;
        public string message; public string asset; public float value = -1f; public float threshold = -1f; public bool acknowledged;
    }

    // Envelopes {"topic","payload"}
    // JsonUtility cannot read "payload" as "any object", so we first read only the topic,
    // then read the whole message again with the class that matches that topic.
    [Serializable] public class TopicOnly { public string topic; }
    [Serializable] public class LineStateEnvelope { public string topic; public LineStateDto payload; }
    [Serializable] public class BatchEnvelope { public string topic; public BatchDto payload; }
    [Serializable] public class AlertEnvelope { public string topic; public AlertDto payload; }

    public static class Topics
    {
        public const string LineState = "flowguard/line/state";
        public const string BatchComplete = "flowguard/batch/complete";
        public const string Alert = "flowguard/alert";
        public const string SimCmd = "flowguard/sim/cmd";
        public const string TwinHeartbeat = "flowguard/twin/heartbeat";   // twin -> dashboard: "I am here, in this mode"
        public const string PodPrefix = "flowguard/pod/";
    }

    // JSON helpers
    public static class FgJson
    {
        static readonly Regex NullNumbers = new Regex("\"(minutesToEmpty|value|threshold|rssi|battery|stopReason|tempC|fullCyclesLeft|lastCycleBottles|leftoverL|remainingL|usableL|fillableBottles|activeNozzles|leftMin|changeover|scenario|bottle6|result)\"\\s*:\\s*null");
        static readonly Regex MinutesMinusOne = new Regex("\"(minutesToEmpty|fullCyclesLeft|lastCycleBottles|leftoverL|remainingL|usableL|fillableBottles|activeNozzles)\":-1(\\.0+)?(?=[,}])");
        static readonly Regex TempUnknown = new Regex("\"tempC\":-999(\\.0+)?(?=[,}])");
        // JsonUtility writes a null object field as a default object: an inactive changeover goes back to null
        static readonly Regex NoChangeover = new Regex("\"changeover\":\\{\"active\":false,\"nextProduct\":\"[^\"]*\",\"leftMin\":-?[0-9.eE+-]+\\}");
        const string ChangeoverNone = "\"changeover\":{\"active\":false,\"nextProduct\":\"\",\"leftMin\":-1}";
        //  scenario and bottle6 are null when inactive (same trick as changeover: null in, inactive default object out, and back)
        static readonly Regex NoScenario = new Regex("\"scenario\":\\{\"id\":\"\",\"mode\":\"\",\"step\":\"\",\"title\":\"\",\"note\":\"\",\"done\":false,\"result\":\\{\"spilledMl\":-1(\\.0+)?,\"cleaningS\":0(\\.0+)?,\"stoppedInTime\":false\\}\\}");
        static readonly Regex NoResult = new Regex("\"result\":\\{\"spilledMl\":-1(\\.0+)?,\"cleaningS\":0(\\.0+)?,\"stoppedInTime\":false\\}");
        const string ResultNone = "\"result\":{\"spilledMl\":-1,\"cleaningS\":0,\"stoppedInTime\":false}";
        static readonly Regex NoBottle6 = new Regex("\"bottle6\":\\{\"expected\":0,\"detected\":false,\"lateS\":0(\\.0+)?,\"alarm\":false\\}");
        const string ScenarioNone = "\"scenario\":{\"id\":\"\",\"mode\":\"\",\"step\":\"\",\"title\":\"\",\"note\":\"\",\"done\":false," + ResultNone + "}";
        const string Bottle6None = "\"bottle6\":{\"expected\":0,\"detected\":false,\"lateS\":0,\"alarm\":false}";

        /// <summary>Replace JSON nulls that JsonUtility cannot read with safe values.</summary>
        public static string Sanitize(string json)
        {
            if (string.IsNullOrEmpty(json)) return json;
            return NullNumbers.Replace(json, m =>
            {
                string k = m.Groups[1].Value;
                if (k == "stopReason") return "\"stopReason\":\"\"";
                if (k == "tempC") return "\"tempC\":-999";
                if (k == "changeover") return ChangeoverNone;
                if (k == "scenario") return ScenarioNone;
                if (k == "bottle6") return Bottle6None;
                if (k == "result") return ResultNone;
                return "\"" + k + "\":-1";
            });
        }

        /// <summary>Turn our "-1 / -999 = unknown" back into JSON null so the dashboard sees the contract shape.</summary>
        public static string Restore(string json)
        {
            json = MinutesMinusOne.Replace(json, m => "\"" + m.Groups[1].Value + "\":null");
            json = NoChangeover.Replace(json, "\"changeover\":null");
            json = NoScenario.Replace(json, "\"scenario\":null");
            json = NoResult.Replace(json, "\"result\":null");
            json = NoBottle6.Replace(json, "\"bottle6\":null");
            return TempUnknown.Replace(json, "\"tempC\":null");
        }

        /// <summary>Wrap a payload JSON into {"topic":"...","payload":...}.</summary>
        public static string Envelope(string topic, string payloadJson)
        {
            return "{\"topic\":\"" + topic + "\",\"payload\":" + payloadJson + "}";
        }

        /// <summary>Read a string or number field from flat JSON, e.g. GetField(json,"type"). Returns null if absent.</summary>
        public static string GetField(string json, string key)
        {
            if (string.IsNullOrEmpty(json)) return null;
            var m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*(\"((?:[^\"\\\\]|\\\\.)*)\"|(-?[0-9.eE+-]+)|true|false)");
            if (!m.Success) return null;
            if (m.Groups[2].Success && m.Groups[1].Value.StartsWith("\"")) return m.Groups[2].Value;
            if (m.Groups[3].Success && m.Groups[3].Value.Length > 0) return m.Groups[3].Value;
            return m.Groups[1].Value; // true / false
        }

        public static float GetFloat(string json, string key, float fallback)
        {
            var s = GetField(json, key);
            float v;
            return s != null && float.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out v) ? v : fallback;
        }

        /// <summary>ISO-8601 UTC timestamp, independent of the PC language (French PCs use commas!).</summary>
        public static string NowIso()
        {
            return DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
        }

        public static string Escape(string s)
        {
            return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");
        }
    }

    // Seeded random stream
    /// <summary>
    /// mulberry32 generator. Same numbers as web-preview/engine.js for the same seed,
    /// so the Unity twin and the browser preview replay the same "day" at the factory.
    /// </summary>
    public sealed class Mulberry32
    {
        uint s;
        public Mulberry32(uint seed) { s = seed; }

        /// <summary>Uniform number in [0,1).</summary>
        public double Next()
        {
            unchecked
            {
                s += 0x6D2B79F5u;
                uint t = s;
                t = (t ^ (t >> 15)) * (t | 1u);
                t = t ^ (t + (t ^ (t >> 7)) * (t | 61u));
                return (t ^ (t >> 14)) / 4294967296.0;
            }
        }

        /// <summary>Normal (Gaussian) number. Always consumes exactly 2 draws.</summary>
        public double Gauss(double mean, double sd)
        {
            double u1 = 1.0 - Next(), u2 = Next();
            return mean + sd * Math.Sqrt(-2.0 * Math.Log(u1)) * Math.Cos(2.0 * Math.PI * u2);
        }

        /// <summary>Exponential waiting time with the given mean.</summary>
        public double Expo(double mean) { return -mean * Math.Log(1.0 - Next()); }
    }
}
