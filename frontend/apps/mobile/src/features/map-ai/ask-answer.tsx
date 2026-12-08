/**
 * Map AI's answer, laid out like a map assistant should: the answer text with
 * every place it names turned into a tappable pin chip (tap = show it on the
 * map, long-press = open it in Google Maps), headings and bullet points kept,
 * a route card with the real road time and distance, the ways to travel with
 * cost and time, and follow-up questions. Everything shown comes from the
 * server's reply or the road router; nothing is invented on the phone.
 */
import { Fragment, useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Linking from "expo-linking";
import { ScrollView } from "../../components/ui/scroll";
import { AppText } from "../../components/ui/text";
import { colors, radius, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";
import { openPlace } from "./answer";
import { arrivalTime } from "./map-tools";
import { openShare } from "../../components/ui/share-sheet";
import type { MapPin, MapPoint, MapRouteRequest } from "./map-html";
import type { RouteResult } from "./map-view";
import type { AssistantPlace, AssistantReply } from "./types";

/** The sheet's own dark palette, built from the brand tokens. */
export const ask = {
  sheet: colors.midnight,
  card: colors.navy,
  raised: "#1F3160",
  text: colors.white,
  soft: "rgba(255,255,255,0.78)",
  muted: colors.silver,
  accent: colors.iceBlue,
  line: "rgba(167,197,245,0.16)",
  cyan: "#00E5FF",
} as const;

const hasPoint = (place: AssistantPlace): place is AssistantPlace & { latitude: number; longitude: number } =>
  typeof place.latitude === "number" && typeof place.longitude === "number" && Number.isFinite(place.latitude) && Number.isFinite(place.longitude);

export function pinsFor(reply: AssistantReply | null | undefined): MapPin[] {
  if (!reply) return [];
  const all = [...reply.places, ...(reply.unsure && reply.nearestKnown ? [reply.nearestKnown] : [])];
  const seen = new Set<string>();
  return all.filter(hasPoint).filter((place) => {
    const key = `${place.latitude.toFixed(5)},${place.longitude.toFixed(5)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 12).map((place) => ({ name: place.name, lat: place.latitude, lng: place.longitude, verified: place.pinSource === "verified" }));
}

/**
 * Which route to draw. With the person's GPS position: from there to the first
 * place in the answer. Without it: from the first place to the last one.
 */
export function routeFor(pins: MapPin[], user: MapPoint | null): MapRouteRequest | null {
  const first = pins[0];
  if (!first) return null;
  if (user) return { from: { ...user, name: "Your location" }, to: { lat: first.lat, lng: first.lng, name: first.name } };
  const last = pins[pins.length - 1]!;
  if (pins.length < 2 || last === first) return null;
  return { from: { lat: first.lat, lng: first.lng, name: first.name }, to: { lat: last.lat, lng: last.lng, name: last.name } };
}

export function directionsUrl(route: MapRouteRequest): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${route.from.lat},${route.from.lng}&destination=${route.to.lat},${route.to.lng}&travelmode=driving`;
}

export function distanceText(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(meters >= 10_000 ? 0 : 1)} km`;
  return `${Math.round(meters / 10) * 10} m`;
}

export function durationText(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

type Segment = { text: string; place?: AssistantPlace };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Splits a line into plain text and place-name chips (longest names first). */
export function placeSegments(line: string, places: AssistantPlace[]): Segment[] {
  const named = places.filter((place) => place.name.trim().length >= 3).sort((a, b) => b.name.length - a.name.length);
  if (!named.length) return [{ text: line }];
  const pattern = new RegExp(`(${named.map((place) => escapeRegExp(place.name.trim())).join("|")})`, "gi");
  const out: Segment[] = [];
  let last = 0;
  for (const match of line.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) out.push({ text: line.slice(last, at) });
    const place = named.find((item) => item.name.trim().toLowerCase() === match[0].toLowerCase());
    out.push({ text: match[0], place });
    last = at + match[0].length;
  }
  if (last < line.length) out.push({ text: line.slice(last) });
  return out;
}

type Block = { kind: "heading" | "bullet" | "text"; text: string };

/** Light formatting the server's plain text uses: "## Heading", "Heading:", "- item", "1. item". */
export function answerBlocks(answer: string): Block[] {
  return answer
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .split(/\n+/)
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((line): Block => {
      if (/^#{1,4}\s+/.test(line)) return { kind: "heading", text: line.replace(/^#{1,4}\s+/, "") };
      if (/^([-*•]|\d+[.)])\s+/.test(line)) return { kind: "bullet", text: line.replace(/^([-*•]|\d+[.)])\s+/, "") };
      if (line.length <= 48 && /:$/.test(line)) return { kind: "heading", text: line.replace(/:$/, "") };
      return { kind: "text", text: line };
    });
}

function RichLine({ text, places, onPlace, style }: { text: string; places: AssistantPlace[]; onPlace: (place: AssistantPlace) => void; style?: object }) {
  const segments = useMemo(() => placeSegments(text, places), [text, places]);
  return (
    <AppText variant="body" style={[styles.answer, style]} selectable={!segments.some((s) => s.place)}>
      {segments.map((segment, index) =>
        segment.place ? (
          <AppText
            key={index}
            variant="body"
            style={styles.placeChip}
            onPress={() => { haptic.select(); onPlace(segment.place!); }}
            onLongPress={() => { haptic.tap(); openPlace(segment.place!); }}
            accessibilityRole="link"
            accessibilityHint="Shows it on the map. Long-press to open in Google Maps."
          >
            <Ionicons name="location-sharp" size={15} color={ask.accent} />
            {segment.text}
          </AppText>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </AppText>
  );
}

export function RouteCard({ route, result }: { route: MapRouteRequest; result: RouteResult | null }) {
  const title = !result ? "Finding the road route…" : result.ok && result.seconds !== null ? durationText(result.seconds) : `${distanceText(result.meters)} away`;
  const sub = !result ? null : result.ok ? `${distanceText(result.meters)} by road · without traffic` : "Straight-line distance (no road route found)";
  // "Arrive about 4:05 pm" if you leave now (free-flow time, so traffic can make it later).
  const arrive = result?.ok && result.seconds !== null ? `Arrive about ${arrivalTime(result.seconds)} if you leave now` : null;
  const shareDirections = () => {
    haptic.tap();
    const time = result?.ok && result.seconds !== null ? ` (about ${durationText(result.seconds)} by car without traffic)` : "";
    openShare({ title: `${route.from.name} to ${route.to.name}`, url: directionsUrl(route), text: `Directions from ${route.from.name} to ${route.to.name}${time}` });
  };
  return (
    <View style={styles.routeCard}>
      <View style={styles.flex}>
        <View style={styles.routeTitle}>
          <Ionicons name="car-sport" size={20} color={ask.text} />
          <AppText variant="title" style={styles.routeTime}>{title}</AppText>
        </View>
        <AppText variant="small" style={styles.routeMeta} numberOfLines={2}>{route.from.name} to {route.to.name}</AppText>
        {result?.via ? <AppText variant="small" style={styles.routeMeta} numberOfLines={1}>via {result.via}</AppText> : null}
        {sub ? <AppText variant="caption" style={styles.routeNote}>{sub}</AppText> : null}
        {arrive ? <AppText variant="caption" style={styles.routeArrive}>{arrive}</AppText> : null}
      </View>
      <Pressable onPress={shareDirections} accessibilityRole="button" accessibilityLabel={`Share directions from ${route.from.name} to ${route.to.name}`} style={({ pressed }) => [styles.routeShare, pressed && styles.pressed]}>
        <Ionicons name="share-outline" size={20} color={ask.text} />
      </Pressable>
      <Pressable
        onPress={() => { haptic.tap(); void Linking.openURL(directionsUrl(route)); }}
        accessibilityRole="button"
        accessibilityLabel={`Directions from ${route.from.name} to ${route.to.name} in Google Maps`}
        style={({ pressed }) => [styles.routeGo, pressed && styles.pressed]}
      >
        <Ionicons name="navigate" size={22} color={ask.cyan} />
      </Pressable>
    </View>
  );
}

export function AskAnswer({
  reply,
  text,
  route,
  routeResult,
  onPlace,
  onFollowUp,
}: {
  reply: AssistantReply | null;
  text: string;
  route: MapRouteRequest | null;
  routeResult: RouteResult | null;
  onPlace: (place: AssistantPlace) => void;
  onFollowUp: (question: string) => void;
}) {
  const places = useMemo(() => [...(reply?.places ?? []), ...(reply?.nearestKnown ? [reply.nearestKnown] : [])], [reply]);
  const blocks = useMemo(() => answerBlocks(text), [text]);
  const verified = reply ? [reply.verified.fares ? `Fares checked ${reply.verified.fares}` : null, reply.verified.hours ? `Hours checked ${reply.verified.hours}` : null].filter(Boolean).join(" · ") : "";
  // The route card goes after the first paragraph, where Ask Maps puts it.
  const firstText = blocks.findIndex((block) => block.kind === "text");
  const cardAt = firstText >= 0 ? firstText : 0;

  return (
    <View style={styles.body}>
      {blocks.map((block, index) => (
        <Fragment key={index}>
          {block.kind === "heading" ? (
            <AppText variant="title" style={styles.heading}>{block.text}</AppText>
          ) : block.kind === "bullet" ? (
            <View style={styles.bullet}>
              <AppText variant="body" style={styles.bulletDot}>•</AppText>
              <RichLine text={block.text} places={places} onPlace={onPlace} style={styles.flex} />
            </View>
          ) : (
            <RichLine text={block.text} places={places} onPlace={onPlace} />
          )}
          {route && index === cardAt ? <RouteCard route={route} result={routeResult} /> : null}
        </Fragment>
      ))}

      {reply?.options.length ? (
        <View style={styles.modes}>
          {reply.options.map((option) => (
            <View key={`${option.mode}-${option.time}`} style={styles.mode}>
              <AppText variant="subtitle" style={styles.modeName} numberOfLines={1}>{option.mode}</AppText>
              <View style={styles.modeFacts}>
                {option.cost ? <View style={styles.fact}><Ionicons name="cash-outline" size={13} color={ask.accent} /><AppText variant="small" style={styles.factText}>{option.cost}</AppText></View> : null}
                {option.time ? <View style={styles.fact}><Ionicons name="time-outline" size={13} color={ask.accent} /><AppText variant="small" style={styles.factText}>{option.time}</AppText></View> : null}
              </View>
              {option.note ? <AppText variant="caption" style={styles.modeNote} numberOfLines={3}>{option.note}</AppText> : null}
            </View>
          ))}
        </View>
      ) : null}

      {reply?.park ? (
        <View style={styles.park}>
          <Ionicons name="bus-outline" size={16} color={ask.accent} />
          <AppText variant="small" style={styles.parkText}>Board at {reply.park}</AppText>
        </View>
      ) : null}

      {reply?.unsure && reply.nearestKnown ? (
        <AppText variant="small" style={styles.note}>Not sure about that one. The closest place EPE LAWA has checked is {reply.nearestKnown.name}.</AppText>
      ) : null}
      {verified ? (
        <View style={styles.verified}>
          <Ionicons name="shield-checkmark" size={13} color={colors.successSoft} />
          <AppText variant="caption" style={styles.verifiedText}>{verified}</AppText>
        </View>
      ) : null}
      {reply?.fallback ? <AppText variant="caption" style={styles.note}>Answered from EPE LAWA's own records while the AI model was unavailable.</AppText> : null}

      {reply?.followUps.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.followUps}>
          {reply.followUps.map((question) => (
            <Pressable key={question} onPress={() => onFollowUp(question)} accessibilityRole="button" accessibilityLabel={`Ask: ${question}`} style={({ pressed }) => [styles.followUp, pressed && styles.pressed]}>
              <Ionicons name="sparkles-outline" size={13} color={ask.accent} />
              <AppText variant="small" style={styles.followUpText}>{question}</AppText>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  body: { gap: spacing.md },
  answer: { color: ask.text, lineHeight: 24 },
  placeChip: { color: ask.text, textDecorationLine: "underline", textDecorationColor: ask.accent },
  heading: { color: ask.text, marginTop: spacing.xs },
  bullet: { flexDirection: "row", gap: spacing.sm, paddingLeft: spacing.xs },
  bulletDot: { color: ask.text, lineHeight: 24 },
  routeCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: ask.card, borderRadius: radius.lg, padding: spacing.lg },
  routeTitle: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  routeTime: { color: ask.text },
  routeMeta: { color: ask.soft, marginTop: 4 },
  routeNote: { color: ask.muted, marginTop: 2 },
  routeArrive: { color: ask.accent, marginTop: 2, fontWeight: "700" },
  routeShare: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.08)", alignItems: "center", justifyContent: "center" },
  routeGo: { width: 56, height: 56, borderRadius: 28, backgroundColor: "rgba(0,229,255,0.12)", alignItems: "center", justifyContent: "center" },
  modes: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  mode: { flexGrow: 1, flexBasis: "46%", backgroundColor: ask.card, borderRadius: radius.md, padding: spacing.md, gap: 4 },
  modeName: { color: ask.text },
  modeFacts: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  fact: { flexDirection: "row", alignItems: "center", gap: 4 },
  factText: { color: ask.soft },
  modeNote: { color: ask.muted },
  park: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  parkText: { color: ask.soft, flex: 1 },
  note: { color: ask.muted },
  verified: { flexDirection: "row", alignItems: "center", gap: 6 },
  verifiedText: { color: colors.successSoft },
  followUps: { gap: spacing.sm, paddingVertical: 2 },
  followUp: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: ask.line, backgroundColor: ask.card, paddingHorizontal: spacing.md, paddingVertical: 8 },
  followUpText: { color: ask.text },
});
