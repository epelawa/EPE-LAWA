/**
 * The page inside Map AI's map (a locked-down WebView running Leaflet).
 *
 * - Always a light map, even when the phone is in dark mode: Esri Light Gray
 *   Canvas (default), OpenStreetMap (streets) and Esri World Imagery with
 *   place labels (satellite). Tiles need no API key. If a
 *   provider keeps failing (blocked, offline, key now required) the page
 *   switches to a backup layer instead of showing a broken map. CARTO is not
 *   used: its basemaps now answer with an "API key required" image.
 * - Pins only for places the server sent coordinates for (verified or
 *   OpenStreetMap). Labels are set with textContent, never as HTML.
 * - Route: asks the public OSRM router for a real road route between the two
 *   points and draws it; if that fails it draws a dashed straight line and
 *   says so. Times are free-flow driving times, which the app labels as such.
 * - Talks to the app with small JSON messages both ways; nothing else leaves
 *   the page and it cannot navigate anywhere.
 */

export const MAP_BASE_URL = "https://epelawa.com/";

/** Epe town centre, used until there is something to show. */
export const EPE_CENTER = { lat: 6.5841, lng: 3.9834 };

const LEAFLET_JS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
const LEAFLET_JS_SRI = "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH";
const LEAFLET_CSS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
const LEAFLET_CSS_SRI = "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H";

export type MapLayer = "light" | "streets" | "satellite";
export type MapPoint = { lat: number; lng: number };
export type MapPin = MapPoint & { name: string; verified: boolean };
export type MapRouteRequest = { from: MapPoint & { name: string }; to: MapPoint & { name: string } };

/** Messages the app sends to the page. */
export type MapCommand =
  | { type: "data"; pins: MapPin[]; user: MapPoint | null; route: MapRouteRequest | null; padBottom: number }
  | { type: "focus"; lat: number; lng: number; zoom?: number }
  | { type: "layer"; layer: MapLayer }
  | { type: "pad"; bottom: number }
  | { type: "fit" }
  /** Journey mode: the route to follow (already fetched by the app) and the live position. */
  | { type: "journey"; line: Array<[number, number]> | null; destination: (MapPoint & { name: string }) | null }
  | { type: "me"; lat: number; lng: number; heading: number | null; follow: boolean };

/** Messages the page sends to the app. */
export type MapEvent =
  | { type: "ready" }
  | { type: "failed" }
  | { type: "pin"; name: string }
  | { type: "route"; ok: boolean; seconds: number | null; meters: number; via: string }
  /** A long press on the map: "I'm here" when the phone's location is off. */
  | { type: "here"; lat: number; lng: number };

export function parseMapEvent(raw: string): MapEvent | null {
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (data.type === "ready" || data.type === "failed") return { type: data.type };
    if (data.type === "pin" && typeof data.name === "string") return { type: "pin", name: data.name.slice(0, 200) };
    if (data.type === "here" && typeof data.lat === "number" && typeof data.lng === "number" && Math.abs(data.lat) <= 90 && Math.abs(data.lng) <= 180) {
      return { type: "here", lat: data.lat, lng: data.lng };
    }
    if (data.type === "route" && typeof data.meters === "number" && Number.isFinite(data.meters)) {
      const seconds = typeof data.seconds === "number" && Number.isFinite(data.seconds) ? data.seconds : null;
      return { type: "route", ok: data.ok === true, seconds, meters: data.meters, via: typeof data.via === "string" ? data.via.slice(0, 200) : "" };
    }
  } catch {
    // Not one of ours.
  }
  return null;
}

/** JavaScript that hands one command to the page (JSON is valid JS; line separators escaped). */
export function commandScript(command: MapCommand): string {
  const json = JSON.stringify(command).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `window.__epeMap && window.__epeMap(${json}); true;`;
}

export function mapHtml(initialLayer: MapLayer): string {
  const center = JSON.stringify(EPE_CENTER);
  const layer = JSON.stringify(initialLayer);
  return `<!doctype html>
<html><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<link rel="stylesheet" href="${LEAFLET_CSS}" integrity="${LEAFLET_CSS_SRI}" crossorigin="anonymous" />
<style>
  html, body, #map { margin: 0; height: 100%; width: 100%; background: #F4F6F9; }
  .leaflet-container { background: #F4F6F9; font-family: -apple-system, Roboto, sans-serif; }
  .leaflet-control-attribution { background: rgba(255,255,255,.85) !important; color: #4A5568 !important; font-size: 9px; }
  .leaflet-control-attribution a { color: #1A56DB !important; }
  .pin { display: flex; align-items: center; gap: 6px; transform: translate(-14px, -14px); white-space: nowrap; }
  .pin-dot { width: 30px; height: 30px; border-radius: 15px; background: #D92D20; border: 3px solid #fff; box-shadow: 0 2px 8px rgba(10,16,35,.45); display: flex; align-items: center; justify-content: center; }
  .pin-dot.verified { background: #0E7A43; }
  .pin-dot svg { width: 14px; height: 14px; fill: #fff; }
  .pin-label { color: #fff; font-size: 13px; font-weight: 600; text-shadow: 0 0 3px #000, 0 0 6px #000; max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
  .light .pin-label { color: #0A1023; text-shadow: 0 0 3px #fff, 0 0 6px #fff; }
  .me { width: 20px; height: 20px; border-radius: 10px; background: #1A56DB; border: 3px solid #fff; box-shadow: 0 0 0 8px rgba(26,86,219,.22), 0 2px 6px rgba(10,16,35,.4); transform: translate(-10px, -10px); }
  .me.heading::after { content: ""; position: absolute; left: 4px; top: -11px; border: 6px solid transparent; border-bottom: 9px solid #1A56DB; }
  .me-arrow { width: 34px; height: 34px; transform: translate(-17px, -17px); filter: drop-shadow(0 2px 5px rgba(10,16,35,.5)); }
  .me-arrow svg { width: 34px; height: 34px; display: block; }
  .bubble { transform: translate(-50%, -120%); background: #1A56DB; color: #fff; border-radius: 8px; padding: 5px 9px; box-shadow: 0 3px 10px rgba(0,0,0,.4); font-size: 13px; line-height: 1.2; white-space: nowrap; }
  .bubble b { display: flex; align-items: center; gap: 5px; font-size: 15px; }
  .bubble svg { width: 16px; height: 16px; fill: #fff; }
  .bubble small { display: block; opacity: .9; font-size: 11px; }
  .bubble.straight { background: #5A6A86; }
  .leaflet-control-scale-line { border-color: #17264A; color: #17264A; background: rgba(255,255,255,.85); font-size: 10px; }
</style>
</head><body>
<div id="map"></div>
<script src="${LEAFLET_JS}" integrity="${LEAFLET_JS_SRI}" crossorigin="anonymous"></script>
<script>
(function () {
  function send(message) { try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) {} }
  if (!window.L) { send({ type: "failed" }); return; }
  var CAR = '<svg viewBox="0 0 24 24"><path d="M18.9 6c-.2-.6-.8-1-1.4-1h-11c-.7 0-1.2.4-1.4 1L3 12v8c0 .6.4 1 1 1h1c.6 0 1-.4 1-1v-1h12v1c0 .6.4 1 1 1h1c.6 0 1-.4 1-1v-8l-2.1-6zM6.5 16c-.8 0-1.5-.7-1.5-1.5S5.7 13 6.5 13s1.5.7 1.5 1.5S7.3 16 6.5 16zm11 0c-.8 0-1.5-.7-1.5-1.5s.7-1.5 1.5-1.5 1.5.7 1.5 1.5-.7 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z"/></svg>';
  var PIN = '<svg viewBox="0 0 24 24"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';
  var map = L.map("map", { zoomControl: false, attributionControl: true }).setView(${center}, 13);
  // Leaflet reports a long press on touch screens as "contextmenu".
  map.on("contextmenu", function (e) { send({ type: "here", lat: e.latlng.lat, lng: e.latlng.lng }); });
  var OSM = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  var ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
  function esri(path, options) {
    return L.tileLayer(ESRI + path + "/MapServer/tile/{z}/{y}/{x}", Object.assign({ maxZoom: 19, maxNativeZoom: 16 }, options || {}));
  }
  // Every style is a group (base + optional labels) with a backup style.
  var styles = {
    light: {
      make: function () { return L.layerGroup([esri("Canvas/World_Light_Gray_Base", { attribution: "Esri, HERE, Garmin, &copy; OpenStreetMap contributors" }), esri("Canvas/World_Light_Gray_Reference")]); },
      backup: "streets", light: true
    },
    streets: {
      make: function () { return L.layerGroup([L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: OSM })]); },
      backup: "esriStreets", light: true
    },
    esriStreets: {
      make: function () { return L.layerGroup([esri("World_Street_Map", { maxNativeZoom: 19, attribution: "Esri, HERE, Garmin, &copy; OpenStreetMap contributors" })]); },
      backup: null, light: true
    },
    satellite: {
      make: function () { return L.layerGroup([esri("World_Imagery", { maxNativeZoom: 19, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics" }), esri("Reference/World_Boundaries_and_Places", { maxNativeZoom: 19 })]); },
      backup: "streets", light: false
    }
  };
  var current = null;
  var currentName = null;
  function setLayer(name) {
    var style = styles[name];
    if (!style) return;
    if (current) map.removeLayer(current);
    current = style.make();
    currentName = name;
    var loaded = 0, failed = 0;
    current.eachLayer(function (tiles) {
      tiles.on("tileload", function () { loaded += 1; });
      tiles.on("tileerror", function () {
        failed += 1;
        // Several failures and nothing loaded: the provider is down or blocked.
        if (failed >= 6 && loaded === 0 && currentName === name && style.backup) {
          setLayer(style.backup);
          send({ type: "layerFallback", from: name, to: style.backup });
        }
      });
    });
    current.addTo(map);
    document.body.className = style.light ? "light" : "";
  }
  setLayer(${layer});
  // A metric scale bar, kept just above the answer panel.
  L.control.scale({ imperial: false, position: "bottomleft", maxWidth: 110 }).addTo(map);
  function placeScale() {
    var corner = document.querySelector(".leaflet-bottom.leaflet-left");
    if (corner) corner.style.bottom = Math.round(padBottom) + "px";
  }
  var overlay = L.layerGroup().addTo(map);
  var journeyLayer = L.layerGroup().addTo(map);
  var meMarker = null;
  var journeyOn = false;
  var NAV_ARROW = '<svg viewBox="0 0 24 24"><path d="M12 1.6 19.4 20c.3.8-.6 1.6-1.4 1.1L12 17.6l-6 3.5c-.8.5-1.7-.3-1.4-1.1Z" fill="#1A56DB" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>';
  function meIcon(heading) {
    if (typeof heading !== "number") {
      var dot = document.createElement("div");
      dot.className = "me";
      return L.divIcon({ html: dot, className: "", iconSize: [0, 0] });
    }
    // Moving: a proper navigation arrow that points the way you go (journeys and idle).
    var arrow = document.createElement("div");
    arrow.className = "me-arrow";
    arrow.style.transform = "translate(-17px, -17px) rotate(" + Math.round(heading) + "deg)";
    arrow.innerHTML = NAV_ARROW;
    return L.divIcon({ html: arrow, className: "", iconSize: [0, 0] });
  }
  var padBottom = 0;
  var lastBounds = null;
  var routeToken = 0;

  function pinIcon(pin) {
    var wrap = document.createElement("div"); wrap.className = "pin";
    var dot = document.createElement("div"); dot.className = "pin-dot" + (pin.verified ? " verified" : ""); dot.innerHTML = PIN;
    var label = document.createElement("div"); label.className = "pin-label"; label.textContent = pin.name;
    wrap.appendChild(dot); wrap.appendChild(label);
    return L.divIcon({ html: wrap, className: "", iconSize: [0, 0] });
  }
  function fit() {
    if (!lastBounds) return;
    var options = { paddingTopLeft: [40, 60], paddingBottomRight: [40, 40 + padBottom], maxZoom: 16 };
    if (lastBounds.getNorthEast().equals(lastBounds.getSouthWest())) map.setView(lastBounds.getCenter(), 15, { animate: true });
    else map.fitBounds(lastBounds, options);
  }
  function km(meters) { return meters >= 1000 ? (meters / 1000).toFixed(meters >= 10000 ? 0 : 1) + " km" : Math.round(meters / 10) * 10 + " m"; }
  function minutes(seconds) { var m = Math.max(1, Math.round(seconds / 60)); return m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : m + " min"; }
  function bubble(at, top, bottom, straight) {
    var box = document.createElement("div"); box.className = "bubble" + (straight ? " straight" : "");
    var title = document.createElement("b"); title.innerHTML = straight ? "" : CAR;
    title.appendChild(document.createTextNode(top));
    var sub = document.createElement("small"); sub.textContent = bottom;
    box.appendChild(title); box.appendChild(sub);
    L.marker(at, { icon: L.divIcon({ html: box, className: "", iconSize: [0, 0] }), interactive: false, zIndexOffset: 1000 }).addTo(overlay);
  }
  function straightLine(route) {
    var a = L.latLng(route.from.lat, route.from.lng), b = L.latLng(route.to.lat, route.to.lng);
    var meters = a.distanceTo(b);
    L.polyline([a, b], { color: "#fff", weight: 8, opacity: .9 }).addTo(overlay);
    L.polyline([a, b], { color: "#5A6A86", weight: 4, opacity: 1, dashArray: "8 10" }).addTo(overlay);
    bubble(L.latLng((a.lat + b.lat) / 2, (a.lng + b.lng) / 2), km(meters), "straight line", true);
    send({ type: "route", ok: false, seconds: null, meters: meters, via: "" });
  }
  // Saved routes (on this phone, like journey mode keeps its own): a successful
  // router answer is stored here so that, when the phone is offline or the
  // router cannot be reached, the same trip can still show the last real road
  // route — clearly labelled as saved, never presented as a live answer.
  function routeKey(route) {
    var r = function (v) { return Math.round(v * 1000) / 1000; };
    return r(route.from.lat) + "," + r(route.from.lng) + ">" + r(route.to.lat) + "," + r(route.to.lng);
  }
  function savedRoutesRead(route) {
    try {
      var all = JSON.parse(localStorage.getItem("epeSavedRoutes") || "{}");
      var hit = all[routeKey(route)];
      if (!hit || !hit.line || hit.line.length < 2 || Date.now() - (hit.at || 0) > 7 * 86400000) return null;
      return hit;
    } catch (e) { return null; }
  }
  function savedRoutesPut(route, line, meters, seconds, via) {
    try {
      var all = JSON.parse(localStorage.getItem("epeSavedRoutes") || "{}");
      all[routeKey(route)] = { at: Date.now(), line: line, meters: meters, seconds: seconds, via: via };
      var keys = Object.keys(all).sort(function (a, b) { return (all[b].at || 0) - (all[a].at || 0); });
      while (keys.length > 10) delete all[keys.pop()];
      localStorage.setItem("epeSavedRoutes", JSON.stringify(all));
    } catch (e) { /* Storage may be unavailable; the straight line still works. */ }
  }
  function savedRoute(route, hit) {
    var line = hit.line.filter(function (p) { return Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]); });
    if (line.length < 2) { straightLine(route); return; }
    // A saved route is drawn dashed and grey so it can never be mistaken for a live router answer.
    L.polyline(line, { color: "#fff", weight: 11, opacity: 1, lineCap: "round", lineJoin: "round" }).addTo(overlay);
    L.polyline(line, { color: "#5A6A86", weight: 6, opacity: 1, lineCap: "round", lineJoin: "round", dashArray: "2 9" }).addTo(overlay);
    bubble(line[Math.floor(line.length / 2)], hit.seconds ? minutes(hit.seconds) : km(hit.meters), "saved route (offline)", true);
    lastBounds = lastBounds ? lastBounds.extend(L.latLngBounds(line)) : L.latLngBounds(line);
    fit();
    send({ type: "route", ok: false, seconds: null, meters: hit.meters, via: String(hit.via || "") });
  }
  function drawRoute(route) {
    var token = ++routeToken;
    var url = "https://router.project-osrm.org/route/v1/driving/" + route.from.lng + "," + route.from.lat + ";" + route.to.lng + "," + route.to.lat + "?overview=full&geometries=geojson&alternatives=false&steps=false";
    var timer = setTimeout(function () { if (token === routeToken) { routeToken++; var hit = savedRoutesRead(route); if (hit) savedRoute(route, hit); else straightLine(route); } }, 8000);
    fetch(url).then(function (r) { return r.ok ? r.json() : null; }).then(function (data) {
      if (token !== routeToken) return;
      clearTimeout(timer);
      var best = data && data.routes && data.routes[0];
      if (!best || !best.geometry || !best.geometry.coordinates || best.geometry.coordinates.length < 2) {
        var miss = savedRoutesRead(route);
        if (miss) { savedRoute(route, miss); return; }
        straightLine(route); return;
      }
      var line = best.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
      // High-contrast route on the light map: white casing under a strong blue line.
      L.polyline(line, { color: "#fff", weight: 11, opacity: 1, lineCap: "round", lineJoin: "round" }).addTo(overlay);
      L.polyline(line, { color: "#1A56DB", weight: 6, opacity: 1, lineCap: "round", lineJoin: "round" }).addTo(overlay);
      bubble(line[Math.floor(line.length / 2)], minutes(best.duration), km(best.distance), false);
      lastBounds = lastBounds ? lastBounds.extend(L.latLngBounds(line)) : L.latLngBounds(line);
      fit();
      var via = (best.legs && best.legs[0] && best.legs[0].summary) || "";
      savedRoutesPut(route, line, best.distance, best.duration, String(via));
      send({ type: "route", ok: true, seconds: best.duration, meters: best.distance, via: String(via) });
    }).catch(function () { if (token === routeToken) { clearTimeout(timer); var hit = savedRoutesRead(route); if (hit) savedRoute(route, hit); else straightLine(route); } });
  }

  window.__epeMap = function (command) {
    if (!command || typeof command !== "object") return;
    if (command.type === "layer") { setLayer(command.layer); return; }
    if (command.type === "pad") { padBottom = Math.max(0, Number(command.bottom) || 0); placeScale(); fit(); return; }
    if (command.type === "fit") { fit(); return; }
    if (command.type === "focus") { map.flyTo([command.lat, command.lng], command.zoom || 16, { duration: .6 }); return; }
    if (command.type === "journey") {
      journeyLayer.clearLayers();
      journeyOn = Boolean(command.line && command.line.length > 1);
      overlay.eachLayer(function (layer) { if (layer.setStyle) layer.setStyle({ opacity: journeyOn ? 0 : 1 }); });
      if (!journeyOn) return;
      var line = command.line.filter(function (p) { return Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]); });
      L.polyline(line, { color: "#fff", weight: 12, opacity: 1, lineCap: "round", lineJoin: "round" }).addTo(journeyLayer);
      L.polyline(line, { color: "#1A56DB", weight: 7, opacity: 1, lineCap: "round", lineJoin: "round" }).addTo(journeyLayer);
      if (command.destination) L.marker([command.destination.lat, command.destination.lng], { icon: pinIcon({ name: command.destination.name, verified: true }), interactive: false, zIndexOffset: 900 }).addTo(journeyLayer);
      map.fitBounds(L.latLngBounds(line), { paddingTopLeft: [40, 120], paddingBottomRight: [40, 60 + padBottom], maxZoom: 17 });
      return;
    }
    if (command.type === "me") {
      var at = [command.lat, command.lng];
      if (!meMarker) meMarker = L.marker(at, { icon: meIcon(command.heading), interactive: false, zIndexOffset: 2000 }).addTo(map);
      else { meMarker.setLatLng(at); meMarker.setIcon(meIcon(command.heading)); }
      if (command.follow) map.panTo(at, { animate: true, duration: .5 });
      return;
    }
    if (command.type !== "data") return;
    routeToken++;
    overlay.clearLayers();
    padBottom = Math.max(0, Number(command.padBottom) || 0);
    placeScale();
    var points = [];
    (command.pins || []).forEach(function (pin) {
      var marker = L.marker([pin.lat, pin.lng], { icon: pinIcon(pin), keyboard: false }).addTo(overlay);
      marker.on("click", function () { send({ type: "pin", name: pin.name }); });
      points.push([pin.lat, pin.lng]);
    });
    if (command.user) {
      L.marker([command.user.lat, command.user.lng], { icon: L.divIcon({ html: '<div class="me"></div>', className: "", iconSize: [0, 0] }), interactive: false }).addTo(overlay);
      points.push([command.user.lat, command.user.lng]);
    }
    lastBounds = points.length ? L.latLngBounds(points) : null;
    if (lastBounds) fit(); else map.setView(${center}, 13);
    if (command.route) drawRoute(command.route);
  };
  send({ type: "ready" });
})();
</script>
</body></html>`;
}
