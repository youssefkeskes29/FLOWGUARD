// FlowGuardBridge.jslib
// -----------------------------------------------------------------------------
// Browser side of TwinBridge.cs, used ONLY in WebGL builds.
// Unity copies this code into the build; C# calls these functions via [DllImport("__Internal")].
//  - opens a browser WebSocket to the dashboard backend (ws://<page host>/ws by default,
//    or ?ws=ws://host:port/ws in the page URL) and reconnects every 3 s,
//  - listens to window.postMessage from the dashboard page that embeds the twin in an <iframe>,
//  - forwards everything to Unity with SendMessage("TwinBridge", "OnWsMessage" | "OnHostMessage", text),
//  - lets Unity post messages to the parent page (window.parent.postMessage).
// -----------------------------------------------------------------------------
mergeInto(LibraryManager.library, {

  FG_Init: function (goNamePtr) {
    var go = UTF8ToString(goNamePtr);
    if (!window.__fgBridge) window.__fgBridge = { ws: null, want: false, url: '', timer: null, listening: false, go: go };
    var b = window.__fgBridge;
    b.go = go;
    // Call into Unity. SendMessage exists inside the Unity framework scope; Module['SendMessage'] is the fallback.
    b.toUnity = function (method, text) {
      try {
        if (typeof SendMessage === 'function') SendMessage(b.go, method, text);
        else if (typeof Module !== 'undefined' && Module['SendMessage']) Module['SendMessage'](b.go, method, text);
        else if (window.unityInstance) window.unityInstance.SendMessage(b.go, method, text);
      } catch (e) { console.warn('[FlowGuard] SendMessage failed', e); }
    };
    if (!b.listening) {
      b.listening = true;
      window.addEventListener('message', function (ev) {
        var d = ev.data;
        if (!d || typeof d !== 'object' || typeof d.type !== 'string') return;
        // accept only same origin or localhost pages (the dashboard)
        var o = ev.origin || '';
        var ok = o === window.location.origin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
        if (!ok) return;
        b.toUnity('OnHostMessage', JSON.stringify(d));
      });
    }
  },

  FG_Connect: function (urlPtr) {
    var b = window.__fgBridge;
    if (!b) return;
    var url = UTF8ToString(urlPtr);
    if (!url) {
      var q = new URLSearchParams(window.location.search).get('ws');
      if (q) url = q;
      else if (window.location.protocol === 'http:' || window.location.protocol === 'https:')
        url = (window.location.protocol === 'https:' ? 'wss://' : 'ws://') + window.location.host + '/ws';
      else url = 'ws://localhost:4000/ws';
    }
    b.url = url; b.want = true;
    var open = function () {
      if (!b.want) return;
      try { b.ws = new WebSocket(b.url); } catch (e) { b.timer = setTimeout(open, 3000); return; }
      b.ws.onopen = function () { b.toUnity('OnWsOpen', b.url); };
      b.ws.onmessage = function (ev) { if (typeof ev.data === 'string') b.toUnity('OnWsMessage', ev.data); };
      b.ws.onclose = function () {
        b.toUnity('OnWsClose', '');
        b.ws = null;
        if (b.want) b.timer = setTimeout(open, 3000);
      };
      b.ws.onerror = function () { /* onclose follows */ };
    };
    if (b.ws) { try { b.ws.onclose = null; b.ws.close(); } catch (e) {} b.ws = null; }
    if (b.timer) { clearTimeout(b.timer); b.timer = null; }
    open();
  },

  FG_Send: function (msgPtr) {
    var b = window.__fgBridge;
    if (b && b.ws && b.ws.readyState === 1) b.ws.send(UTF8ToString(msgPtr));
  },

  FG_Close: function () {
    var b = window.__fgBridge;
    if (!b) return;
    b.want = false;
    if (b.timer) { clearTimeout(b.timer); b.timer = null; }
    if (b.ws) { try { b.ws.close(); } catch (e) {} b.ws = null; }
  },

  FG_PostToParent: function (jsonPtr) {
    var s = UTF8ToString(jsonPtr);
    try {
      if (window.parent && window.parent !== window) window.parent.postMessage(JSON.parse(s), '*');
    } catch (e) { console.warn('[FlowGuard] postMessage failed', e); }
  }
});
