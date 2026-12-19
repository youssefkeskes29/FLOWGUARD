// FlowGuardBlenderImport.cs  (Editor only)
// FlowGuard > Import Blender Line : puts FG_Factory_Assembled.fbx in the twin scene as "BlenderLine"
// and adds the uGUI ControlPanel. Batch: -executeMethod FlowGuard.EditorTools.FlowGuardBlenderImport.Batch
// Axis note: Blender +X (flow) arrives as Unity -X, so the root is turned 180° about Y and shifted so
// Blender nozzle k (x = (3.5-k)·pitch) lands on LineVisualizer.SlotX(k) (exit stop 0.25 m).
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace FlowGuard.EditorTools
{
    // Materials whose FBX colour has alpha < 1 (IBC shell, liquid, acrylic guards) → URP transparent.
    public class FlowGuardModelPostprocessor : AssetPostprocessor
    {
        void OnPostprocessMaterial(Material m)
        {
            if (!assetPath.Contains("FlowGuard/Models") || !m.HasProperty("_BaseColor")) return;
            if (m.GetColor("_BaseColor").a > 0.99f) return;
            m.SetFloat("_Surface", 1); m.SetFloat("_Blend", 0);
            m.SetOverrideTag("RenderType", "Transparent");
            m.SetInt("_SrcBlend", (int)UnityEngine.Rendering.BlendMode.SrcAlpha);
            m.SetInt("_DstBlend", (int)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            m.SetInt("_ZWrite", 0);
            m.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            // liquid draws before its container
            m.renderQueue = m.name.ToLower().Contains("liquid") ? 2990 : 3000;
        }

        void OnPreprocessModel()
        {
            if (!assetPath.Contains("FlowGuard/Models")) return;
            var mi = (ModelImporter)assetImporter;
            mi.globalScale = 1; mi.useFileScale = true;
            mi.materialImportMode = ModelImporterMaterialImportMode.ImportViaMaterialDescription;
            mi.animationType = ModelImporterAnimationType.None;
            mi.importAnimation = false;
        }
    }

    public static class FlowGuardBlenderImport
    {
        const string Factory = "Assets/FlowGuard/Models/FG_Factory_Assembled.fbx";
        const string ScenePath = "Assets/FlowGuard/Scenes/FlowGuardTwin.unity";
        const float Pitch = 0.0725f, ExitStopX = 0.25f;

        [MenuItem("FlowGuard/Import Blender Line", false, 2)]
        public static void Import()
        {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(Factory);
            if (prefab == null) { Debug.LogError("[FlowGuard] Missing " + Factory + " — copy FlowGuard_Unity_Assets/Models first."); return; }

            var old = GameObject.Find("BlenderLine");
            if (old != null) Object.DestroyImmediate(old);
            var root = new GameObject("BlenderLine");
            root.transform.SetPositionAndRotation(new Vector3(ExitStopX - 3f * Pitch, 0, 0), Quaternion.Euler(0, 180, 0));
            var inst = (GameObject)PrefabUtility.InstantiatePrefab(prefab, root.transform);
            inst.transform.localPosition = Vector3.zero;
            inst.transform.localRotation = Quaternion.identity;

            var boot = Object.FindAnyObjectByType<FlowGuardBootstrap>();
            var host = boot != null ? boot.gameObject : new GameObject("FlowGuard");
            if (host.GetComponent<ControlPanel>() == null) host.AddComponent<ControlPanel>();

            var n1 = inst.transform.Find("NOZZLE_01") ?? FindDeep(inst.transform, "NOZZLE_01");
            Debug.Log("[FlowGuard] Blender line imported. NOZZLE_01 world = " + (n1 ? n1.position.ToString("F4") : "not found")
                      + "  (expected x ≈ " + (ExitStopX - 0.5f * Pitch).ToString("F4") + ")");
            EditorSceneManager.MarkSceneDirty(root.scene);
        }

        static Transform FindDeep(Transform t, string name)
        {
            foreach (Transform c in t) { if (c.name == name) return c; var r = FindDeep(c, name); if (r) return r; }
            return null;
        }

        // Headless Windows player: -executeMethod FlowGuard.EditorTools.FlowGuardBlenderImport.BuildWindows
        [MenuItem("FlowGuard/Build Windows exe", false, 3)]
        public static void BuildWindows()
        {
            string outDir = System.IO.Path.GetFullPath(System.IO.Path.Combine(Application.dataPath, "..", "..", "Builds", "Windows"));
            PlayerSettings.productName = "FlowGuard Twin";
            PlayerSettings.fullScreenMode = FullScreenMode.Windowed;
            PlayerSettings.defaultScreenWidth = 1600; PlayerSettings.defaultScreenHeight = 900;
            PlayerSettings.resizableWindow = true;
            var r = UnityEditor.BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = System.IO.Path.Combine(outDir, "FlowGuardTwin.exe"),
                target = BuildTarget.StandaloneWindows64,
                options = BuildOptions.None
            });
            Debug.Log("[FlowGuard] BUILD " + r.summary.result + " " + r.summary.totalSize / 1048576 + " MB errors=" + r.summary.totalErrors);
            if (Application.isBatchMode) EditorApplication.Exit(r.summary.result == UnityEditor.Build.Reporting.BuildResult.Succeeded ? 0 : 1);
        }

        // Headless: Setup Scene (if missing) → import → save.
        public static void Batch()
        {
            AssetDatabase.Refresh();
            if (AssetDatabase.LoadAssetAtPath<SceneAsset>(ScenePath) == null) FlowGuardMenu.SetupScene();
            EditorSceneManager.OpenScene(ScenePath);
            Import();
            EditorSceneManager.SaveScene(EditorSceneManager.GetActiveScene());
            AssetDatabase.SaveAssets();
            Debug.Log("[FlowGuard] BATCH_IMPORT_OK");
        }
    }
}
