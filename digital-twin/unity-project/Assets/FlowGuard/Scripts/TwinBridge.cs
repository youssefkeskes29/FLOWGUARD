// TwinBridge.cs
// Connects the twin to the outside world:
//   1. WebSocket ws://localhost:4000/ws (dashboard backend) -> live line data for SHADOW mode,
//      and our own src="twin" output going back.
//   2. The dashboard page (when the WebGL build runs inside the dashboard <iframe>):
//      window.postMessage({type:"focusAsset", asset:"nozzle-6"}) etc.
//
// Two implementations, chosen automatically at compile time:
//   * Unity Editor / Windows player : System.Net.WebSockets.ClientWebSocket on a background
//     task. Received text goes into a thread-safe queue that Update() empties on the main
//     thread (Unity objects may only be touched from the main thread).
//   * WebGL build                   : threads/sockets do not exist in the browser, so the
//     plugin Plugins/WebGL/FlowGuardBridge.jslib opens a browser WebSocket and listens to
//     postMessage, then calls back into Unity with SendMessage("TwinBridge", ...).
//
// IMPORTANT: the GameObject holding this component MUST be named "TwinBridge"
// (the .jslib calls SendMessage on that name). FlowGuardBootstrap does it for you.
using System;
using System.Collections.Generic;
using UnityEngine;
#if UNITY_WEBGL && !UNITY_EDITOR
using System.Runtime.InteropServices;
#else
using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
#endif

namespace FlowGuard
{
    public class TwinBridge : MonoBehaviour
    {
        [Tooltip("Leave empty in WebGL to use the page's own host (ws://<host>/ws). Editor default: ws://localhost:4000/ws")]
        public string wsUrl = "ws://localhost:4000/ws";
        [Tooltip("Connect automatically when the scene starts.")]
        public bool connectOnStart = true;
        [Tooltip("In STANDALONE mode, also obey flowguard/sim/cmd messages relayed by the backend (dashboard buttons).")]
        public bool followSimCommands = true;
        [Tooltip("Print every message in the Console (debugging).")]
        public bool verbose = false;

        public bool Connected { get; private set; }
        public int MessagesReceived { get; private set; }
        public string LastError { get; private set; }

        TwinController ctrl;

        void Start()
        {
            ctrl = TwinController.Instance != null ? TwinController.Instance : FindFirstObjectByType<TwinController>();
            if (gameObject.name != "TwinBridge")
                Debug.LogWarning("[FlowGuard] TwinBridge GameObject should be named 'TwinBridge' for the WebGL plugin. Renaming it.");
            gameObject.name = "TwinBridge";
#if UNITY_WEBGL && !UNITY_EDITOR
            FG_Init(gameObject.name);
#endif
            if (connectOnStart) Connect();
        }

        //  Shared message handling (both implementations end up here, main thread)

        /// <summary>A text message from the WebSocket: {"topic": "...", "payload": {...}}.</summary>
        public void OnWsMessage(string json)
        {
            MessagesReceived++;
            if (verbose) Debug.Log("[FlowGuard] WS <- " + json);
            if (ctrl == null) ctrl = TwinController.Instance;
            if (ctrl == null || string.IsNullOrEmpty(json)) return;
            try
            {
                string clean = FgJson.Sanitize(json);
                var head = JsonUtility.FromJson<TopicOnly>(clean);
                if (head == null || string.IsNullOrEmpty(head.topic)) return;
                string topic = head.topic;
                if (topic == Topics.LineState)
                    ctrl.OnLiveState(JsonUtility.FromJson<LineStateEnvelope>(clean).payload);
                else if (topic == Topics.BatchComplete)
                    ctrl.OnLiveBatch(JsonUtility.FromJson<BatchEnvelope>(clean).payload);
                else if (topic == Topics.Alert)
                    ctrl.OnLiveAlert(JsonUtility.FromJson<AlertEnvelope>(clean).payload);
                else if (topic == Topics.SimCmd && followSimCommands && ctrl.runMode == RunMode.Standalone)
                    ApplySimCommand(json);
                else if (topic.StartsWith(Topics.PodPrefix))
                {
                    // FlowGuard sensors (sync-bottle6, level-ibc) arrive inside the LineState; nothing extra to read here
                }
                // other topics are ignored (forward compatible)
            }
            catch (Exception e)
            {
                LastError = e.Message;
                Debug.LogWarning("[FlowGuard] Could not read message: " + e.Message);
            }
        }

        /// <summary>A message from the dashboard page (window.postMessage). JSON like {"type":"focusAsset","asset":"nozzle-6"}.</summary>
        public void OnHostMessage(string json)
        {
            if (verbose) Debug.Log("[FlowGuard] host <- " + json);
            if (ctrl == null) ctrl = TwinController.Instance;
            if (ctrl == null) return;
            string type = FgJson.GetField(json, "type");
            switch (type)
            {
                case "focusAsset": ctrl.FocusAsset(FgJson.GetField(json, "asset")); break;
                case "setMode": if (ctrl.sim != null) ctrl.sim.SetMode(FgJson.GetField(json, "mode")); break;
                case "setRunMode": ctrl.SetRunMode(FgJson.GetField(json, "runMode")); break;
                case "injectFault": if (ctrl.sim != null) ctrl.sim.Inject(FgJson.GetField(json, "fault")); break;
                case "setSpeed": if (ctrl.sim != null) ctrl.sim.SetSpeed(FgJson.GetFloat(json, "speed", 1f)); break;
                case "reset": if (ctrl.sim != null) ctrl.sim.ResetSim(); break;
                case "simCmd": ApplySimCommand(json); break;
                case "ping": ctrl.PostToHost("pong", "{}"); break;
            }
        }

        /// <summary>Accepts a SimCommand {"cmd":"INJECT_FAULT","arg":"MISALIGN"} (possibly nested in an envelope).</summary>
        void ApplySimCommand(string json)
        {
            if (ctrl == null || ctrl.sim == null) return;
            string cmd = FgJson.GetField(json, "cmd");
            string arg = FgJson.GetField(json, "arg");
            if (string.IsNullOrEmpty(cmd)) return;
            if (cmd == "SET_SPEED") { ctrl.sim.SetSpeed(FgJson.GetFloat(json, "arg", 1f)); return; }
            ctrl.sim.Engine.Command(cmd, arg);
        }

        public void OnWsOpen(string url) { Connected = true; LastError = null; Debug.Log("[FlowGuard] WebSocket connected: " + url); }
        public void OnWsClose(string reason) { if (Connected) Debug.Log("[FlowGuard] WebSocket closed " + reason); Connected = false; }

        /// <summary>Heartbeat and commands: sent in every run mode (the dashboard shows the twin as connected).</summary>
        public void SendAlways(string topic, string payloadJson)
        {
            if (!Connected) return;
            SendRaw(FgJson.Envelope(topic, payloadJson));
        }

        /// <summary>Ask the dashboard to run a SimCommand on the FlowGuard line (scenario, speed, reset) when linked.</summary>
        public void SendCommand(string cmd, string arg)
        {
            SendAlways(Topics.SimCmd, "{\"src\":\"twin\",\"cmd\":\"" + FgJson.Escape(cmd) + "\",\"arg\":" + (arg == null ? "null" : "\"" + FgJson.Escape(arg) + "\"") + "}");
        }

        /// <summary>Send {"topic":..., "payload":...} to the backend (it may re-broadcast src=twin data).</summary>
        public void SendEnvelope(string topic, string payloadJson)
        {
            if (!Connected) return;
            if (ctrl != null && ctrl.runMode == RunMode.Shadow) return; // never echo in SHADOW mode
            SendRaw(FgJson.Envelope(topic, payloadJson));
        }

#if UNITY_WEBGL && !UNITY_EDITOR
        //  WebGL implementation (browser does the networking, see FlowGuardBridge.jslib)
        [DllImport("__Internal")] static extern void FG_Init(string gameObjectName);
        [DllImport("__Internal")] static extern void FG_Connect(string url);
        [DllImport("__Internal")] static extern void FG_Send(string message);
        [DllImport("__Internal")] static extern void FG_Close();
        [DllImport("__Internal")] static extern void FG_PostToParent(string json);

        public void Connect() { FG_Connect(wsUrl == "ws://localhost:4000/ws" ? "" : (wsUrl ?? "")); }
        public void Disconnect() { FG_Close(); Connected = false; }
        void SendRaw(string msg) { FG_Send(msg); }
        public void PostToParent(string json) { FG_PostToParent(json); }
        void OnDestroy() { FG_Close(); }
#else
        //  Editor / desktop implementation (ClientWebSocket on a background task)
        readonly ConcurrentQueue<string> inbox = new ConcurrentQueue<string>();
        readonly ConcurrentQueue<string> outbox = new ConcurrentQueue<string>();
        CancellationTokenSource cts;
        const string OpenMarker = "\u0001open";
        const string CloseMarker = "\u0001close";

        public void Connect()
        {
            Disconnect();
            // -fgoffline: run the twin alone (no dashboard), e.g. for a demo or a test of the FlowGuard scenarios
            if (System.Array.IndexOf(System.Environment.GetCommandLineArgs(), "-fgoffline") >= 0) { Debug.Log("[FlowGuard] offline: dashboard link off"); return; }
            cts = new CancellationTokenSource();
            var token = cts.Token;
            string url = string.IsNullOrEmpty(wsUrl) ? "ws://localhost:4000/ws" : wsUrl;
            Task.Run(() => ConnectLoop(url, token));
        }

        public void Disconnect()
        {
            if (cts != null) { cts.Cancel(); cts.Dispose(); cts = null; }
            Connected = false;
        }

        void SendRaw(string msg)
        {
            if (outbox.Count < 200) outbox.Enqueue(msg); // drop if the backend is not reading
        }

        /// <summary>No parent page outside WebGL: nothing to do.</summary>
        public void PostToParent(string json) { }

        void Update()
        {
            // Empty the inbox on the main thread (max 200 messages per frame).
            string msg; int n = 0;
            while (n++ < 200 && inbox.TryDequeue(out msg))
            {
                if (msg.StartsWith(OpenMarker)) OnWsOpen(msg.Substring(OpenMarker.Length));
                else if (msg.StartsWith(CloseMarker)) OnWsClose(msg.Substring(CloseMarker.Length));
                else OnWsMessage(msg);
            }
        }

        void OnDestroy() { Disconnect(); }
        void OnApplicationQuit() { Disconnect(); }

        async Task ConnectLoop(string url, CancellationToken token)
        {
            while (!token.IsCancellationRequested)
            {
                var ws = new ClientWebSocket();
                try
                {
                    await ws.ConnectAsync(new Uri(url), token);
                    inbox.Enqueue(OpenMarker + url);
                    var sendTask = SendLoop(ws, token);
                    var buffer = new byte[64 * 1024];
                    var acc = new System.IO.MemoryStream();   // bytes of a message split over several frames (decode once: no broken UTF-8 like "°")
                    while (ws.State == WebSocketState.Open && !token.IsCancellationRequested)
                    {
                        var seg = new ArraySegment<byte>(buffer);
                        WebSocketReceiveResult r = await ws.ReceiveAsync(seg, token);
                        if (r.MessageType == WebSocketMessageType.Close) break;
                        if (r.EndOfMessage && acc.Length == 0) { inbox.Enqueue(Encoding.UTF8.GetString(buffer, 0, r.Count)); continue; }
                        acc.Write(buffer, 0, r.Count);
                        if (r.EndOfMessage) { inbox.Enqueue(Encoding.UTF8.GetString(acc.GetBuffer(), 0, (int)acc.Length)); acc.SetLength(0); }
                    }
                    await sendTask;
                }
                catch (Exception e)
                {
                    if (!token.IsCancellationRequested) LastError = e.Message; // backend not running yet: normal
                }
                finally
                {
                    try { if (ws.State == WebSocketState.Open) ws.Abort(); } catch (Exception) { }
                    ws.Dispose();
                    inbox.Enqueue(CloseMarker);
                }
                try { await Task.Delay(3000, token); } catch (Exception) { return; } // retry every 3 s
            }
        }

        async Task SendLoop(ClientWebSocket ws, CancellationToken token)
        {
            try
            {
                while (ws.State == WebSocketState.Open && !token.IsCancellationRequested)
                {
                    string msg;
                    if (outbox.TryDequeue(out msg))
                    {
                        var bytes = Encoding.UTF8.GetBytes(msg);
                        await ws.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, token);
                    }
                    else await Task.Delay(50, token);
                }
            }
            catch (Exception) { /* socket closed: ConnectLoop reconnects */ }
        }
#endif
    }
}
