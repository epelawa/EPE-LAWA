import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "../../src/components/ui/text";
import { SearchBar } from "../../src/components/ui/search-bar";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { AnswerBody } from "../../src/features/map-ai/answer";
import { askMapAssistant } from "../../src/features/map-ai/client";
import { useMapLocation } from "../../src/features/map-ai/location";
import { searchAreas } from "../../src/features/map-ai/areas";
import type { AssistantEvent, AssistantReply, AssistantTurn } from "../../src/features/map-ai/types";
import { colors, radius, shadow, spacing, tileGradients } from "../../src/theme";

/**
 * Map AI — a conversational guide to Epe. Location is permission-first: the
 * reason is explained before Android's dialog, refusing is never a dead end
 * (the area picker opens), and GPS is rounded to ~110 m, used only for the
 * current question and never persisted. Answers stream word by word from the
 * website's assistant ("status" → "delta"/"reset" → "reply", or "error").
 */

type Message = { role: "user"; text: string } | { role: "assistant"; text: string; reply: AssistantReply | null };

const SUGGESTIONS = [
  "How do I get to Epe General Hospital?",
  "Find the nearest pharmacy",
  "How much is a keke from Epe garage to Lagos Road?",
  "Where can I eat fresh fish in Epe?",
];

const MAX_TURNS = 12;
const GPS_TIMEOUT_MS = 12_000;

export default function MapAiScreen() {
  const insets = useSafeAreaInsets();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [statusLine, setStatusLine] = useState("");
  const [streamText, setStreamText] = useState("");
  const [error, setError] = useState("");
  const [showAreaPicker, setShowAreaPicker] = useState(false);
  const [areaQuery, setAreaQuery] = useState("");
  const [locating, setLocating] = useState(false);
  const [locationNote, setLocationNote] = useState("");
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const location = useMapLocation((state) => state.location);
  const setGps = useMapLocation((state) => state.setGps);
  const setManual = useMapLocation((state) => state.setManual);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(timer);
  }, [messages.length, streamText, statusLine, error]);

  const send = useCallback(
    async (question: string) => {
      const text = question.replace(/\s+/g, " ").trim().slice(0, 500);
      if (!text || streaming) return;
      const history: AssistantTurn[] = [
        ...messages.map((message): AssistantTurn => ({ role: message.role, text: message.text })),
        { role: "user" as const, text },
      ].slice(-MAX_TURNS);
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
        const reply = finalReply as AssistantReply | null;
        if (reply) setMessages((prev) => [...prev, { role: "assistant", text: reply.answer, reply }]);
        else if (answerText) setMessages((prev) => [...prev, { role: "assistant", text: answerText, reply: null }]);
        setStreaming(false);
        setStatusLine("");
        setStreamText("");
      }
    },
    [messages, streaming, location],
  );

  const stop = () => abortRef.current?.abort();

  const useMyLocation = useCallback(async () => {
    setLocationNote("");
    try {
      const current = await Location.getForegroundPermissionsAsync();
      if (!current.granted && !current.canAskAgain) {
        setLocationNote("Location is turned off for EPE LAWA. Choose your area instead.");
        setShowAreaPicker(true);
        return;
      }
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setShowAreaPicker(true);
        return;
      }
      setLocating(true);
      // Balanced accuracy: enough for "nearest bus stop", never a precise fix.
      const fix = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.Balanced }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), GPS_TIMEOUT_MS)),
      ]);
      const position = fix ?? (await Location.getLastKnownPositionAsync().catch(() => null));
      if (!position) {
        setLocationNote("We couldn’t get a GPS fix. Choose your area instead.");
        setShowAreaPicker(true);
        return;
      }
      setGps(position.coords.latitude, position.coords.longitude);
    } catch {
      setLocationNote("Location services are unavailable. Choose your area instead.");
      setShowAreaPicker(true);
    } finally {
      setLocating(false);
    }
  }, [setGps]);

  const areas = searchAreas(areaQuery, 10);
  const needsLocation = messages.some((m) => m.role === "assistant" && m.reply?.needsLocation) && !location;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <DetailHeader title="Map AI" />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.thread, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md }]}
        keyboardShouldPersistTaps="handled"
      >
        {messages.length === 0 ? (
          <View style={styles.intro}>
            <LinearGradient colors={[...tileGradients.blue]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.introCard}>
              <View style={styles.introIcon}>
                <Ionicons name="sparkles" size={26} color={colors.white} />
              </View>
              <AppText variant="headline" tone="inverse">
                Where do you want to go?
              </AppText>
              <AppText variant="small" tone="inverseMuted">
                Ask for routes, fares, opening hours or places anywhere in Epe Division. English, Yorùbá and Pidgin all work.
              </AppText>
            </LinearGradient>
            <AppText variant="overline" tone="accent">
              Try asking
            </AppText>
            {SUGGESTIONS.map((suggestion) => (
              <Pressable key={suggestion} onPress={() => void send(suggestion)} accessibilityRole="button" style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}>
                <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.royalSteel} />
                <AppText variant="body" style={styles.flex}>
                  {suggestion}
                </AppText>
                <Ionicons name="arrow-forward" size={16} color={colors.silver} />
              </Pressable>
            ))}
          </View>
        ) : null}

        {messages.map((message, index) =>
          message.role === "user" ? (
            <View key={index} style={styles.userBubble}>
              <AppText variant="body" tone="inverse">
                {message.text}
              </AppText>
            </View>
          ) : (
            <View key={index} style={styles.botRow}>
              <View style={styles.botAvatar}>
                <Ionicons name="navigate" size={14} color={colors.white} />
              </View>
              <View style={styles.botBubble}>
                <AppText variant="body" selectable>
                  {message.text}
                </AppText>
                {message.reply ? <AnswerBody reply={message.reply} onFollowUp={(q) => void send(q)} /> : null}
              </View>
            </View>
          ),
        )}

        {streaming ? (
          <View style={styles.botRow}>
            <View style={styles.botAvatar}>
              <Ionicons name="navigate" size={14} color={colors.white} />
            </View>
            <View style={styles.botBubble}>
              {streamText ? (
                <AppText variant="body">{streamText}</AppText>
              ) : (
                <View style={styles.statusRow}>
                  <ActivityIndicator size="small" color={colors.royalSteel} />
                  <AppText variant="small" tone="muted">
                    {statusLine || "Thinking…"}
                  </AppText>
                </View>
              )}
            </View>
          </View>
        ) : null}

        {error ? (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            <AppText variant="small" tone="danger" style={styles.flex}>
              {error}
            </AppText>
          </View>
        ) : null}

        {needsLocation ? (
          <Pressable onPress={() => void useMyLocation()} style={styles.locationAsk} accessibilityRole="button">
            <Ionicons name="locate" size={18} color={colors.royalSteel} />
            <AppText variant="small" tone="accent" style={styles.flex}>
              Share your approximate location for nearby answers
            </AppText>
          </Pressable>
        ) : null}
      </ScrollView>

      <View style={[styles.composer, { paddingBottom: insets.bottom + spacing.sm }]}>
        <View style={styles.locationBar}>
          <Pressable onPress={() => void useMyLocation()} disabled={locating} accessibilityRole="button" accessibilityLabel="Use my location" style={styles.locationPill}>
            {locating ? <ActivityIndicator size="small" color={colors.royalSteel} /> : <Ionicons name={location?.source === "gps" ? "locate" : "locate-outline"} size={14} color={colors.royalSteel} />}
            <AppText variant="caption" tone="accent" numberOfLines={1} style={styles.bold}>
              {location ? location.label : "Use my location"}
            </AppText>
          </Pressable>
          <Pressable onPress={() => setShowAreaPicker(true)} accessibilityRole="button" accessibilityLabel="Choose an area" style={styles.locationPill}>
            <Ionicons name="map-outline" size={14} color={colors.royalSteel} />
            <AppText variant="caption" tone="accent" style={styles.bold}>
              Choose area
            </AppText>
          </Pressable>
        </View>
        {locationNote ? (
          <AppText variant="caption" tone="muted">
            {locationNote}
          </AppText>
        ) : null}
        <View style={styles.inputRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Ask Map AI…"
            placeholderTextColor={colors.silver}
            multiline
            maxLength={500}
            style={styles.input}
            accessibilityLabel="Question for Map AI"
            onSubmitEditing={() => void send(draft)}
            blurOnSubmit
            returnKeyType="send"
          />
          {streaming ? (
            <Pressable onPress={stop} accessibilityRole="button" accessibilityLabel="Stop answer" style={[styles.send, styles.stop]}>
              <Ionicons name="stop" size={16} color={colors.white} />
            </Pressable>
          ) : (
            <Pressable onPress={() => void send(draft)} disabled={!draft.trim()} accessibilityRole="button" accessibilityLabel="Send question" style={[styles.send, !draft.trim() && styles.sendOff]}>
              <Ionicons name="arrow-up" size={20} color={colors.white} />
            </Pressable>
          )}
        </View>
      </View>

      <Modal visible={showAreaPicker} animationType="slide" transparent onRequestClose={() => setShowAreaPicker(false)}>
        <Pressable style={styles.scrim} onPress={() => setShowAreaPicker(false)} accessibilityLabel="Close area picker" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}>
          <View style={styles.grabber} />
          <AppText variant="headline">Choose your area</AppText>
          <AppText variant="small" tone="muted">
            Answers will be tailored to this area. Nothing is saved.
          </AppText>
          <SearchBar value={areaQuery} onChangeText={setAreaQuery} placeholder="Search towns in Epe Division" />
          <ScrollView style={styles.areaList} keyboardShouldPersistTaps="handled">
            {areas.map((area) => (
              <Pressable
                key={`${area.kind}-${area.name}`}
                onPress={() => {
                  setManual(area.name, area.kind);
                  setShowAreaPicker(false);
                  setAreaQuery("");
                  setLocationNote("");
                }}
                accessibilityRole="button"
                style={styles.area}
              >
                <Ionicons name="location-outline" size={18} color={colors.royalSteel} />
                <View style={styles.flex}>
                  <AppText variant="body">{area.name}</AppText>
                  <AppText variant="caption">{area.context}</AppText>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  pressed: { opacity: 0.85 },
  thread: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md },
  intro: { gap: spacing.sm },
  introCard: { borderRadius: radius.xl, padding: spacing.xl, gap: spacing.sm, marginBottom: spacing.md, ...shadow.raised },
  introIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center", marginBottom: spacing.xs },
  suggestion: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  userBubble: { alignSelf: "flex-end", maxWidth: "85%", backgroundColor: colors.royalSteel, borderRadius: radius.lg, borderBottomRightRadius: 4, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  botRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  botAvatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.navy, alignItems: "center", justifyContent: "center", marginTop: 2 },
  botBubble: { flex: 1, backgroundColor: colors.white, borderRadius: radius.lg, borderTopLeftRadius: 4, padding: spacing.md, gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  error: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  locationAsk: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.mist, borderRadius: radius.md, padding: spacing.md },
  composer: { backgroundColor: colors.white, paddingHorizontal: spacing.md, paddingTop: spacing.sm, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  locationBar: { flexDirection: "row", gap: spacing.sm },
  locationPill: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "60%", paddingHorizontal: spacing.md, minHeight: 32, borderRadius: radius.pill, backgroundColor: colors.mist },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  input: { flex: 1, minHeight: 46, maxHeight: 120, backgroundColor: colors.cloud, borderRadius: 23, paddingHorizontal: spacing.lg, paddingTop: 12, paddingBottom: 12, fontSize: 15, color: colors.ink },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.royalSteel, alignItems: "center", justifyContent: "center" },
  sendOff: { backgroundColor: colors.silver },
  stop: { backgroundColor: colors.danger },
  scrim: { flex: 1, backgroundColor: colors.scrim },
  sheet: { maxHeight: "75%", backgroundColor: colors.white, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, gap: spacing.md },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.hairline },
  areaList: { flexGrow: 0 },
  area: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
});
