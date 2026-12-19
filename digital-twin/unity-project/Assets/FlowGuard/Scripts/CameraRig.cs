// CameraRig.cs
// Orbit camera with preset views per asset.
//   Right mouse drag (or left drag on empty space) = rotate
//   Middle mouse drag (or Shift + left drag)     = pan
//   Mouse wheel                                   = zoom
//   Left click on a machine part                  = focus it (and tell the dashboard)
// Input is read through IMGUI events (Event.current). This works with BOTH the old Input
// Manager and the new Input System package, so no project setting has to be changed.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;

namespace FlowGuard
{
    public class CameraRig : MonoBehaviour
    {
        public struct View
        {
            public Vector3 pivot; public float distance, yaw, pitch;
            public View(Vector3 p, float d, float y, float pt) { pivot = p; distance = d; yaw = y; pitch = pt; }
        }

        public Camera cam;
        public float smooth = 6f;
        public string currentView = "overview";

        readonly Dictionary<string, View> views = new Dictionary<string, View>();
        View target, now;
        Vector2 downPos; bool dragging; int dragButton;

        void Awake()
        {
            if (cam == null) cam = GetComponent<Camera>();
            if (cam == null) cam = Camera.main;
            // default overview until FlowGuardBootstrap registers the real presets
            target = now = new View(new Vector3(0.3f, 1.0f, 0f), 6.5f, -35f, 25f);
        }

        public void AddView(string id, Vector3 pivot, float distance, float yaw, float pitch)
        {
            views[id] = new View(pivot, distance, yaw, pitch);
        }

        public IEnumerable<string> ViewIds { get { return views.Keys; } }

        /// <summary>Fly to a preset. Unknown ids like "nozzle-6" fall back to "filler", then "overview".</summary>
        public void Focus(string id)
        {
            if (string.IsNullOrEmpty(id)) return;
            View v;
            if (views.TryGetValue(id, out v) || views.TryGetValue(id.StartsWith("nozzle") ? "filler" : "overview", out v))
            {
                target = v; currentView = id;
            }
        }

        public void SnapTo(string id)
        {
            Focus(id);
            now = target;
        }

        void LateUpdate()
        {
            if (cam == null) return;
            float k = 1f - Mathf.Exp(-smooth * Time.unscaledDeltaTime);
            now.pivot = Vector3.Lerp(now.pivot, target.pivot, k);
            now.distance = Mathf.Lerp(now.distance, target.distance, k);
            now.yaw = Mathf.LerpAngle(now.yaw, target.yaw, k);
            now.pitch = Mathf.Lerp(now.pitch, target.pitch, k);
            Quaternion rot = Quaternion.Euler(now.pitch, now.yaw, 0f);
            cam.transform.position = now.pivot - rot * Vector3.forward * now.distance;
            cam.transform.rotation = rot;
        }

        void OnGUI()
        {
            Event e = Event.current;
            if (e == null || cam == null) return;
            GUI.matrix = Matrix4x4.identity; // mouse positions in plain screen pixels (top-left origin)
            var hud = KpiHud.Instance;
            // a click on a uGUI button (control panel, camera bar) must not also orbit the camera or pick a 3D asset
            bool overUi = EventSystem.current != null && EventSystem.current.IsPointerOverGameObject();
            bool overHud = overUi || (hud != null && hud.IsOverHud(e.mousePosition));

            switch (e.type)
            {
                case EventType.MouseDown:
                    if (overHud) return;
                    dragging = true; dragButton = e.button; downPos = e.mousePosition;
                    break;
                case EventType.MouseDrag:
                    if (!dragging) return;
                    Vector2 d = e.delta;
                    bool pan = dragButton == 2 || (dragButton == 0 && e.shift);
                    if (pan)
                    {
                        float s = target.distance * 0.0015f;
                        Quaternion rot = Quaternion.Euler(target.pitch, target.yaw, 0f);
                        target.pivot += rot * new Vector3(-d.x * s, d.y * s, 0f);
                    }
                    else
                    {
                        target.yaw += d.x * 0.3f;
                        target.pitch = Mathf.Clamp(target.pitch + d.y * 0.3f, -5f, 85f);
                    }
                    currentView = "free";
                    e.Use();
                    break;
                case EventType.MouseUp:
                    if (dragging && dragButton == 0 && (e.mousePosition - downPos).magnitude < 4f) Pick(e.mousePosition);
                    dragging = false;
                    break;
                case EventType.ScrollWheel:
                    if (overHud) return;
                    target.distance = Mathf.Clamp(target.distance * (1f + Mathf.Sign(e.delta.y) * 0.1f), 0.4f, 25f);
                    e.Use();
                    break;
            }
        }

        /// <summary>Raycast from the mouse; if a tagged asset is hit, focus it and notify the dashboard.</summary>
        void Pick(Vector2 guiPos)
        {
            // IMGUI y goes down, screen y goes up
            Ray ray = cam.ScreenPointToRay(new Vector3(guiPos.x, Screen.height - guiPos.y, 0f));
            RaycastHit hit;
            if (Physics.Raycast(ray, out hit, 100f))
            {
                var tag = hit.collider.GetComponentInParent<AssetTag>();
                if (tag != null)
                {
                    Focus(tag.assetId);
                    if (TwinController.Instance != null) TwinController.Instance.NotifyAssetClicked(tag.assetId);
                }
            }
        }
    }
}
