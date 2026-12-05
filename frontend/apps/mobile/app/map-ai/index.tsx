import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { ScrollView } from "../../src/components/ui/scroll";
import { LinearGradient } from "expo-linear-gradient";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { AppText } from "../../src/components/ui/text";
import { SearchBar } from "../../src/components/ui/search-bar";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { AnswerBody } from "../../src/features/map-ai/answer";
import { askMapAssistant, reportMapAnswer, type AnswerReportReason } from "../../src/features/map-ai/client";
import { useMapLocation } from "../../src/features/map-ai/location";
import { searchAreas } from "../../src/features/map-ai/areas";
import type { AssistantEvent, AssistantReply, AssistantTurn } from "../../src/features/map-ai/types";
import { colors, radius, shadow, spacing, tileGradients } from "../../src/theme";
import { Sheet } from "../../src/components/ui/sheet";
import { IconButton } from "../../src/components/ui/icon-button";
import { confirmDialog, showDialog, showToast } from "../../src/components/ui/dialog";
import { openShare } from "../../src/components/ui/share-sheet";
import { useMapAiHistory } from "../../src/features/map-ai/history";
import { answerText as plainAnswer, findSavedAnswers, historyBucket, newConversationId, type ChatMessage, type SavedAnswer } from "../../src/features/map-ai/history-core";
import { useOffline } from "../../src/hooks/use-offline";
import { onlineManager } from "@tanstack/react-query";
import { speak as readAloud, stopSpeaking, useVoiceQuestion } from "../../src/features/map-ai/voice";
import { relativeTime } from "../../src/lib/dates";
import { haptic } from "../../src/lib/haptics";
import { siteLink } from "../../src/lib/config";
import * as Clipboard from "expo-clipboard";

/**
 * Map AI — a conversational guide to Epe. Location is permission-first: the
 * reason is explained before Android's dialog, refusing is never a dead end
 * (the area picker opens), and GPS is rounded to ~110 m, used only for the
 * current question and never persisted. Answers stream word by word from the
 * website's assistant ("status" → "delta"/"reset" → "reply", or "error").
 */

type Message = ChatMessage;

const SUGGESTIONS = [
  "How do I get to Epe General Hospital?",
  "Find the nearest pharmacy",
  "How much is a keke from Epe garage to Lagos Road?",
  "Where can I eat fresh fish in Epe?",
];

// The server reads the last 6 turns; sending more only costs data and time.
const MAX_TURNS = 6;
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
  const scrollRef = useRef<ScrollView | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const location = useMapLocation((state) => state.location);
  const setGps = useMapLocation((state) => state.setGps);
  const setManual = useMapLocation((state) => state.setManual);
  const history = useMapAiHistory();
  const [conversationId, setConversationId] = useState(() => newConversationId());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  // `auto` = sent by itself after reconnecting: whatever is typed in the box is left alone.
  const sendRef = useRef<(q: string, auto?: boolean) => void>(() => undefined);
  // Offline: the question waits here and is asked by itself when the phone is back online.
  const offline = useOffline();
  // It belongs to the conversation it was asked in; switching conversation cancels it.
  const [waiting, setWaiting] = useState<{ question: string; conversationId: string } | null>(null);
  // Worked out from the current history, so answers loaded after the question was asked still show.
  const waitingSaved: SavedAnswer[] = useMemo(() => (waiting ? findSavedAnswers(history.conversations, waiting.question) : []), [waiting, history.conversations]);
  const voice = useVoiceQuestion(
    (text) => setDraft(text),
    (text) => sendRef.current(text),
  );

  // Other screens (Emergency help) can open Map AI with a question ready to send.
  const { q: preset } = useLocalSearchParams<{ q?: string }>();
  useEffect(() => {
    if (typeof preset === "string" && preset.trim()) setDraft(preset.trim().slice(0, 500));
  }, [preset]);

  useEffect(() => {
    void history.load();
    return () => stopSpeaking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the conversation on this phone (questions + answers only, never location).
  useEffect(() => {
    if (!streaming && messages.length) history.save(conversationId, messages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, streaming, conversationId]);

  // Auto-location mode: if switched on and already permitted, locate quietly on open —
  // last known fix first (instant), then a fresh balanced fix in the background.
  useEffect(() => {
    if (!history.loaded || !history.autoLocation || location) return;
    let cancelled = false;
    void (async () => {
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (!permission.granted || cancelled) return;
        const last = await Location.getLastKnownPositionAsync({ maxAge: 15 * 60_000 }).catch(() => null);
        if (last && !cancelled) setGps(last.coords.latitude, last.coords.longitude);
        const fresh = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.Balanced }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), GPS_TIMEOUT_MS)),
        ]).catch(() => null);
        if (fresh && !cancelled) setGps(fresh.coords.latitude, fresh.coords.longitude);
      } catch {
        // Auto-location is a convenience; the area picker still works.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history.loaded, history.autoLocation]);

  const newChat = () => {
    abortRef.current?.abort();
    stopSpeaking();
    setSpeakingIndex(null);
    setMessages([]);
    setError("");
    setDraft("");
    setWaiting(null);
    setConversationId(newConversationId());
  };

  const openConversation = (id: string) => {
    const found = history.conversations.find((c) => c.id === id);
    if (!found) return;
    abortRef.current?.abort();
    stopSpeaking();
    setSpeakingIndex(null);
    setMessages(found.messages);
    setConversationId(found.id);
    setError("");
    setWaiting(null);
    setHistoryOpen(false);
  };

  const reportAnswer = async (index: number, message: Message) => {
    const choice = await showDialog({
      title: "Report this answer",
      message: "Map AI answers are generated automatically. Tell us what is wrong and a person will review it. Your name and location are not sent.",
      icon: "flag-outline",
      actions: [
        { id: "cancel", label: "Cancel", style: "cancel" },
        { id: "wrong", label: "Wrong or misleading" },
        { id: "offensive", label: "Offensive or harmful", style: "destructive" },
      ],
    });
    if (choice !== "wrong" && choice !== "offensive") return;
    const question = [...messages.slice(0, index)].reverse().find((item) => item.role === "user")?.text ?? "";
    const result = await reportMapAnswer(question, plainAnswer(message), choice as AnswerReportReason);
    if (result.ok) haptic.success();
    showToast(result.message, { icon: result.ok ? "checkmark-circle-outline" : "alert-circle-outline" });
  };

  const toggleSpeak = (index: number, message: Message) => {
    if (speakingIndex === index) {
      stopSpeaking();
      setSpeakingIndex(null);
      return;
    }
    setSpeakingIndex(index);
    readAloud(plainAnswer(message), () => setSpeakingIndex((current) => (current === index ? null : current)));
  };

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(timer);
  }, [messages.length, streamText, statusLine, error]);

  useEffect(() => {
    if (offline || !waiting || streaming) return;
    const { question, conversationId: askedIn } = waiting;
    setWaiting(null);
    // Only ever sent into the conversation it was asked in.
    if (askedIn === conversationId) sendRef.current(question, true);
  }, [offline, waiting, streaming, conversationId]);

  // Claimed at once (unlike the `streaming` state), so a reconnect send and a typed
  // send in the same moment can never start two answers.
  const inFlightRef = useRef(false);
  const send = useCallback(
    async (question: string, auto = false) => {
      const text = question.replace(/\s+/g, " ").trim().slice(0, 500);
      if (!text || streaming || inFlightRef.current) return;
      if (!onlineManager.isOnline()) {
        if (waiting) {
          // One question waits at a time; this one stays in the box so it is not lost.
          setDraft(text);
          showToast("One question is already waiting. Cancel it first, or wait until you are back online.", { icon: "time-outline" });
          return;
        }
        setDraft("");
        setError("");
        setWaiting({ question: text, conversationId });
        return;
      }
      const history: AssistantTurn[] = [
        ...messages.map((message): AssistantTurn => ({ role: message.role, text: message.text })),
        { role: "user" as const, text },
      ].slice(-MAX_TURNS);
      setMessages((prev) => [...prev, { role: "user", text }]);
      if (!auto) setDraft("");
      setError("");
      inFlightRef.current = true;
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
        if (reply) {
          setMessages((prev) => [...prev, { role: "assistant", text: reply.answer, reply }]);
          if (useMapAiHistory.getState().speakAnswers) {
            // The question was appended above, so the answer lands at messages.length + 1.
            const index = messages.length + 1;
            setSpeakingIndex(index);
            readAloud(plainAnswer({ role: "assistant", text: reply.answer, reply }), () => setSpeakingIndex((current) => (current === index ? null : current)));
          }
        }
        else if (answerText) setMessages((prev) => [...prev, { role: "assistant", text: answerText, reply: null }]);
        inFlightRef.current = false;
        setStreaming(false);
        setStatusLine("");
        setStreamText("");
      }
    },
    [messages, streaming, location, waiting, conversationId],
  );

  sendRef.current = (q: string, auto?: boolean) => void send(q, auto);
  const stop = () => abortRef.current?.abort();
  const lastQuestion = [...messages].reverse().find((m) => m.role === "user")?.text ?? "";
  const retry = () => {
    if (!lastQuestion || streaming) return;
    // Drop the last exchange and ask again.
    setMessages((prev) => {
      const at = prev.map((m) => m.role).lastIndexOf("user");
      return at >= 0 ? prev.slice(0, at) : prev;
    });
    setTimeout(() => sendRef.current(lastQuestion), 0);
  };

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
      <DetailHeader
        title="Map AI"
        right={
          <View style={styles.headerActions}>
            <IconButton icon="time-outline" label="Past conversations" tone="light" dot={false} onPress={() => setHistoryOpen(true)} />
            {messages.length ? <IconButton icon="create-outline" label="New conversation" tone="light" onPress={newChat} /> : null}
          </View>
        }
      />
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
            <AppText variant="label" tone="accent">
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
                <View style={styles.answerActions}>
                  {message.reply?.cached ? (
                    <View style={styles.instant} accessibilityLabel="Instant answer from recent questions">
                      <Ionicons name="flash" size={11} color={colors.success} />
                      <AppText variant="caption" style={styles.instantText}>
                        Instant
                      </AppText>
                    </View>
                  ) : null}
                  <View style={styles.flex} />
                  <Pressable onPress={() => toggleSpeak(index, message)} hitSlop={8} accessibilityRole="button" accessibilityLabel={speakingIndex === index ? "Stop reading" : "Read answer aloud"} style={styles.answerAction}>
                    <Ionicons name={speakingIndex === index ? "stop-circle-outline" : "volume-high-outline"} size={17} color={colors.royalSteel} />
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      void Clipboard.setStringAsync(plainAnswer(message)).then(() => showToast("Answer copied", { icon: "copy-outline" }));
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Copy answer"
                    style={styles.answerAction}
                  >
                    <Ionicons name="copy-outline" size={16} color={colors.royalSteel} />
                  </Pressable>
                  <Pressable
                    onPress={() => openShare({ title: "Map AI · EPE LAWA", url: siteLink("/map"), text: plainAnswer(message) })}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Share answer"
                    style={styles.answerAction}
                  >
                    <Ionicons name="share-social-outline" size={16} color={colors.royalSteel} />
                  </Pressable>
                  <Pressable
                    onPress={() => void reportAnswer(index, message)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Report answer"
                    style={styles.answerAction}
                  >
                    <Ionicons name="flag-outline" size={16} color={colors.royalSteel} />
                  </Pressable>
                  {index === messages.length - 1 && !streaming ? (
                    <Pressable onPress={retry} hitSlop={8} accessibilityRole="button" accessibilityLabel="Ask again" style={styles.answerAction}>
                      <Ionicons name="refresh" size={16} color={colors.royalSteel} />
                    </Pressable>
                  ) : null}
                </View>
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

        {waiting ? (
          <View style={styles.waiting} accessibilityLiveRegion="polite">
            <View style={styles.waitingHead}>
              <Ionicons name="cloud-offline-outline" size={18} color={colors.royalSteel} />
              <AppText variant="small" style={styles.flex}>
                You are offline. I will ask “{waiting.question}” as soon as you are back online.
              </AppText>
              <Pressable onPress={() => setWaiting(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancel this question">
                <AppText variant="small" tone="accent" style={styles.bold}>Cancel</AppText>
              </Pressable>
            </View>
            {waitingSaved.length ? (
              <>
                <AppText variant="small" tone="muted">Meanwhile, from answers saved on this phone:</AppText>
                {waitingSaved.map((item) => (
                  <View key={`${item.conversationId}-${item.question}`} style={styles.savedAnswer}>
                    <AppText variant="small" style={styles.bold}>You asked: {item.question}</AppText>
                    <AppText variant="small" tone="soft" numberOfLines={8}>{plainAnswer(item.answer)}</AppText>
                    <AppText variant="caption" tone="muted">Saved {relativeTime(new Date(item.updatedAt).toISOString())} · may be out of date</AppText>
                  </View>
                ))}
              </>
            ) : (
              <AppText variant="small" tone="muted">Nothing saved on this phone matches this question yet.</AppText>
            )}
          </View>
        ) : null}

        {error ? (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            <AppText variant="small" tone="danger" style={styles.flex}>
              {error}
            </AppText>
            {lastQuestion && !streaming ? (
              <Pressable onPress={retry} hitSlop={8} accessibilityRole="button" accessibilityLabel="Try again">
                <AppText variant="small" tone="accent" style={styles.bold}>
                  Try again
                </AppText>
              </Pressable>
            ) : null}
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
          <Pressable
            onPress={() => {
              const next = !history.autoLocation;
              haptic.select();
              history.setPref("autoLocation", next);
              if (next && !location) void useMyLocation();
              showToast(next ? "Auto-location on — Map AI will use your approximate area each time" : "Auto-location off", { icon: next ? "locate" : "locate-outline" });
            }}
            accessibilityRole="switch"
            accessibilityState={{ checked: history.autoLocation }}
            accessibilityLabel="Always use my location"
            style={[styles.locationPill, history.autoLocation && styles.pillOn]}
          >
            <Ionicons name={history.autoLocation ? "flash" : "flash-outline"} size={13} color={history.autoLocation ? colors.white : colors.royalSteel} />
            <AppText variant="caption" tone={history.autoLocation ? "inverse" : "accent"} style={styles.bold}>
              Auto
            </AppText>
          </Pressable>
          <Pressable onPress={() => setShowAreaPicker(true)} accessibilityRole="button" accessibilityLabel="Choose an area" style={styles.locationPill}>
            <Ionicons name="map-outline" size={14} color={colors.royalSteel} />
            <AppText variant="caption" tone="accent" style={styles.bold}>
              Choose area
            </AppText>
          </Pressable>
        </View>
        {voice.error ? (
          <AppText variant="caption" tone="muted" onPress={voice.clearError}>
            {voice.error}
          </AppText>
        ) : null}
        {voice.state === "listening" ? (
          <View style={styles.listening} accessibilityLiveRegion="polite">
            <View style={styles.recDot} />
            <AppText variant="caption" tone="danger" style={styles.bold}>
              Listening… speak your question, it sends when you stop
            </AppText>
          </View>
        ) : null}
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
          ) : voice.state === "listening" ? (
            <Pressable onPress={voice.stop} accessibilityRole="button" accessibilityLabel="Stop listening" style={[styles.send, styles.stop]}>
              <Ionicons name="mic" size={20} color={colors.white} />
            </Pressable>
          ) : draft.trim() ? (
            <Pressable onPress={() => void send(draft)} accessibilityRole="button" accessibilityLabel="Send question" style={styles.send}>
              <Ionicons name="arrow-up" size={20} color={colors.white} />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => {
                haptic.tap();
                void voice.start();
              }}
              accessibilityRole="button"
              accessibilityLabel="Ask with your voice"
              style={[styles.send, styles.mic]}
            >
              <Ionicons name="mic-outline" size={21} color={colors.white} />
            </Pressable>
          )}
        </View>
      </View>

      <Sheet visible={showAreaPicker} onClose={() => setShowAreaPicker(false)} title="Choose your area" subtitle="Answers will be tailored to this area. Nothing is saved.">
        <View style={styles.sheetBody}>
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
      </Sheet>
      <Sheet visible={historyOpen} onClose={() => setHistoryOpen(false)} title="Past conversations" subtitle="Saved on this phone only. Your location is never saved.">
        <View style={styles.sheetBody}>
          <Pressable
            onPress={() => {
              history.setPref("speakAnswers", !history.speakAnswers);
              haptic.select();
            }}
            accessibilityRole="switch"
            accessibilityState={{ checked: history.speakAnswers }}
            style={styles.prefRow}
          >
            <Ionicons name="volume-high-outline" size={18} color={colors.royalSteel} />
            <AppText variant="body" style={styles.flex}>
              Read answers aloud automatically
            </AppText>
            <Ionicons name={history.speakAnswers ? "toggle" : "toggle-outline"} size={30} color={history.speakAnswers ? colors.royalSteel : colors.silver} />
          </Pressable>
          {history.conversations.length === 0 ? (
            <View style={styles.historyEmpty}>
              <Ionicons name="chatbubbles-outline" size={28} color={colors.silver} />
              <AppText variant="subtitle">No past conversations yet</AppText>
              <AppText variant="small" tone="muted" style={styles.centerText}>
                Questions you ask Map AI will be kept here so you can pick them up again — even offline.
              </AppText>
            </View>
          ) : (
            <ScrollView style={styles.areaList} keyboardShouldPersistTaps="handled">
              {history.conversations.map((c, i) => {
                const bucket = historyBucket(c.updatedAt);
                const showBucket = i === 0 || historyBucket(history.conversations[i - 1]!.updatedAt) !== bucket;
                return (
                  <View key={c.id}>
                    {showBucket ? (
                      <AppText variant="label" tone="accent" style={styles.bucket}>
                        {bucket}
                      </AppText>
                    ) : null}
                    <Pressable
                      onPress={() => openConversation(c.id)}
                      onLongPress={() => {
                        haptic.warning();
                        void confirmDialog({ title: "Delete this conversation?", message: c.title, confirmLabel: "Delete", destructive: true, icon: "trash-outline" }).then((ok) => {
                          if (ok) history.remove(c.id);
                        });
                      }}
                      accessibilityRole="button"
                      accessibilityHint="Long-press to delete"
                      style={[styles.area, c.id === conversationId && styles.areaCurrent]}
                    >
                      <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.royalSteel} />
                      <View style={styles.flex}>
                        <AppText variant="body" numberOfLines={1}>
                          {c.title}
                        </AppText>
                        <AppText variant="caption">
                          {Math.ceil(c.messages.length / 2)} {c.messages.length > 2 ? "questions" : "question"} · {relativeTime(new Date(c.updatedAt).toISOString())}
                        </AppText>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={colors.silver} />
                    </Pressable>
                  </View>
                );
              })}
              <Pressable
                onPress={() => {
                  void confirmDialog({ title: "Clear all conversations?", message: "This removes Map AI history from this phone.", confirmLabel: "Clear all", destructive: true, icon: "trash-outline" }).then((ok) => {
                    if (ok) history.clear();
                  });
                }}
                accessibilityRole="button"
                style={styles.clearAll}
              >
                <AppText variant="small" tone="danger" style={styles.bold}>
                  Clear all
                </AppText>
              </Pressable>
            </ScrollView>
          )}
        </View>
      </Sheet>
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
  waiting: { gap: spacing.sm, backgroundColor: colors.mist, borderRadius: radius.md, padding: spacing.md },
  waitingHead: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  savedAnswer: { gap: 4, backgroundColor: colors.white, borderRadius: radius.sm, padding: spacing.sm },
  locationAsk: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.mist, borderRadius: radius.md, padding: spacing.md },
  composer: { backgroundColor: colors.white, paddingHorizontal: spacing.md, paddingTop: spacing.sm, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  locationBar: { flexDirection: "row", gap: spacing.sm },
  locationPill: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "60%", paddingHorizontal: spacing.md, minHeight: 32, borderRadius: radius.pill, backgroundColor: colors.mist },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  input: { flex: 1, minHeight: 46, maxHeight: 120, backgroundColor: colors.cloud, borderRadius: 23, paddingHorizontal: spacing.lg, paddingTop: 12, paddingBottom: 12, fontSize: 15, color: colors.ink },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.royalSteel, alignItems: "center", justifyContent: "center" },
  sendOff: { backgroundColor: colors.silver },
  stop: { backgroundColor: colors.danger },
  mic: { backgroundColor: colors.navy },
  headerActions: { flexDirection: "row", gap: spacing.xs },
  answerActions: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: 2 },
  answerAction: { minWidth: 28, minHeight: 28, alignItems: "center", justifyContent: "center" },
  instant: { flexDirection: "row", alignItems: "center", gap: 2, backgroundColor: colors.successSoft, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8 },
  instantText: { color: colors.success, fontWeight: "800", fontSize: 10 },
  pillOn: { backgroundColor: colors.royalSteel },
  listening: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  recDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  prefRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  historyEmpty: { alignItems: "center", gap: spacing.xs, paddingVertical: spacing.xl },
  centerText: { textAlign: "center" },
  bucket: { marginTop: spacing.md },
  areaCurrent: { backgroundColor: colors.mist },
  clearAll: { alignItems: "center", paddingVertical: spacing.lg },
  sheetBody: { gap: spacing.md, flexShrink: 1 },
  areaList: { flexGrow: 0 },
  area: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
