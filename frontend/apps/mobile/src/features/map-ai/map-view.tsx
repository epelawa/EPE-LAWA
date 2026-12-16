/**
 * Map AI's live map: a locked-down WebView (see map-html.ts). The parent
 * passes plain data (pins, the person's approximate position, the route to
 * draw and how much of the map the answer sheet covers); this component turns
 * changes into small commands for the page.
 */
import { useSectionSwipeLock } from "../gestures/store";
import { forwardRef, type ComponentType, type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent, type WebViewNavigation, type WebViewProps } from "react-native-webview";
import { Ionicons } from "@expo/vector-icons";
import { AppText } from "../../components/ui/text";
import { colors, spacing } from "../../theme";
import { MAP_BASE_URL, commandScript, mapHtml, parseMapEvent, type MapCommand, type MapLayer, type MapPin, type MapPoint, type MapRouteRequest } from "./map-html";

type WebHandle = { injectJavaScript: (script: string) => void };
const MapWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebHandle> }>;

export type RouteResult = { ok: boolean; seconds: number | null; meters: number; via: string };
export type MapViewHandle = { focus: (point: MapPoint & { zoom?: number }) => void; fit: () => void };
export type JourneyOverlay = { line: MapPoint[] | null; destination: (MapPoint & { name: string }) | null; me: (MapPoint & { heading: number | null }) | null; follow: boolean };

type Props = {
  pins: MapPin[];
  user: MapPoint | null;
  route: MapRouteRequest | null;
  layer: MapLayer;
  padBottom: number;
  onRoute: (result: RouteResult | null) => void;
  onPinPress: (name: string) => void;
  /** Long press on the map: the person sets where they are. */
  onSetHere?: (point: MapPoint) => void;
  /** Journey mode overlay: route line, destination and the live marker. */
  journey?: JourneyOverlay | null;
  /** Idle tracking: the person's position while no journey runs (light watcher on the screen). */
  live?: (MapPoint & { heading: number | null }) | null;
};

export const AskMapView = forwardRef<MapViewHandle, Props>(function AskMapView({ pins, user, route, layer, padBottom, onRoute, onPinPress, onSetHere, journey, live }, ref) {
  // Map pans and pinches never change section.
  useSectionSwipeLock("map");
  const web = useRef<WebHandle | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // The page is built once; later layer changes go through commands.
  const html = useMemo(() => mapHtml(layer), []); // eslint-disable-line react-hooks/exhaustive-deps
  const run = useCallback((command: MapCommand) => web.current?.injectJavaScript(commandScript(command)), []);

  useImperativeHandle(ref, () => ({
    focus: (point) => run({ type: "focus", lat: point.lat, lng: point.lng, zoom: point.zoom ?? 16 }),
    fit: () => run({ type: "fit" }),
  }), [run]);

  const dataKey = JSON.stringify([pins, user, route]);
  useEffect(() => {
    if (!ready) return;
    onRoute(null);
    run({ type: "data", pins, user, route, padBottom });
    // padBottom has its own effect; re-sending data on every drag would redraw the route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, dataKey, run]);
  useEffect(() => { if (ready) run({ type: "layer", layer }); }, [ready, layer, run]);
  const lineKey = journey?.line ? `${journey.line.length}:${journey.line[0]?.lat}:${journey.line[journey.line.length - 1]?.lng}` : "";
  useEffect(() => {
    if (!ready) return;
    run({ type: "journey", line: journey?.line ? journey.line.map((p) => [p.lat, p.lng] as [number, number]) : null, destination: journey?.destination ?? null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, lineKey, run]);
  const me = journey?.me ?? live ?? null;
  useEffect(() => {
    if (ready && me) run({ type: "me", lat: me.lat, lng: me.lng, heading: me.heading, follow: Boolean(journey?.follow) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, me?.lat, me?.lng, me?.heading, journey?.follow, run]);
  useEffect(() => {
    if (!ready) return undefined;
    const timer = setTimeout(() => run({ type: "pad", bottom: padBottom }), 120);
    return () => clearTimeout(timer);
  }, [ready, padBottom, run]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <MapWebView
        ref={web}
        source={{ html, baseUrl: MAP_BASE_URL }}
        style={styles.web}
        containerStyle={StyleSheet.absoluteFill}
        originWhitelist={[MAP_BASE_URL]}
        onShouldStartLoadWithRequest={(request: WebViewNavigation) => request.url === MAP_BASE_URL || request.url.startsWith("about:")}
        onMessage={(event: WebViewMessageEvent) => {
          const message = parseMapEvent(event.nativeEvent.data);
          if (!message) return;
          if (message.type === "ready") { setReady(true); setFailed(false); }
          else if (message.type === "failed") setFailed(true);
          else if (message.type === "pin") onPinPress(message.name);
          else if (message.type === "here") onSetHere?.({ lat: message.lat, lng: message.lng });
          else if (message.type === "route") onRoute({ ok: message.ok, seconds: message.seconds, meters: message.meters, via: message.via });
        }}
        onError={() => setFailed(true)}
        javaScriptEnabled
        domStorageEnabled={false}
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        allowFileAccess={false}
        geolocationEnabled={false}
        mediaCapturePermissionGrantType="deny"
        incognito
        overScrollMode="never"
        bounces={false}
        androidLayerType="hardware"
        accessibilityLabel="Map"
      />
      {failed ? (
        <View style={styles.failed} pointerEvents="none">
          <Ionicons name="map-outline" size={28} color={colors.silver} />
          <AppText variant="small" style={styles.failedText}>The map could not load on this connection. Answers still work below.</AppText>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  web: { flex: 1, backgroundColor: colors.cloud },
  failed: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: spacing.sm, padding: spacing.xl, backgroundColor: colors.cloud },
  failedText: { color: colors.inkMuted, textAlign: "center" },
});
