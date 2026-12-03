import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ScrollViewInstance,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { Screen } from "../../src/components/ui/screen";
import { AppText } from "../../src/components/ui/text";
import { Card } from "../../src/components/ui/card";
import { Button } from "../../src/components/ui/button";
import { AnswerBody } from "../../src/features/map-ai/answer";
import { askMapAssistant } from "../../src/features/map-ai/client";
import { useMapLocation } from "../../src/features/map-ai/location";
import { searchAreas, type Area } from "../../src/features/map-ai/areas";
import type { AssistantEvent, AssistantReply, AssistantTurn } from "../../src/features/map-ai/types";
import { colors, radius, spacing } from "../../src/theme";

/**
 * Map AI — the full conversational map assistant (flagship module, master
 * prompt Part 11). Location-permission-first: the reason for the permission is
 * explained before the native dialog; refusing is never a dead end because the
 * manual area picker is always offered. Location is used only to answer the
 * current question, rounded to ~110 m, and never persisted.
 */

type Message =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; reply: AssistantReply | null };

const SUGGESTIONS = [
  "Find the nearest hospital",
  "How do I get to Epe General Hospital?",
  "Where can I eat around here?",
  "What transport options are available?",
];

const MAX_TURNS = 12;

export default function MapAiScreen() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [statusLine, setStatusLine] = useState("");
  const [streamText, setStreamText] = useState("");
  const [error, setError] = useState("");
  const [showAreaPicker, setShowAreaPicker] = useState(false);
  const [areaQuery, setAreaQuery] = useState("");
  const [permissionState, setPermissionState] = useState<"unknown" | "granted" | "denied">("unknown");
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const location = useMapLocation((state) => state.location);
  const setGps = useMapLocation((state) => state.setGps);
  const setManual = useMapLocation((state) => state.setManual);

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(
    async (question: string) => {
      const text = question.replace(/\s+/g, " ").trim();
      if (!text || streaming) return;
      const allTurns: AssistantTurn[] = [
        ...messages.map((message): AssistantTurn => ({ role: message.role, text: message.text })),
        { role: "user", text },
      ];
      const history = allTurns.slice(-MAX_TURNS);
      setMessages((prev) => [...prev, { role: "user", text }]);
      setDraft("");
      setError("");
      setStreaming(true);
      setStatusLine("Thinking…");
      setStreamText("");

      const controller = new AbortController();
      abortRef.current = controller;
      let finalReply: AssistantReply | null = null;
      let answerText = "";

      try {
        await askMapAssistant({
          turns: history,
          location,
          signal: controller.signal,
          onEvent: (event: AssistantEvent) => {
            switch (event.type) {
              case "status":
                setStatusLine(event.text);
                break;
              case "delta":
                answerText += event.text;
                setStreamText(answerText);
                break;
              case "reset":
                answerText = "";
                setStreamText("");
                break;
              case "reply":
                finalReply = event.reply;
                break;
              case "error":
                setError(event.error);
                break;
            }
          },
        });
      } catch {
        if (!controller.signal.aborted) setError("The assistant could not answer just now. Please try again.");
      } finally {
        abortRef.current = null;
        if (finalReply) {
          setMessages((prev) => [...prev, { role: "assistant", text: finalReply!.answer, reply: finalReply }]);
        } else if (answerText) {
          setMessages((prev) => [...prev, { role: "assistant", text: answerText, reply: null }]);
        }
        setStreaming(false);
        setStatusLine("");
        setStreamText("");
      }
    },
    [messages, streaming, location],
  );

  const useMyLocation = useCallback(async () => {
    if (permissionState === "denied") {
      setShowAreaPicker(true);
      return;
    }
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") {
      setPermissionState("denied");
      setShowAreaPicker(true);
      return;
    }
    setPermissionState("granted");
    // Balanced accuracy: enough for "nearest bus stop", never a precise fix.
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.Balanced });
    setGps(fix.coords.latitude, fix.coords.longitude);
  }, [permissionState, setGps]);

  const areas = searchAreas(areaQuery, 8);

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.flex} keyboardVerticalOffset={90}>
        {/* Mobile-only assistant identity: a distinct branded guide, not the
            website's inline panel. */}
        <LinearGradient
          colors={[colors.midnight, colors.royalSteel]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <View style={styles.heroIcon}>
            <Ionicons name="navigate" size={18} color={colors.cloud} />
          </View>
          <View style={styles.heroCopy}>
            <AppText variant="title" style={styles.heroTitle}>
              EPE LAWA Guide
            </AppText>
            <AppText variant="caption" style={styles.heroCaption}>
              Places · routes · fares — Epe Division
            </AppText>
          </View>
        </LinearGradient>

        {/* Location banner / first-run explanation */}
        <View style={styles.locationBar}>
          {location ? (
            <>
              <Ionicons name={location.source === "gps" ? "location" : "business"} size={14} color={colors.navy} />
              <AppText variant="caption" style={styles.locationLabel} numberOfLines={1}>
                {location.label} · approximate
              </AppText>
              <Pressable onPress={() => setShowAreaPicker((shown) => !shown)} accessibilityRole="button" accessibilityLabel="Change your area">
                <AppText variant="caption" style={styles.locationChange}>
                  Change
                </AppText>
              </Pressable>
            </>
          ) : (
            <>
              <Ionicons name="location-outline" size={14} color={colors.inkMuted} />
              <AppText variant="caption" style={styles.locationLabel}>
                Sharing your area helps the assistant find places and routes near you. It is rounded to about 100 m and never saved.
              </AppText>
            </>
          )}
        </View>

        {showAreaPicker ? (
          <Card style={styles.picker}>
            <AppText variant="title">Which area are you in?</AppText>
            <View style={styles.pickerRow}>
              <Button label={location?.source === "gps" ? "Location on" : "Use my location"} onPress={() => void useMyLocation()} disabled={location?.source === "gps"} />
              <Button label="Close" variant="secondary" onPress={() => setShowAreaPicker(false)} />
            </View>
            <TextInput
              value={areaQuery}
              onChangeText={setAreaQuery}
              placeholder="Type an area — e.g. Epe, Ajah, Ikorodu…"
              placeholderTextColor={colors.inkMuted}
              style={styles.areaInput}
              accessibilityLabel="Search for your area"
            />
            <View style={styles.areaList}>
              {areas.map((area: Area) => (
                <Pressable
                  key={area.name}
                  onPress={() => {
                    setManual(area.name, area.kind);
                    setShowAreaPicker(false);
                    setAreaQuery("");
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${area.name}`}
                  style={({ pressed }) => [styles.areaRow, pressed && styles.pressed]}
                >
                  <AppText variant="body">{area.name}</AppText>
                  <AppText variant="caption">{area.context}</AppText>
                </Pressable>
              ))}
            </View>
          </Card>
        ) : null}

        <ScrollView ref={scrollRef} contentContainerStyle={styles.messages} onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}>
          {messages.length === 0 ? (
            <View style={styles.intro}>
              <AppText variant="headline">Find your way around Epe Division</AppText>
              <AppText variant="body" style={styles.introCopy}>
                Ask about places, routes, transport and fares in plain language. Answers come from EPE LAWA's verified
                records and open map data — never invented.
              </AppText>
              <View style={styles.suggestions}>
                {SUGGESTIONS.map((suggestion) => (
                  <Pressable
                    key={suggestion}
                    onPress={() => void send(suggestion)}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
                  >
                    <AppText variant="caption" style={styles.chipText}>{suggestion}</AppText>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          {messages.map((message, index) => (
            <View
              key={index}
              style={[styles.bubble, message.role === "user" ? styles.userBubble : styles.assistantBubble]}
              accessibilityLabel={message.role === "user" ? "Your question" : "Assistant answer"}
            >
              <AppText variant="body" style={message.role === "user" ? styles.userText : undefined}>
                {message.text}
              </AppText>
              {"reply" in message && message.reply ? <AnswerBody reply={message.reply} onFollowUp={(question) => void send(question)} /> : null}
            </View>
          ))}

          {streaming ? (
            <View style={[styles.bubble, styles.assistantBubble]}>
              {streamText ? (
                <AppText variant="body">{streamText}</AppText>
              ) : (
                <View style={styles.thinking}>
                  <ActivityIndicator size="small" color={colors.navy} />
                  <AppText variant="caption">{statusLine || "Thinking…"}</AppText>
                </View>
              )}
            </View>
          ) : null}

          {error ? (
            <Card style={styles.errorCard}>
              <AppText variant="body" style={styles.errorText}>{error}</AppText>
            </Card>
          ) : null}
        </ScrollView>

        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => void send(draft)}
            placeholder="Ask about a place or route…"
            placeholderTextColor={colors.inkMuted}
            editable={!streaming}
            multiline
            style={styles.input}
            accessibilityLabel="Ask the map assistant"
          />
          <Pressable
            onPress={() => void send(draft)}
            disabled={streaming || !draft.trim()}
            accessibilityRole="button"
            accessibilityLabel="Send question"
            style={({ pressed }) => [styles.send, (pressed || streaming || !draft.trim()) && styles.sendDisabled]}
          >
            <Ionicons name="arrow-up" size={18} color={colors.cloud} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    marginBottom: spacing.sm,
  },
  heroIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(167, 197, 245, 0.22)",
  },
  heroCopy: { flex: 1, gap: 2 },
  heroTitle: { color: colors.cloud },
  heroCaption: { color: colors.iceBlue },
  locationBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    backgroundColor: colors.mist,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginBottom: spacing.sm,
  },
  locationLabel: { flex: 1 },
  locationChange: { color: colors.navy, fontWeight: "700" },
  picker: { padding: spacing.md, marginBottom: spacing.sm },
  pickerRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  areaInput: {
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginTop: spacing.sm,
    color: colors.ink,
  },
  areaList: { gap: spacing.xs, marginTop: spacing.sm },
  areaRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 },
  messages: { gap: spacing.md, paddingBottom: spacing.xl },
  intro: { gap: spacing.sm, paddingVertical: spacing.md },
  introCopy: { color: colors.inkMuted },
  suggestions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.xs },
  bubble: { borderRadius: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, maxWidth: "100%" },
  userBubble: { backgroundColor: colors.cobalt, alignSelf: "flex-end", maxWidth: "85%", borderBottomRightRadius: 4 },
  userText: { color: colors.cloud },
  assistantBubble: { backgroundColor: colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, alignSelf: "stretch", borderBottomLeftRadius: 4 },
  thinking: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  errorCard: { padding: spacing.md, backgroundColor: colors.mist },
  errorText: { color: colors.danger },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    backgroundColor: colors.white,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    color: colors.ink,
  },
  send: { width: 40, height: 40, borderRadius: 999, backgroundColor: colors.cobalt, alignItems: "center", justifyContent: "center" },
  sendDisabled: { opacity: 0.4 },
  chip: { borderColor: colors.iceBlue, borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: spacing.md, paddingVertical: 6, backgroundColor: colors.mist },
  chipText: { color: colors.royalSteel, fontWeight: "600" },
  pressed: { opacity: 0.8 },
});
