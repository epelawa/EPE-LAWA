"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import { distanceText, durationText, EPE_CENTER, osrmRouteUrl, type MapLayer, type MapPin, type MapPoint, type MapRoute, type RouteResult } from "../../lib/map-pins";
import styles from "./live-map.module.css";

/**
 * The website's live map: the same map as the app's Map AI screen
 * (mobile/src/features/map-ai/map-html.ts), drawn with Leaflet in the page.
 * The newest answer's places are pins, the road route is drawn with its time
 * and distance, and the visitor's position (when they shared it) is the blue
 * dot. Nothing about the visitor leaves the browser except the two route end
 * points sent to the public router.
 */

export type LiveMapHandle = { focus: (point: MapPoint, zoom?: number) => void; fit: () => void };
export type LivePosition = MapPoint & { heading: number | null };

type Props = {
  pins: MapPin[];
  user: MapPoint | null;
  route: MapRoute | null;
  layer: MapLayer;
  /** Live position while following (journey); the map keeps it in view. */
  live: LivePosition | null;
  follow: boolean;
  handleRef: RefObject<LiveMapHandle | null>;
  onRoute: (result: RouteResult | null) => void;
  onPin: (pin: MapPin) => void;
  onPick?: (point: MapPoint) => void;
  onLayerFallback: (to: MapLayer) => void;
  onFailed: () => void;
};

const CAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9 6c-.2-.6-.8-1-1.4-1h-11c-.7 0-1.2.4-1.4 1L3 12v8c0 .6.4 1 1 1h1c.6 0 1-.4 1-1v-1h12v1c0 .6.4 1 1 1h1c.6 0 1-.4 1-1v-8l-2.1-6zM6.5 16c-.8 0-1.5-.7-1.5-1.5S5.7 13 6.5 13s1.5.7 1.5 1.5S7.3 16 6.5 16zm11 0c-.8 0-1.5-.7-1.5-1.5s.7-1.5 1.5-1.5 1.5.7 1.5 1.5-.7 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z"/></svg>';
const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';
const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const ROUTE_TIMEOUT_MS = 8000;

type Style = { make: (L: typeof Leaflet) => Leaflet.LayerGroup; backup: MapLayer | "esriStreets" | null; light: boolean };

function esri(L: typeof Leaflet, path: string, options: Leaflet.TileLayerOptions = {}) {
  return L.tileLayer(`${ESRI}${path}/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, maxNativeZoom: 16, ...options });
}

// Every style is a group (base + optional labels) with a backup when its tiles will not load.
const STYLES: Record<MapLayer | "esriStreets", Style> = {
  light: {
    make: (L) => L.layerGroup([esri(L, "Canvas/World_Light_Gray_Base", { attribution: "Esri, HERE, Garmin, &copy; OpenStreetMap contributors" }), esri(L, "Canvas/World_Light_Gray_Reference")]),
    backup: "streets", light: true,
  },
  streets: {
    make: (L) => L.layerGroup([L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: OSM })]),
    backup: "esriStreets", light: true,
  },
  esriStreets: {
    make: (L) => L.layerGroup([esri(L, "World_Street_Map", { maxNativeZoom: 19, attribution: "Esri, HERE, Garmin, &copy; OpenStreetMap contributors" })]),
    backup: null, light: true,
  },
  satellite: {
    make: (L) => L.layerGroup([esri(L, "World_Imagery", { maxNativeZoom: 19, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics" }), esri(L, "Reference/World_Boundaries_and_Places", { maxNativeZoom: 19 })]),
    backup: "streets", light: false,
  },
};

function element(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export default function LiveMap({ pins, user, route, layer, live, follow, handleRef, onRoute, onPin, onPick, onLayerFallback, onFailed }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const leafletRef = useRef<typeof Leaflet | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const baseRef = useRef<Leaflet.LayerGroup | null>(null);
  const baseNameRef = useRef<string | null>(null);
  const pinLayerRef = useRef<Leaflet.LayerGroup | null>(null);
  const routeLayerRef = useRef<Leaflet.LayerGroup | null>(null);
  const liveMarkerRef = useRef<Leaflet.Marker | null>(null);
  const boundsRef = useRef<Leaflet.LatLngBounds | null>(null);
  const callbacks = useRef({ onRoute, onPin, onPick, onLayerFallback, onFailed });
  callbacks.current = { onRoute, onPin, onPick, onLayerFallback, onFailed };
  const [ready, setReady] = useState(false);
  const [light, setLight] = useState(true);

  // Leaflet needs the browser: load it once, after the page is on screen.
  useEffect(() => {
    let cancelled = false;
    let created: Leaflet.Map | null = null;
    import("leaflet").then((module) => {
      if (cancelled || !boxRef.current) return;
      const L = ((module as unknown as { default?: typeof Leaflet }).default ?? module) as typeof Leaflet;
      leafletRef.current = L;
      created = L.map(boxRef.current, { zoomControl: false, attributionControl: true }).setView([EPE_CENTER.lat, EPE_CENTER.lng], 13);
      L.control.zoom({ position: "bottomright" }).addTo(created);
      created.attributionControl.setPrefix(false);
      pinLayerRef.current = L.layerGroup().addTo(created);
      routeLayerRef.current = L.layerGroup().addTo(created);
      created.on("click", (event: Leaflet.LeafletMouseEvent) => { callbacks.current.onPick?.({ lat: event.latlng.lat, lng: event.latlng.lng }); });
      mapRef.current = created;
      setReady(true);
    }).catch(() => { if (!cancelled) callbacks.current.onFailed(); });
    return () => {
      cancelled = true;
      created?.remove();
      mapRef.current = null;
      baseRef.current = null;
      baseNameRef.current = null;
      liveMarkerRef.current = null;
    };
  }, []);

  // The panel changes size with the layout (keyboard, rotation, desktop/phone).
  useEffect(() => {
    if (!ready || !boxRef.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => mapRef.current?.invalidateSize({ pan: false }));
    observer.observe(boxRef.current);
    return () => observer.disconnect();
  }, [ready]);

  function fit() {
    const map = mapRef.current, bounds = boundsRef.current;
    if (!map || !bounds) return;
    if (bounds.getNorthEast().equals(bounds.getSouthWest())) map.setView(bounds.getCenter(), 15, { animate: true });
    else map.fitBounds(bounds, { padding: [48, 48], maxZoom: 16 });
  }

  handleRef.current = {
    focus: (point, zoom = 16) => mapRef.current?.flyTo([point.lat, point.lng], zoom, { duration: 0.6 }),
    fit,
  };

  // Map style, with the automatic backup when a provider is down or blocked.
  useEffect(() => {
    const L = leafletRef.current, map = mapRef.current;
    if (!ready || !L || !map) return;
    const setBase = (name: MapLayer | "esriStreets") => {
      const style = STYLES[name];
      if (baseRef.current) map.removeLayer(baseRef.current);
      const group = style.make(L);
      baseRef.current = group;
      baseNameRef.current = name;
      let loaded = 0, failed = 0;
      group.eachLayer((tiles) => {
        tiles.on("tileload", () => { loaded += 1; });
        tiles.on("tileerror", () => {
          failed += 1;
          if (failed >= 6 && loaded === 0 && baseNameRef.current === name && style.backup) {
            setBase(style.backup);
            callbacks.current.onLayerFallback(style.backup === "esriStreets" ? "streets" : style.backup);
          }
        });
      });
      group.addTo(map);
      setLight(style.light);
    };
    setBase(layer);
  }, [ready, layer]);

  // Pins and the visitor's shared position.
  useEffect(() => {
    const L = leafletRef.current, map = mapRef.current, group = pinLayerRef.current;
    if (!ready || !L || !map || !group) return;
    group.clearLayers();
    const points: Leaflet.LatLngExpression[] = [];
    for (const pin of pins) {
      const wrap = element("div", "epe-pin");
      const dot = element("div", pin.verified ? "epe-pin-dot verified" : "epe-pin-dot");
      dot.innerHTML = PIN;
      wrap.append(dot, element("div", "epe-pin-label", pin.name));
      const marker = L.marker([pin.lat, pin.lng], { icon: L.divIcon({ html: wrap, className: "", iconSize: [0, 0] }), title: pin.name, alt: pin.name, keyboard: true }).addTo(group);
      marker.on("click", () => callbacks.current.onPin(pin));
      points.push([pin.lat, pin.lng]);
    }
    if (user) {
      L.marker([user.lat, user.lng], { icon: L.divIcon({ html: element("div", "epe-me"), className: "", iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(group);
      points.push([user.lat, user.lng]);
    }
    boundsRef.current = points.length ? L.latLngBounds(points) : null;
    if (boundsRef.current) fit();
    else map.setView([EPE_CENTER.lat, EPE_CENTER.lng], 13);
  }, [ready, pins, user]); // eslint-disable-line react-hooks/exhaustive-deps

  // The road route between the two ends, with a straight line when no road answer comes.
  const routeKey = route ? `${route.from.lat},${route.from.lng};${route.to.lat},${route.to.lng}` : "";
  useEffect(() => {
    const L = leafletRef.current, map = mapRef.current, group = routeLayerRef.current;
    if (!ready || !L || !map || !group) return;
    group.clearLayers();
    callbacks.current.onRoute(null);
    if (!route) return;
    const controller = new AbortController();
    let done = false;
    const bubble = (at: Leaflet.LatLngExpression, top: string, bottom: string, straight: boolean) => {
      const box = element("div", straight ? "epe-bubble straight" : "epe-bubble");
      const title = document.createElement("b");
      if (!straight) title.innerHTML = CAR;
      title.append(document.createTextNode(top));
      box.append(title, element("small", "", bottom));
      L.marker(at, { icon: L.divIcon({ html: box, className: "", iconSize: [0, 0] }), interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(group);
    };
    const straightLine = () => {
      if (done) return;
      done = true;
      const a = L.latLng(route.from.lat, route.from.lng), b = L.latLng(route.to.lat, route.to.lng);
      const meters = a.distanceTo(b);
      L.polyline([a, b], { color: "#fff", weight: 8, opacity: 0.9, interactive: false }).addTo(group);
      L.polyline([a, b], { color: "#5A6A86", weight: 4, opacity: 1, dashArray: "8 10", interactive: false }).addTo(group);
      bubble([(a.lat + b.lat) / 2, (a.lng + b.lng) / 2], distanceText(meters), "straight line", true);
      callbacks.current.onRoute({ ok: false, seconds: null, meters, via: "" });
    };
    const timer = window.setTimeout(() => { controller.abort(); straightLine(); }, ROUTE_TIMEOUT_MS);
    fetch(osrmRouteUrl(route), { signal: controller.signal, referrerPolicy: "no-referrer", credentials: "omit" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { routes?: Array<{ duration: number; distance: number; geometry?: { coordinates?: number[][] }; legs?: Array<{ summary?: string }> }> } | null) => {
        if (done) return;
        const best = data?.routes?.[0];
        const coordinates = best?.geometry?.coordinates;
        if (!best || !coordinates || coordinates.length < 2) { straightLine(); return; }
        done = true;
        window.clearTimeout(timer);
        const line = coordinates.map((c) => L.latLng(c[1]!, c[0]!));
        L.polyline(line, { color: "#fff", weight: 11, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false }).addTo(group);
        L.polyline(line, { color: "#1A56DB", weight: 6, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false }).addTo(group);
        bubble(line[Math.floor(line.length / 2)]!, durationText(best.duration), distanceText(best.distance), false);
        const lineBounds = L.latLngBounds(line);
        boundsRef.current = boundsRef.current ? boundsRef.current.extend(lineBounds) : lineBounds;
        if (!follow) fit();
        callbacks.current.onRoute({ ok: true, seconds: best.duration, meters: best.distance, via: String(best.legs?.[0]?.summary ?? "").slice(0, 200) });
      })
      .catch(() => { window.clearTimeout(timer); straightLine(); });
    return () => { done = true; window.clearTimeout(timer); controller.abort(); };
  }, [ready, routeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Following: the live marker (arrow when moving, dot otherwise) stays in view.
  useEffect(() => {
    const L = leafletRef.current, map = mapRef.current;
    if (!ready || !L || !map) return;
    if (!live) { liveMarkerRef.current?.remove(); liveMarkerRef.current = null; return; }
    if (typeof live.heading === "number") {
      const arrow = element("div", "epe-me-arrow");
      arrow.style.transform = `translate(-17px, -17px) rotate(${Math.round(live.heading)}deg)`;
      arrow.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.6 19.4 20c.3.8-.6 1.6-1.4 1.1L12 17.6l-6 3.5c-.8.5-1.7-.3-1.4-1.1Z" fill="#1a56db" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
      const arrowIcon = L.divIcon({ html: arrow, className: "", iconSize: [0, 0] });
      if (!liveMarkerRef.current) liveMarkerRef.current = L.marker([live.lat, live.lng], { icon: arrowIcon, interactive: false, keyboard: false, zIndexOffset: 2000 }).addTo(map);
      else { liveMarkerRef.current.setLatLng([live.lat, live.lng]); liveMarkerRef.current.setIcon(arrowIcon); }
      if (follow) map.panTo([live.lat, live.lng], { animate: true, duration: 0.5 });
      return;
    }
    const dot = element("div", "epe-me");
    const icon = L.divIcon({ html: dot, className: "", iconSize: [0, 0] });
    if (!liveMarkerRef.current) liveMarkerRef.current = L.marker([live.lat, live.lng], { icon, interactive: false, keyboard: false, zIndexOffset: 2000 }).addTo(map);
    else { liveMarkerRef.current.setLatLng([live.lat, live.lng]); liveMarkerRef.current.setIcon(icon); }
    if (follow) map.panTo([live.lat, live.lng], { animate: true, duration: 0.5 });
  }, [ready, live?.lat, live?.lng, live?.heading, follow]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div
    ref={boxRef}
    className={`${styles.canvas} ${light ? styles.light : ""}`}
    role="region"
    aria-label={pins.length ? `Map showing ${pins.length === 1 ? pins[0]!.name : `${pins.length} places`}` : "Map of Epe"}
  />;
}
