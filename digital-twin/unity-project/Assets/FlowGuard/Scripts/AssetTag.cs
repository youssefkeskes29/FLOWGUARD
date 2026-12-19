// AssetTag.cs
// Marks a 3D object as a named asset of the line ("nozzle-6", "ibc", "pump"...).
//  - clicking it in Play mode focuses the camera and tells the dashboard (assetClicked),
//  - its label is drawn on screen by KpiHud (no fonts or UI setup needed).
// Asset ids match the "asset" field of Alert messages in DATA-CONTRACT.md.
using System.Collections.Generic;
using UnityEngine;

namespace FlowGuard
{
    public class AssetTag : MonoBehaviour
    {
        public static readonly List<AssetTag> All = new List<AssetTag>();

        public string assetId = "overview";
        public string label = "";
        [Tooltip("Where the label floats, relative to this object (metres).")]
        public Vector3 labelOffset = new Vector3(0f, 0.3f, 0f);
        public bool showLabel = true;
        [Tooltip("Optional live text added under the label (set by visual scripts).")]
        public string liveText = "";
        public Color labelColor = Color.white;

        void OnEnable() { if (!All.Contains(this)) All.Add(this); }
        void OnDisable() { All.Remove(this); }

        string shownLive, display;
        /// <summary>label + live text, rebuilt only when the live text changes (KpiHud draws it every OnGUI).</summary>
        public string Display
        {
            get
            {
                if (display == null || !ReferenceEquals(shownLive, liveText))
                {
                    shownLive = liveText;
                    display = string.IsNullOrEmpty(liveText) ? label : label + "\n" + liveText;
                }
                return display;
            }
        }

        public Vector3 LabelWorldPosition { get { return transform.position + labelOffset; } }
    }
}
