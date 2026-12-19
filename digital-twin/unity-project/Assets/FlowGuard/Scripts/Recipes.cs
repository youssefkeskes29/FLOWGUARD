// Recipes.cs — the 16 recipes registered on the HMI and the bottle form
// the twin shows for each. Only STANDARD 650 ML is measured; for the others the volume comes from the name,
// the form from the product type (dish soap / gel = oval, 2-5 L = jerrycan, others = round) and the
// fill time scales with the volume at the same pump speed. All of that is an assumption until measured.
using System.Globalization;
using System.Text.RegularExpressions;

namespace FlowGuard
{
    public enum BottleShape { Round, Oval, Jerrycan }

    public static class Recipes
    {
        public static readonly string[] Names = { "DETERGENT 3L", "CLEANER 700 ML", "POLISH 150 ML", "SPRAY 500", "DISH SOAP 600 ML", "DISH SOAP 900 ML",
            "CLEANER 600 ML", "CLEANER 300 ML", "CLEANER 2 L", "CLEANER 5L", "GEL 400 ML", "GEL 1 L", "STANDARD 650 ML", "SOAP 750 ML", "250 ML", "SPRAY 500 NEW" };

        public static string Active = "STANDARD 650 ML";
        public static int Version;   // bumps on every change, visuals watch it

        public static BottleShape ShapeOf(string n)
        {
            n = n.ToUpperInvariant();
            if (n.Contains("DISH SOAP") || n.StartsWith("GEL")) return BottleShape.Oval;
            if (n.Contains("DETERGENT") || Ml(n) >= 2000) return BottleShape.Jerrycan;
            return BottleShape.Round;
        }

        public static string ShapeName(BottleShape s) { return s == BottleShape.Oval ? "oval" : s == BottleShape.Jerrycan ? "jerrycan" : "round"; }

        /// <summary>Bottle height (m) of each Blender form: the nozzle bell must land on the mouth.</summary>
        public static float Height(BottleShape s) { return s == BottleShape.Oval ? 0.25f : s == BottleShape.Jerrycan ? 0.29f : 0.27f; }

        public static double Ml(string n)
        {
            var m = Regex.Match(n.ToUpperInvariant(), @"(\d+(?:[.,]\d+)?)\s*(ML|L)?\b");
            if (!m.Success) return 650;
            double v = double.Parse(m.Groups[1].Value.Replace(',', '.'), CultureInfo.InvariantCulture);
            return m.Groups[2].Value == "L" ? v * 1000 : v;
        }

        public static void Apply(LineSimulation sim, string name)
        {
            Active = name;
            if (sim != null && sim.Engine != null) sim.Engine.SetRecipe(name, Ml(name));
            Version++;
        }
    }
}
