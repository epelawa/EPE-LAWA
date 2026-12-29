import { VIDEO_DISPLAY_HTML, VIDEO_DISPLAY_SCRIPT, VIDEO_DISPLAY_STYLE } from "../../live/video-display";

/**
 * The in-app Live studio's camera page. It runs inside a WebView (Android's
 * Chromium has full WebRTC), because Cloudflare takes camera broadcasts over
 * WHIP — a single HTTPS request with a WebRTC offer — and the WebView can do
 * that with no extra native library.
 *
 * The page only handles media: the BACK camera (never the front one), the WHIP
 * connection with automatic reconnects, pause (black picture and silence), the
 * recording kept on the phone and its resumable upload. Everything that needs the
 * member's session (preparing, Go live, the WHIP address, upload addresses) is done
 * by the React Native screen, which talks to the page with small JSON messages:
 *
 *   app → page: start | connect {url} | pause | resume | record {on} | stop | finish-recording | upload {index,url} | discard
 *   page → app: ready | camera {on, error?} | link {state, kbps?} | recording {bytes} | recorded {parts:[bytes]} | uploaded {index} | upload-progress {index,fraction} | upload-failed {index,message}
 *
 * Loaded with baseUrl https://epelawa.com so getUserMedia has the secure origin it requires.
 */
export const STUDIO_BASE_URL = "https://epelawa.com/app-studio";

export type StudioCommand =
  | { type: "start"; quality: StudioQuality }
  | { type: "connect"; url: string }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "record"; on: boolean; fresh?: boolean }
  | { type: "mic"; on: boolean }
  | { type: "stop" }
  | { type: "finish-recording" }
  | { type: "upload"; index: number; url: string }
  | { type: "discard" };

export type StudioEvent =
  | { type: "ready" }
  | { type: "camera"; on: boolean; error?: string }
  | { type: "link"; state: "idle" | "connecting" | "connected" | "reconnecting" | "failed"; kbps?: number }
  | { type: "recording"; bytes: number }
  | { type: "recorded"; parts: number[] }
  | { type: "upload-progress"; index: number; fraction: number }
  | { type: "uploaded"; index: number }
  | { type: "upload-failed"; index: number; message: string };

export type StudioQuality = "saver" | "standard";

/** JavaScript that hands one command to the page (for WebView.injectJavaScript). */
export function commandScript(command: StudioCommand): string {
  return `window.__studio && window.__studio(${JSON.stringify(JSON.stringify(command))}); true;`;
}

/** Parses a message from the page; anything unexpected is ignored. */
export function parseStudioEvent(raw: string): StudioEvent | null {
  try {
    const value = JSON.parse(raw) as { type?: unknown };
    const known = ["ready", "camera", "link", "recording", "recorded", "upload-progress", "uploaded", "upload-failed"];
    return value && typeof value.type === "string" && known.includes(value.type) ? (value as StudioEvent) : null;
  } catch {
    return null;
  }
}

const SCRIPT = String.raw`
(function () {
  "use strict";
  var QUALITY = {
    saver: { w: 640, h: 360, fps: 24, send: 700000, rec: 500000 },
    standard: { w: 1280, h: 720, fps: 30, send: 1800000, rec: 1000000 }
  };
  var video = document.getElementById("v");
  var note = document.getElementById("n");
  var stream = null, pc = null, resource = null, whipUrl = null, quality = "standard";
  var wanted = false, attempts = 0, paused = false, micOn = true, statsTimer = null;
  var recorder = null, recordOn = false, chunks = [], parts = [], recBytes = 0, stopWaiters = [];
  // Each connect, stop and start gets a new number; a late answer from an older one is thrown away.
  var session = 0;
  var DELAYS = [1500, 3000, 6000, 10000, 15000];

  function send(message) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) {}
  }
  function say(text) { note.textContent = text || ""; note.style.display = text ? "grid" : "none"; }

  function sideConstraints(strict) {
    var q = QUALITY[quality];
    return {
      // Back camera only: the presenter films the scene. strict first so a phone never
      // hands back the front camera; only a device without a back camera falls back.
      video: { facingMode: strict ? { exact: "environment" } : { ideal: "environment" }, width: { ideal: q.w }, height: { ideal: q.h }, frameRate: { ideal: q.fps, max: 30 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    };
  }

  function explain(error) {
    var name = error && error.name;
    if (name === "NotAllowedError" || name === "SecurityError") return "Camera or microphone permission was refused. Allow both for EPE LAWA in your phone settings.";
    if (name === "NotFoundError" || name === "OverconstrainedError") return "This phone has no back camera the app can use.";
    if (name === "NotReadableError" || name === "AbortError") return "The camera did not start. Close the phone's camera app or video calls, then press Start camera again.";
    return "The camera could not start. Press Start camera again.";
  }

  function stopTracks() {
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
    video.srcObject = null;
  }

  function startCamera(q) {
    quality = q === "saver" ? "saver" : "standard";
    // Release any camera this page still holds: phones open only one at a time.
    stopTracks();
    say("Starting the back camera…");
    return navigator.mediaDevices.getUserMedia(sideConstraints(true)).catch(function (error) {
      if (error && (error.name === "OverconstrainedError" || error.name === "NotFoundError")) return navigator.mediaDevices.getUserMedia(sideConstraints(false));
      throw error;
    }).then(function (media) {
      stream = media;
      applyEnabled();
      video.srcObject = media;
      video.play().catch(function () {});
      say("");
      send({ type: "camera", on: true });
    }).catch(function (error) {
      say(explain(error));
      send({ type: "camera", on: false, error: explain(error) });
    });
  }

  function applyEnabled() {
    if (!stream) return;
    stream.getVideoTracks().forEach(function (t) { t.enabled = !paused; });
    stream.getAudioTracks().forEach(function (t) { t.enabled = !paused && micOn; });
  }

  function gathered(peer) {
    if (peer.iceGatheringState === "complete") return Promise.resolve();
    return new Promise(function (resolve) {
      var timer = setTimeout(done, 2500);
      function check() { if (peer.iceGatheringState === "complete") done(); }
      function done() { clearTimeout(timer); peer.removeEventListener("icegatheringstatechange", check); resolve(); }
      peer.addEventListener("icegatheringstatechange", check);
    });
  }

  function rank(codec) {
    var mime = codec.mimeType.toLowerCase(), fmtp = codec.sdpFmtpLine || "";
    if (mime === "video/vp8") return 0;
    if (mime === "video/h264") return /profile-level-id=42e01f/i.test(fmtp) && /packetization-mode=1/.test(fmtp) ? 1 : 9;
    if (mime === "video/vp9") return /profile-id=(?!0)/.test(fmtp) ? 9 : 2;
    if (mime === "video/rtx" || mime === "video/red" || mime === "video/ulpfec") return 3;
    return 9;
  }

  function preferCodecs(transceiver) {
    if (typeof transceiver.setCodecPreferences !== "function" || !window.RTCRtpSender.getCapabilities) return;
    var codecs = (RTCRtpSender.getCapabilities("video") || { codecs: [] }).codecs.filter(function (c) { return rank(c) < 9; });
    codecs.sort(function (a, b) { return rank(a) - rank(b); });
    try { transceiver.setCodecPreferences(codecs); } catch (e) {}
  }

  function closeSession() {
    var old = pc, oldResource = resource;
    pc = null; resource = null;
    if (statsTimer) { clearInterval(statsTimer); statsTimer = null; }
    if (old) old.close();
    if (oldResource) fetch(oldResource, { method: "DELETE" }).catch(function () {});
  }

  function watchStats(peer) {
    var last = 0, lastAt = Date.now();
    statsTimer = setInterval(function () {
      peer.getStats().then(function (stats) {
        var bytes = 0;
        stats.forEach(function (r) { if (r.type === "outbound-rtp" && r.kind === "video") bytes += Number(r.bytesSent) || 0; });
        var at = Date.now();
        if (last) send({ type: "link", state: "connected", kbps: Math.round(((bytes - last) * 8) / (at - lastAt)) });
        last = bytes; lastAt = at;
      }).catch(function () {});
    }, 3000);
  }

  function connect() {
    if (!stream || !whipUrl) return Promise.resolve();
    var mine = ++session;
    var peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], bundlePolicy: "max-bundle" });
    stream.getTracks().forEach(function (track) {
      var t = peer.addTransceiver(track, track.kind === "video" ? { direction: "sendonly", streams: [stream], sendEncodings: [{ maxBitrate: QUALITY[quality].send }] } : { direction: "sendonly", streams: [stream] });
      if (track.kind === "video") preferCodecs(t);
    });
    send({ type: "link", state: attempts ? "reconnecting" : "connecting" });
    return peer.createOffer().then(function (offer) { return peer.setLocalDescription(offer); })
      .then(function () { return gathered(peer); })
      .then(function () {
        return fetch(whipUrl, { method: "POST", headers: { "content-type": "application/sdp" }, body: peer.localDescription ? peer.localDescription.sdp : "" });
      })
      .then(function (response) {
        if (response.status !== 201 && response.status !== 200) throw new Error("Cloudflare answered " + response.status);
        var location = response.headers.get("location");
        return response.text().then(function (sdp) {
          return peer.setRemoteDescription({ type: "answer", sdp: sdp }).then(function () {
            if (mine !== session || !wanted) {
              // Stopped or restarted while this answer was on its way: drop it.
              peer.close();
              if (location) fetch(new URL(location, whipUrl).href, { method: "DELETE" }).catch(function () {});
              return;
            }
            closeSession();
            pc = peer;
            resource = location ? new URL(location, whipUrl).href : null;
            var dropTimer = null;
            peer.addEventListener("connectionstatechange", function () {
              if (pc !== peer) return;
              var state = peer.connectionState;
              if (state === "connected") {
                attempts = 0;
                if (dropTimer) clearTimeout(dropTimer);
                send({ type: "link", state: "connected" });
              } else if (state === "failed" || state === "disconnected") {
                if (dropTimer) clearTimeout(dropTimer);
                dropTimer = setTimeout(function () { if (pc === peer && wanted) reconnect(); }, state === "failed" ? 0 : 4000);
              }
            });
            if (peer.connectionState === "connected") send({ type: "link", state: "connected" });
            watchStats(peer);
          });
        });
      })
      .catch(function () {
        peer.close();
        if (wanted && mine === session) reconnect();
      });
  }

  function reconnect() {
    if (!wanted) return;
    if (attempts >= DELAYS.length) { send({ type: "link", state: "failed" }); return; }
    var wait = DELAYS[attempts];
    attempts += 1;
    send({ type: "link", state: "reconnecting" });
    setTimeout(function () { if (wanted) connect(); }, wait);
  }

  function mime() {
    if (typeof MediaRecorder === "undefined") return "";
    var list = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return "";
  }

  function startRecording() {
    if (!stream || recorder || typeof MediaRecorder === "undefined") return;
    var type = mime();
    chunks = [];
    try {
      recorder = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: QUALITY[quality].rec, audioBitsPerSecond: 96000 } : { videoBitsPerSecond: QUALITY[quality].rec });
    } catch (e) { recorder = null; return; }
    var me = recorder;
    // Runs once however the recorder stops: when asked to, or by itself when the camera ends.
    me.onstop = function () {
      if (chunks.length) parts.push(new Blob(chunks, { type: me.mimeType || (chunks[0] && chunks[0].type) || "video/webm" }));
      chunks = [];
      if (recorder === me) recorder = null;
      var waiting = stopWaiters;
      stopWaiters = [];
      waiting.forEach(function (done) { done(); });
    };
    recorder.ondataavailable = function (event) {
      if (event.data && event.data.size) { chunks.push(event.data); recBytes += event.data.size; send({ type: "recording", bytes: recBytes }); }
    };
    recorder.start(4000);
    if (paused) recorder.pause();
  }

  function stopRecording() {
    // "stop" then "finish-recording" both wait for the same last part.
    var active = recorder;
    if (!active) return Promise.resolve();
    return new Promise(function (resolve) {
      stopWaiters.push(resolve);
      if (active.state !== "inactive") active.stop();
    });
  }

  var CHUNK = 8 * 1024 * 1024;
  function offsetOf(url, fallback) {
    return fetch(url, { method: "HEAD", headers: { "Tus-Resumable": "1.0.0" } }).then(function (r) {
      var v = Number(r.headers.get("Upload-Offset"));
      return isFinite(v) && v >= 0 ? v : fallback;
    }).catch(function () { return fallback; });
  }

  function upload(index, url) {
    var blob = parts[index];
    if (!blob) { send({ type: "upload-failed", index: index, message: "This part is no longer on the phone." }); return; }
    var offset = 0, failures = 0;
    function next() {
      if (offset >= blob.size) { send({ type: "upload-progress", index: index, fraction: 1 }); send({ type: "uploaded", index: index }); return; }
      var end = Math.min(offset + CHUNK, blob.size);
      fetch(url, { method: "PATCH", headers: { "Tus-Resumable": "1.0.0", "Upload-Offset": String(offset), "Content-Type": "application/offset+octet-stream" }, body: blob.slice(offset, end) })
        .then(function (r) {
          if (r.status === 409) return offsetOf(url, offset).then(function (v) { offset = v; });
          if (!r.ok) throw new Error("Cloudflare answered " + r.status);
          var v = Number(r.headers.get("Upload-Offset"));
          offset = isFinite(v) && v > offset ? v : end;
          failures = 0;
          send({ type: "upload-progress", index: index, fraction: offset / blob.size });
        })
        .then(next)
        .catch(function (error) {
          failures += 1;
          if (failures > 6) { send({ type: "upload-failed", index: index, message: (error && error.message) || "network problem" }); return; }
          setTimeout(function () { offsetOf(url, offset).then(function (v) { offset = v; next(); }); }, Math.min(30000, 1000 * Math.pow(2, failures)));
        });
    }
    next();
  }

  window.__studio = function (raw) {
    var command;
    try { command = JSON.parse(raw); } catch (e) { return; }
    switch (command.type) {
      case "start": startCamera(command.quality); break;
      case "connect":
        if (typeof command.url !== "string" || command.url.indexOf("https://") !== 0) return;
        whipUrl = command.url; wanted = true; attempts = 0; connect(); break;
      case "pause": paused = true; applyEnabled(); if (recorder && recorder.state === "recording") recorder.pause(); break;
      case "resume": paused = false; applyEnabled(); if (recorder && recorder.state === "paused") recorder.resume(); break;
      case "mic": micOn = command.on !== false; applyEnabled(); break;
      case "record":
        recordOn = false; // Live-only, including stale clients.
        // A fresh show starts an empty recording; a restarted camera adds to it.
        if (recordOn) { if (command.fresh !== false) { parts = []; recBytes = 0; } startRecording(); }
        break;
      case "stop":
        wanted = false;
        session++;
        stopRecording().then(function () {
          closeSession(); stopTracks(); say("Camera is off.");
          send({ type: "link", state: "idle" }); send({ type: "camera", on: false });
        });
        break;
      case "finish-recording":
        stopRecording().then(function () { send({ type: "recorded", parts: parts.map(function (b) { return b.size; }) }); });
        break;
      case "upload": upload(command.index, command.url); break;
      case "discard": parts = []; chunks = []; recBytes = 0; break;
    }
  };

  window.addEventListener("pagehide", function () { wanted = false; closeSession(); stopTracks(); });
  say("Press Start camera. The back camera opens; nothing goes out until you press Go live.");
  send({ type: "ready" });
})();
`;

/** The whole page. Inline only: it never loads anything from the network itself. */
export function studioHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;height:100%;background:#0A1023;overflow:hidden}video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#0A1023}
#n{position:absolute;inset:0;display:grid;place-items:center;padding:24px;text-align:center;color:#fff;font:600 15px/1.45 system-ui,sans-serif;background:rgba(10,16,35,.55)}${VIDEO_DISPLAY_STYLE}</style>
</head><body><video id="v" autoplay muted playsinline></video><div id="n"></div><script>${SCRIPT}</script>${VIDEO_DISPLAY_HTML}<script>${VIDEO_DISPLAY_SCRIPT}</script></body></html>`;
}
