/**
 * Structured rendering of the assistant's grounded reply: the streamed answer
 * text, a transport options table (bike / cab / car where the server sent
 * them), place pins that hand off to Google Maps, the boarding-point line,
 * staff-verified dates, and follow-up question chips. Everything rendered
 * here comes from the server's reply — nothing is invented on-device.
 */

import { Pressable, StyleSheet, View } from "react-native";
import { ScrollView } from "../../components/ui/scroll";
import { Ionicons } from "@expo/vector-icons";
import * as Linking from "expo-linking";
import { openShare } from "../../components/ui/share-sheet";
import { AppText } from "../../components/ui/text";
import { Card } from "../../components/ui/card";
import { colors, spacing } from "../../theme";
import type { AssistantPlace, AssistantReply } from "./types";

/** Google Maps handoff: a pin when the server verified coordinates, a text search otherwise. */
export function mapsUrl(place: AssistantPlace): string {
  const api = "https://www.google.com/maps/search/?api=1";
  if (typeof place.latitude === "number" && typeof place.longitude === "number") {
    return `${api}&query=${place.latitude},${place.longitude}`;
  }
  return `${api}&query=${encodeURIComponent(place.query || place.name)}`;
}

export function openPlace(place: AssistantPlace): void {
  void Linking.openURL(mapsUrl(place));
}

export function sharePlace(place: AssistantPlace): void {
  // expo-sharing only shares local files, so a map link goes through the branded share sheet.
  openShare({ title: place.name, url: mapsUrl(place), text: "Found with the EPE LAWA app — tap to open the map." });
}

export function AnswerBody({
  reply,
  onFollowUp,
}: {
  reply: AssistantReply;
  onFollowUp: (question: string) => void;
}) {
  const verifiedLine = [reply.verified.fares ? `Fares ${reply.verified.fares}` : null, reply.verified.hours ? `Hours ${reply.verified.hours}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <View style={styles.body}>
      {reply.options.length > 0 ? (
        <View style={styles.table}>
          <View style={[styles.row, styles.headRow]}>
            <AppText variant="caption" style={styles.cellMode}>How</AppText>
            <AppText variant="caption" style={styles.cell}>Cost</AppText>
            <AppText variant="caption" style={styles.cell}>Time</AppText>
          </View>
          {reply.options.map((option) => (
            <View key={`${option.mode}-${option.time}`} style={styles.row}>
              <AppText variant="body" style={styles.cellMode} numberOfLines={2}>{option.mode}</AppText>
              <AppText variant="body" style={styles.cell} numberOfLines={2}>{option.cost}</AppText>
              <AppText variant="body" style={styles.cell} numberOfLines={2}>{option.time}</AppText>
            </View>
          ))}
        </View>
      ) : null}

      {reply.park ? (
        <AppText variant="body" style={styles.park}>
          Board at: {reply.park}
        </AppText>
      ) : null}

      {reply.places.length > 0 ? (
        <View style={styles.places}>
          {reply.places.map((place) => (
            <Card key={`${place.name}-${place.query}`} style={styles.placeCard}>
              <View style={styles.placeHeader}>
                <AppText variant="title" style={styles.placeName}>{place.name}</AppText>
                {place.pinSource ? (
                  <AppText variant="caption" style={styles.pinSource}>
                    {place.pinSource === "verified" ? "Verified by EPE LAWA" : place.pinSource === "dataset" ? "Map data" : "OpenStreetMap"}
                  </AppText>
                ) : null}
              </View>
              <View style={styles.placeActions}>
                <Pressable onPress={() => openPlace(place)} accessibilityRole="button" accessibilityLabel={`Open ${place.name} in Google Maps`} style={({ pressed }) => [styles.placeButton, pressed && styles.pressed]}>
                  <Ionicons name="navigate" size={14} color={colors.white} />
                  <AppText variant="caption" style={styles.placeButtonText}>Directions</AppText>
                </Pressable>
                <Pressable onPress={() => sharePlace(place)} accessibilityRole="button" accessibilityLabel={`Share ${place.name}`} style={({ pressed }) => [styles.placeGhost, pressed && styles.pressed]}>
                  <Ionicons name="share-outline" size={14} color={colors.heading} />
                  <AppText variant="caption" style={styles.placeGhostText}>Share</AppText>
                </Pressable>
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      {reply.unsure && reply.nearestKnown ? (
        <Card style={styles.nearestCard}>
          <AppText variant="caption">Not sure about that one. The closest place EPE LAWA has verified:</AppText>
          <Pressable onPress={() => openPlace(reply.nearestKnown!)} accessibilityRole="link">
            <AppText variant="body" style={styles.nearestName}>
              {reply.nearestKnown.name}
            </AppText>
          </Pressable>
        </Card>
      ) : null}

      {verifiedLine ? <AppText variant="caption" style={styles.verified}>{verifiedLine}</AppText> : null}
      {reply.fallback ? (
        <AppText variant="caption" style={styles.verified}>
          Answered from EPE LAWA's own records while the AI model was unavailable.
        </AppText>
      ) : null}

      {reply.followUps.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.followUps}>
          {reply.followUps.map((question) => (
            <Pressable
              key={question}
              onPress={() => onFollowUp(question)}
              accessibilityRole="button"
              accessibilityLabel={`Ask: ${question}`}
              style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
            >
              <AppText variant="caption" style={styles.chipText}>{question}</AppText>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, marginTop: spacing.sm },
  table: { borderColor: colors.hairline, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, overflow: "hidden" },
  row: { flexDirection: "row", paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  headRow: { backgroundColor: colors.mist, borderTopWidth: 0 },
  cellMode: { flex: 1.2, fontWeight: "600" },
  cell: { flex: 1 },
  park: { color: colors.ink },
  places: { gap: spacing.sm },
  placeCard: { padding: spacing.md },
  placeHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  placeName: { flexShrink: 1 },
  pinSource: { color: colors.success, fontWeight: "600" },
  placeActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  placeButton: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: colors.navy, borderRadius: 999, paddingHorizontal: spacing.md, paddingVertical: 6 },
  placeButtonText: { color: colors.white, fontWeight: "600" },
  placeGhost: { flexDirection: "row", alignItems: "center", gap: 4, borderColor: colors.navy, borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: spacing.md, paddingVertical: 6 },
  placeGhostText: { color: colors.heading, fontWeight: "600" },
  nearestCard: { padding: spacing.md, backgroundColor: colors.mist },
  nearestName: { color: colors.heading, fontWeight: "700", marginTop: spacing.xs },
  verified: { fontStyle: "italic" },
  followUps: { gap: spacing.sm, paddingVertical: 2 },
  chip: { borderColor: colors.hairline, borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: spacing.md, paddingVertical: 6, backgroundColor: colors.surface },
  chipText: { color: colors.heading, fontWeight: "600" },
  pressed: { opacity: 0.8 },
});
