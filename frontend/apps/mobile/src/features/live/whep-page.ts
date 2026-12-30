import { VIDEO_DISPLAY_HTML, VIDEO_DISPLAY_SCRIPT, VIDEO_DISPLAY_STYLE } from "./video-display";

/**
 * WHEP playback page for camera (WebRTC) broadcasts in the app.
 *
 * Cloudflare makes no HLS for broadcasts that arrive over WebRTC, so its Stream
 * Player shows "Stream has not started yet" for them. They play over WHEP instead:
 * one POST with an SDP offer to the live input's /webRTC/play URL, then the
 * WebView's own WebRTC plays the picture. This tiny page does exactly that and
 * reports its state to React Native. It retries while the presenter is not
 * sending yet, and reconnects if the connection drops.
 */

const IFRAME = /^https:\/\/(customer-[a-z0-9]+\.cloudflarestream\.com)\/([0-9a-f]{32})\/iframe$/;

/** The live input's WHEP URL, from its Stream Player iframe URL (same host and input id). */
export function whepUrlFromIframe(iframe: string | null | undefined): string | null {
  const match = typeof iframe === "string" ? IFRAME.exec(iframe) : null;
  return match ? `https://${match[1]}/${match[2]}/webRTC/play` : null;
}

export type WhepEvent = { type: "state"; state: "connecting" | "waiting" | "playing" | "failed" };

export function parseWhepEvent(raw: string): WhepEvent | null {
  try {
    const value = JSON.parse(raw) as { type?: unknown; state?: unknown };
    if (value.type === "state" && (value.state === "connecting" || value.state === "waiting" || value.state === "playing" || value.state === "failed")) return { type: "state", state: value.state };
  } catch {
    // ignore
  }
  return null;
}

/** Base URL the page runs under (a secure origin, so WebRTC and fetch behave as on the website). */
export const WHEP_BASE_URL = "https://epelawa.com/app-live-player";

export function whepHtml(url: string, muted: boolean): string {
  // The URL is validated above and embedded as JSON, so it cannot break out of the script.
  const config = JSON.stringify({ url, muted });
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;height:100%;background:#050B1A;overflow:hidden}video{width:100%;height:100%;object-fit:contain;background:#050B1A}${VIDEO_DISPLAY_STYLE}</style></head>
<body><video id="v" playsinline autoplay></video>
<script>
(function(){
  var cfg = ${config};
  var video = document.getElementById("v");
  video.muted = !!cfg.muted;
  var pc = null, resource = null, timer = null, pending = null, attempts = 0, stopped = false;
  function post(state){ try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: "state", state: state })); } catch (e) {} }
  function close(){
    if (pending) { pending.abort(); pending = null; }
    video.srcObject = null;
    if (pc) { try { pc.close(); } catch (e) {} pc = null; }
    if (resource) { try { fetch(resource, { method: "DELETE", keepalive: true }).catch(function(){}); } catch (e) {} resource = null; }
  }
  function retry(waiting){
    close();
    if (stopped) return;
    attempts += 1;
    if (attempts > (waiting ? 15 : 6)) { post("failed"); return; }
    post(waiting ? "waiting" : "connecting");
    clearTimeout(timer);
    timer = setTimeout(start, waiting ? 4000 : Math.min(8000, 1000 * attempts));
  }
  function gathered(){
    return new Promise(function(resolve){
      if (pc.iceGatheringState === "complete") return resolve();
      var t = setTimeout(resolve, 2000);
      pc.addEventListener("icegatheringstatechange", function(){ if (pc && pc.iceGatheringState === "complete") { clearTimeout(t); resolve(); } });
    });
  }
  function start(){
    if (stopped) return;
    post("connecting");
    pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], bundlePolicy: "max-bundle" });
    var mine = pc;
    pc.addTransceiver("video", { direction: "recvonly" });
    pc.addTransceiver("audio", { direction: "recvonly" });
    var stream = new MediaStream();
    pc.ontrack = function(event){
      if (stopped || mine !== pc) return;
      if (stream.getTracks().indexOf(event.track) < 0) stream.addTrack(event.track);
      if (video.srcObject !== stream) video.srcObject = stream;
      var p = video.play(); if (p && p.catch) p.catch(function(){ video.muted = true; video.play().catch(function(){}); });
    };
    pc.onconnectionstatechange = function(){
      if (mine !== pc) return;
      if (pc.connectionState === "connected") { attempts = 0; post("playing"); }
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") retry(false);
    };
    pc.createOffer().then(function(offer){ return pc.setLocalDescription(offer); }).then(gathered).then(function(){
      if (stopped || mine !== pc) return;
      var ctrl = new AbortController(); pending = ctrl; var t = setTimeout(function(){ ctrl.abort(); }, 12000);
      return fetch(cfg.url, { method: "POST", headers: { "content-type": "application/sdp" }, body: pc.localDescription.sdp, signal: ctrl.signal }).finally(function(){ clearTimeout(t); if (pending === ctrl) pending = null; });
    }).then(function(res){
      if (mine !== pc) return;
      if (res.status === 404 || res.status === 409 || res.status === 412 || res.status === 425 || res.status === 503) { retry(true); return; }
      if (res.status !== 200 && res.status !== 201) { retry(false); return; }
      var loc = res.headers.get("location");
      resource = loc ? new URL(loc, cfg.url).href : null;
      if (resource && new URL(resource).origin !== new URL(cfg.url).origin) resource = null;
      return res.text().then(function(sdp){ return pc.setRemoteDescription({ type: "answer", sdp: sdp }); });
    }).catch(function(){ if (mine === pc) retry(false); });
  }
  window.__whepRetry = function(){ attempts = 0; clearTimeout(timer); close(); start(); };
  function stop(){ stopped = true; clearTimeout(timer); close(); }
  window.addEventListener("pagehide", stop);
  document.addEventListener("visibilitychange", function(){ if (document.visibilityState === "hidden") { stop(); post("failed"); } });
  start();
})();
</script>${VIDEO_DISPLAY_HTML}<script>${VIDEO_DISPLAY_SCRIPT}</script></body></html>`;
}
