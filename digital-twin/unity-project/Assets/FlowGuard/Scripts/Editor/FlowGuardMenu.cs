// FlowGuardMenu.cs  (Editor only - must stay inside a folder named "Editor")
// Adds a "FlowGuard" menu to the Unity menu bar:
//   FlowGuard > Setup Scene                    : creates + saves the twin scene in one click
//   FlowGuard > Build WebGL to WebGLBuild       : builds into digital-twin/WebGLBuild
//   FlowGuard > Build WebGL (development)       : same, with readable errors in the browser console
//   FlowGuard > Apply WebGL Player Settings     : compression, run in background...
//   FlowGuard > Open WebGLBuild folder / Open experiments folder
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace FlowGuard.EditorTools
{
    public static class FlowGuardMenu
    {
        const string Root = "Assets/FlowGuard";
        const string MatPath = "Assets/FlowGuard/Materials/FG_Base.mat";
        const string ScenePath = "Assets/FlowGuard/Scenes/FlowGuardTwin.unity";

        static string BuildDir { get { return Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", "WebGLBuild")); } }
        static string ExperimentsDir { get { return Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", "experiments")); } }

        [MenuItem("FlowGuard/Setup Scene", false, 1)]
        public static void SetupScene()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;

            EnsureFolder("Assets", "FlowGuard");
            EnsureFolder(Root, "Materials");
            EnsureFolder(Root, "Scenes");

            // 1) a material asset with the URP Lit shader (keeps the shader inside WebGL builds)
            var mat = AssetDatabase.LoadAssetAtPath<Material>(MatPath);
            if (mat == null)
            {
                Shader sh = Shader.Find("Universal Render Pipeline/Lit");
                if (sh == null)
                {
                    Debug.LogWarning("[FlowGuard] URP Lit shader not found. Is this a 'Universal 3D' project? Falling back to Standard.");
                    sh = Shader.Find("Standard");
                }
                mat = new Material(sh);
                mat.name = "FG_Base";
                AssetDatabase.CreateAsset(mat, MatPath);
            }

            // 2) a new scene with a camera + light, and one GameObject with the bootstrap
            var scene = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            var go = new GameObject("FlowGuard");
            var boot = go.AddComponent<FlowGuardBootstrap>();
            boot.baseMaterial = mat;
            EditorSceneManager.MarkSceneDirty(scene);
            EditorSceneManager.SaveScene(scene, ScenePath);

            // 3) this scene is the only scene of the build
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            ApplyPlayerSettings();
            AssetDatabase.SaveAssets();
            Selection.activeGameObject = go;

            EditorUtility.DisplayDialog("FlowGuard",
                "Scene created: " + ScenePath + "\n\nPress the Play button (top centre). The line is built automatically.", "OK");
        }

        [MenuItem("FlowGuard/Apply WebGL Player Settings", false, 2)]
        public static void ApplyPlayerSettings()
        {
            PlayerSettings.companyName = "FlowGuard";
            PlayerSettings.productName = "FlowGuard Twin";
            PlayerSettings.runInBackground = true;   // keep simulating when the dashboard has focus
            // Gzip + decompression fallback = works on ANY web server without special headers.
            // (Brotli is smaller but needs Content-Encoding headers and HTTPS; see UNITY-WEBGL-INTEGRATION.md)
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Gzip;
            PlayerSettings.WebGL.decompressionFallback = true;
            PlayerSettings.WebGL.dataCaching = false;   // avoid stale builds while developing
            PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly;
            Debug.Log("[FlowGuard] WebGL player settings applied (Gzip + decompression fallback, run in background).");
        }

        [MenuItem("FlowGuard/Build WebGL to WebGLBuild", false, 20)]
        public static void BuildRelease() { Build(false); }

        [MenuItem("FlowGuard/Build WebGL (development)", false, 21)]
        public static void BuildDev() { Build(true); }

        static void Build(bool development)
        {
            if (!File.Exists(Path.Combine(Path.GetDirectoryName(Application.dataPath), ScenePath)))
            {
                EditorUtility.DisplayDialog("FlowGuard", "Run FlowGuard > Setup Scene first.", "OK");
                return;
            }
            if (!BuildPipeline.IsBuildTargetSupported(BuildTargetGroup.WebGL, BuildTarget.WebGL))
            {
                EditorUtility.DisplayDialog("FlowGuard",
                    "The 'Web / WebGL Build Support' module is not installed for this Unity version.\n\n" +
                    "Unity Hub > Installs > (your version) > gear icon > Add modules > Web Build Support.", "OK");
                return;
            }
            if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.WebGL)
            {
                bool sw = EditorUtility.DisplayDialog("FlowGuard",
                    "The active platform is not Web/WebGL yet. Switch now? (first time takes several minutes)\n\nAfter the switch, run the Build menu again.", "Switch", "Cancel");
                if (sw) EditorUserBuildSettings.SwitchActiveBuildTarget(BuildTargetGroup.WebGL, BuildTarget.WebGL);
                return;
            }
            ApplyPlayerSettings();
            Directory.CreateDirectory(BuildDir);
            var opts = new BuildPlayerOptions();
            opts.scenes = new[] { ScenePath };
            opts.locationPathName = BuildDir;
            opts.target = BuildTarget.WebGL;
            opts.options = development ? BuildOptions.Development : BuildOptions.None;
            BuildReport report = BuildPipeline.BuildPlayer(opts);
            var sum = report.summary;
            if (sum.result == BuildResult.Succeeded)
            {
                EditorUtility.DisplayDialog("FlowGuard", "WebGL build OK (" + (sum.totalSize / (1024 * 1024)) + " MB) in\n" + BuildDir +
                    "\n\nOpen http://localhost:4000/twin/ (dashboard backend running) to test.", "OK");
                EditorUtility.RevealInFinder(Path.Combine(BuildDir, "index.html"));
            }
            else
            {
                EditorUtility.DisplayDialog("FlowGuard", "Build " + sum.result + " with " + sum.totalErrors + " error(s). See the Console window.", "OK");
            }
        }

        [MenuItem("FlowGuard/Open WebGLBuild folder", false, 40)]
        public static void OpenBuildFolder() { Directory.CreateDirectory(BuildDir); EditorUtility.RevealInFinder(BuildDir); }

        [MenuItem("FlowGuard/Open experiments folder", false, 41)]
        public static void OpenExperiments() { Directory.CreateDirectory(ExperimentsDir); EditorUtility.RevealInFinder(ExperimentsDir); }

        static void EnsureFolder(string parent, string name)
        {
            if (!AssetDatabase.IsValidFolder(parent + "/" + name)) AssetDatabase.CreateFolder(parent, name);
        }
    }
}
