import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, PanResponder, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { ScrollView } from "../../src/components/ui/scroll";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { RotatingStatus } from "../../src/components/ui/rotating-status";
import { AppText } from "../../src/components/ui/text";
import { SearchBar } from "../../src/components/ui/search-bar";
import { goBack } from "../../src/components/ui/detail-header";
import { openPlace } from "../../src/features/map-ai/answer";
import { AskAnswer, ask, pinsFor, routeFor } from "../../src/features/map-ai/ask-answer";
import { AskMapView, type MapViewHandle, type RouteResult } from "../../src/features/map-ai/map-view";
import type { MapLayer, MapPin, MapPoint } from "../../src/features/map-ai/map-html";
import { askMapAssistant, reportMapAnswer, type AnswerReportReason } from "../../src/features/map-ai/client";
import { findCachedAnswer, rememberAnswer } from "../../src/features/map-ai/answer-cache";
import { useMapLocation } from "../../src/features/map-ai/location";
import { JourneyBanner, JourneyCard } from "../../src/features/journey/journey-ui";
import { useJourney } from "../../src/features/journey/store";
import { searchAreas } from "../../src/features/map-ai/areas";
import { DestinationPicker } from "../../src/features/map-ai/destination-picker";
import type { AssistantEvent, AssistantPlace, AssistantReply, AssistantTurn } from "../../src/features/map-ai/types";
import { colors, radius, shadow, spacing } from "../../src/theme";
import { Sheet } from "../../src/components/ui/sheet";
import { confirmDialog, showDialog, showToast } from "../../src/components/ui/dialog";
import { openShare } from "../../src/components/ui/share-sheet";
import { useMapAiHistory } from "../../src/features/map-ai/history";
import { answerText as plainAnswer, findSavedAnswers, historyBucket, newConversationId, type ChatMessage, type SavedAnswer } from "../../src/features/map-ai/history-core";
import { useOffline } from "../../src/hooks/use-offline";
import { onlineManager, useQuery } from "@tanstack/react-query";
import { useMapPlaces } from "../../src/features/map-ai/places";
import { distanceMeters, pointLink, QUICK_CATEGORIES, recentQuestions, tripWeatherLine, weatherTownFor } from "../../src/features/map-ai/map-tools";
import { distanceText } from "../../src/features/map-ai/ask-answer";
import { fetchForecast, WEATHER_PLACES } from "../../src/features/weather/forecast";
import { speak as readAloud, stopSpeaking, useVoiceQuestion } from "../../src/features/map-ai/voice";
import { relativeTime } from "../../src/lib/dates";
import { haptic } from "../../src/lib/haptics";
import { siteLink } from "../../src/lib/config";
import * as Clipboard from "expo-clipboard";
import { ENTER_EASING, ENTER_MS } from "../../src/lib/motion";
import { useKeyboardInset } from "../../src/lib/keyboard";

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
  "Are there secondary schools around Epe town?",
  "Where is the nearest mosque and the nearest church to me?",
  "What time does Epe General Hospital open?",
  "What are two ways to get from Epe to Ijebu-Ode?",
];

// The conversation is remembered: the server reads the last 10 turns (it accepts 12).
const MAX_TURNS = 10;
/** Every area in the list (the picker scrolls). */
const AREA_PICKER_ALL = 1000;
/** With the keyboard up the sheet shrinks, but the question box and a line of answer stay visible. */
const MIN_SHEET_WITH_KEYBOARD = 140;
const GPS_TIMEOUT_MS = 12_000;
/** A position this recent is used as it is. */
const FRESH_FIX_MS = 2 * 60_000;
/** Longest a question waits for a first position. */
const SEND_FIX_WAIT_MS = 6_000;

export default function MapAiScreen() {
  const insets = useSafeAreaInsets();
  // The question box floats just above the keyboard (Android edge-to-edge does not resize
  // the window, so the keyboard used to cover it): same measurement as the chat composer.
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useKeyboardInset(rootRef);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const id = keyboard.inset.addListener(({ value }) => setKeyboardHeight(Math.round(value)));
    return () => keyboard.inset.removeListener(id);
  }, [keyboard.inset]);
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
  // "To": where the person is going; every answer in this conversation is about it.
  const goal = useMapLocation((state) => state.destination);
  const setGoal = useMapLocation((state) => state.setDestination);
  const [goalOpen, setGoalOpen] = useState(false);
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

  // Other screens (Emergency help) can open Map AI with a question ready to send;
  // a business page's "Directions" opens it with that business as the destination.
  const { q: preset, to, lat, lng } = useLocalSearchParams<{ q?: string; to?: string; lat?: string; lng?: string }>();
  useEffect(() => {
    if (typeof preset === "string" && preset.trim()) setDraft(preset.trim().slice(0, 500));
  }, [preset]);
  const askedToRef = useRef("");
  useEffect(() => {
    const label = typeof to === "string" ? to.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    if (!label || !history.loaded || askedToRef.current === label) return;
    askedToRef.current = label;
    const latitude = Number(lat), longitude = Number(lng);
    const point = Number.isFinite(latitude) && Number.isFinite(longitude) && lat && lng ? { latitude, longitude } : {};
    setGoal({ kind: "place", label, ...point });
    setTimeout(() => sendRef.current(`How do I get to ${label}?`), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, lat, lng, history.loaded]);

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

  // The phone's position (GPS, Wi-Fi and mobile signal, fused by the system) is
  // found by itself: on open and before every question, so directions always
  // start from where the person really is. Permission is asked once, ever; if it
  // is refused, the area list or a long press on the map says where they are.
  const setPinned = useMapLocation((state) => state.setPinned);
  const locateNow = useCallback(async (waitMs: number): Promise<boolean> => {
    try {
      const last = await Location.getLastKnownPositionAsync({ maxAge: FRESH_FIX_MS, requiredAccuracy: 150 }).catch(() => null);
      if (last) setGps(last.coords.latitude, last.coords.longitude);
      const fresh = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.High }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs)),
      ]).catch(() => null);
      // A spot the person set by hand on the map is never overwritten.
      if (fresh && !useMapLocation.getState().location?.pinned) setGps(fresh.coords.latitude, fresh.coords.longitude);
      return Boolean(last || fresh);
    } catch {
      return false;
    }
  }, [setGps]);
  useEffect(() => {
    if (!history.loaded || !history.autoLocation) return;
    let cancelled = false;
    void (async () => {
      try {
        let permission = await Location.getForegroundPermissionsAsync();
        if (!permission.granted && permission.canAskAgain && !history.locationAsked && !cancelled) {
          history.setPref("locationAsked", true);
          permission = await Location.requestForegroundPermissionsAsync();
        }
        if (cancelled) return;
        if (!permission.granted) {
          if (!useMapLocation.getState().location) setLocationNote("Location is off for EPE LAWA. Choose your area, or press and hold the map where you are.");
          return;
        }
        await locateNow(GPS_TIMEOUT_MS);
      } catch {
        // The area picker and the map still work.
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
    setGoal(null);
    setConversationId(newConversationId());
  };

  const openConversation = (id: string) => {
    const found = history.conversations.find((c) => c.id === id);
    if (!found) return;
    abortRef.current?.abort();
    stopSpeaking();
    setSpeakingIndex(null);
    setMessages(found.messages);
    setGoal(null);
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
      setStatusLine("");
      setStreamText("");

      const controller = new AbortController();
      abortRef.current = controller;
      // Directions start from where the person is now: a fix older than a
      // couple of minutes is refreshed first (a short wait, never a long one).
      const here = useMapLocation.getState().location;
      const stale = !here || (here.source === "gps" && !here.pinned && Date.now() - here.updatedAt > FRESH_FIX_MS);
      if (stale && useMapAiHistory.getState().autoLocation) {
        const permission = await Location.getForegroundPermissionsAsync().catch(() => null);
        if (permission?.granted) {
          setStatusLine("Finding where you are…");
          await locateNow(here ? 2500 : SEND_FIX_WAIT_MS);
        }
      }
      let finalReply: AssistantReply | null = null;
      let answerText = "";
      try {
        await askMapAssistant({
          turns: history,
          // Read now, not from the last render: the fix above may have just arrived.
          location: useMapLocation.getState().location,
          // Read now, not from the last render: picking a destination asks at once.
          destination: useMapLocation.getState().destination,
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
        if (!controller.signal.aborted) {
          // Data off (or a bad moment): a place asked about before still answers,
          // from the copy saved on this phone the first time it was asked.
          const saved = await findCachedAnswer(text).catch(() => null);
          if (saved) {
            setMessages((prev) => [...prev, { role: "assistant", text: `${saved.text}\n\n(Saved on this phone from your earlier ask — shown while offline.)`, reply: saved.reply }]);
            haptic.success();
          } else {
            setError("You're offline, and you haven't asked this here before. Reconnect and try again.");
          }
        }
      } finally {
        abortRef.current = null;
        const reply = finalReply as AssistantReply | null;
        if (reply) {
          rememberAnswer(text, reply.answer, reply);
          setMessages((prev) => [...prev, { role: "assistant", text: reply.answer, reply }]);
          // A gentle tap and a spoken cue when the answer is ready (for screen readers too).
          haptic.success();
          AccessibilityInfo.announceForAccessibility("Map AI answered");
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
    [messages, streaming, waiting, conversationId, locateNow],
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
      // High accuracy: GPS, Wi-Fi and mobile signal together, rounded to ~11 m.
      const fix = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.High }),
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

  // Nothing typed: every Epe Division area (Imokun, Poka, Lagos Road…), scrollable. Typing: the best 40 matches.
  const areas = searchAreas(areaQuery, areaQuery.trim() ? 40 : AREA_PICKER_ALL);
  const needsLocation = messages.some((m) => m.role === "assistant" && m.reply?.needsLocation) && !location;

  // ---- Map + sheet --------------------------------------------------------
  // The newest answer drives the map: its places become pins and, when there
  // is a start and an end, the real road route is drawn between them.
  const latestReply = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i]!;
      if (message.role === "assistant") return message.reply ?? null;
    }
    return null;
  }, [messages]);
  const userPoint: MapPoint | null = location?.source === "gps" && typeof location.latitude === "number" && typeof location.longitude === "number" ? { lat: location.latitude, lng: location.longitude } : null;
  // Auto-pins: the answer's places, plus the picked destination when it has a point.
  const pins = useMemo(() => withGoal(pinsFor(latestReply), goal), [latestReply, goal]);
  const route = useMemo(() => routeFor(pins, userPoint), [pins, userPoint?.lat, userPoint?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const [routeResult, setRouteResult] = useState<RouteResult | null>(null);
  const [layer, setLayer] = useState<MapLayer>(() => useMapAiHistory.getState().mapLayer);
  // The style picked last time comes back once the saved preferences have loaded.
  useEffect(() => { if (history.loaded) setLayer(history.mapLayer); }, [history.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const mapRef = useRef<MapViewHandle>(null);
  // Journey mode: the first place in the latest answer is the destination.
  const destination = pins[0] ? { lat: pins[0].lat, lng: pins[0].lng, name: pins[0].name } : null;
  const journeyPhase = useJourney((s) => s.phase);
  const journeyRoute = useJourney((s) => s.route);
  const journeyDest = useJourney((s) => s.destination);
  const journeyPos = useJourney((s) => s.position);
  const journeyHeading = useJourney((s) => s.heading);
  const journeyOverlay = useMemo(() => journeyPhase === "idle" ? null : {
    line: journeyPhase === "active" || journeyPhase === "arrived" ? journeyRoute?.line ?? null : null,
    destination: journeyDest,
    me: journeyPos ? { ...journeyPos, heading: journeyPhase === "active" ? journeyHeading : null } : null,
    follow: journeyPhase === "active",
  }, [journeyPhase, journeyRoute, journeyDest, journeyPos, journeyHeading]);
  // Leaving Map AI ends a preview; a running journey keeps guiding (with its notification).
  useEffect(() => () => { if (useJourney.getState().phase !== "active") void useJourney.getState().close(); }, []);
  const latestAnswerIndex = messages.map((m) => m.role).lastIndexOf("assistant");

  // While no journey runs, a light watcher keeps the "you" arrow moving with the person
  // (the journey engine owns tracking once a journey starts). The position stays on the
  // phone and feeds this screen only. Re-runs when the source changes, so a first fix
  // (permission granted on open) also starts it.
  const [liveHeading, setLiveHeading] = useState<number | null>(null);
  useEffect(() => {
    if (journeyPhase !== "idle") return undefined;
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;
    void (async () => {
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (!permission.granted || cancelled) return;
        subscription = await Location.watchPositionAsync(
          { accuracy: Location.LocationAccuracy.High, distanceInterval: 5, timeInterval: 4000 },
          (fix) => {
            // A spot the person set by hand on the map is never overwritten.
            if (useMapLocation.getState().location?.pinned) return;
            if (typeof fix.coords.latitude !== "number" || typeof fix.coords.longitude !== "number") return;
            setGps(fix.coords.latitude, fix.coords.longitude);
            const heading = typeof fix.coords.heading === "number" && Number.isFinite(fix.coords.heading) && fix.coords.heading >= 0 ? fix.coords.heading : null;
            setLiveHeading(heading);
          },
        );
      } catch {
        // No location service: the map keeps the last known point.
      }
    })();
    return () => { cancelled = true; void subscription?.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journeyPhase, setGps, location?.source]);

  // An answer that names a place plans the journey at once: the Start button sits on the
  // card without another tap (the journey preview asks for permission itself). Fired once
  // per answer, so stopping a journey or reopening this answer never re-plans it.
  const plannedFor = useRef("");
  useEffect(() => {
    if (journeyPhase !== "idle" || !destination) return;
    const key = `${latestAnswerIndex}:${destination.lat.toFixed(5)}:${destination.lng.toFixed(5)}`;
    if (plannedFor.current === key) return;
    plannedFor.current = key;
    void useJourney.getState().preview(destination);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journeyPhase, destination, latestAnswerIndex]);

  const { height: windowHeight } = useWindowDimensions();
  const [containerHeight, setContainerHeight] = useState(windowHeight);
  const snaps = useMemo(() => {
    const max = Math.max(320, containerHeight - insets.top - spacing.sm);
    return { low: Math.min(max, Math.round(containerHeight * 0.4)), mid: Math.min(max, Math.round(containerHeight * 0.58)), max };
  }, [containerHeight, insets.top]);
  const sheetHeight = useRef(new Animated.Value(Math.round(windowHeight * 0.58))).current;
  const heightNow = useRef(Math.round(windowHeight * 0.58));
  const [restingHeight, setRestingHeight] = useState(Math.round(windowHeight * 0.58));
  useEffect(() => {
    const id = sheetHeight.addListener(({ value }) => { heightNow.current = value; });
    return () => sheetHeight.removeListener(id);
  }, [sheetHeight]);

  const snapTo = useCallback((target: number) => {
    setRestingHeight(target);
    Animated.timing(sheetHeight, { toValue: target, useNativeDriver: false, duration: ENTER_MS, easing: ENTER_EASING }).start();
  }, [sheetHeight]);
  // First question: give the answer room. Keyboard / rotation: stay inside the screen.
  useEffect(() => { if (restingHeight > snaps.max) snapTo(snaps.max); }, [snaps.max, restingHeight, snapTo]);

  const dragStart = useRef(0);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderGrant: () => { dragStart.current = heightNow.current; sheetHeight.stopAnimation(); },
    onPanResponderMove: (_, g) => { sheetHeight.setValue(Math.max(snaps.low * 0.6, Math.min(snaps.max, dragStart.current - g.dy))); },
    onPanResponderRelease: (_, g) => {
      const projected = heightNow.current - g.vy * 160;
      const options = [snaps.low, snaps.mid, snaps.max];
      const target = options.reduce((best, value) => (Math.abs(value - projected) < Math.abs(best - projected) ? value : best), options[0]!);
      haptic.select();
      snapTo(target);
    },
  }), [sheetHeight, snaps, snapTo]);

  const cycleSheet = () => snapTo(restingHeight >= snaps.max - 4 ? snaps.low : restingHeight >= snaps.mid - 4 ? snaps.max : snaps.mid);

  const showPlace = useCallback((place: AssistantPlace) => {
    if (typeof place.latitude === "number" && typeof place.longitude === "number") {
      if (restingHeight > snaps.mid) snapTo(snaps.mid);
      mapRef.current?.focus({ lat: place.latitude, lng: place.longitude });
    } else {
      openPlace(place);
    }
  }, [restingHeight, snaps.mid, snapTo]);

  const savedPlaces = useMapPlaces((s) => s.saved);
  const togglePlace = useMapPlaces((s) => s.toggle);
  useEffect(() => { void useMapPlaces.getState().load(); }, []);

  // Tapping a pin: how far it is, and what to do with it.
  const onPinPress = useCallback(async (name: string) => {
    haptic.select();
    const pin = pins.find((p) => p.name === name);
    if (!pin) { showToast(name, { icon: "location-outline" }); return; }
    const away = userPoint ? `${distanceText(distanceMeters(userPoint, pin))} from you (straight line)` : undefined;
    const saved = savedPlaces.some((p) => p.label.toLowerCase() === name.toLowerCase());
    const choice = await showDialog({
      title: name,
      message: away,
      icon: "location-outline",
      actions: [
        { id: "go", label: "Directions here" },
        { id: "ask", label: "Ask about this place" },
        { id: "save", label: saved ? "Remove from saved places" : "Save this place" },
        { id: "share", label: "Share location" },
        { id: "cancel", label: "Cancel", style: "cancel" },
      ],
    });
    if (choice === "go") {
      useMapLocation.getState().setDestination({ kind: "place", label: name, latitude: pin.lat, longitude: pin.lng });
      useMapPlaces.getState().remember({ label: name, latitude: pin.lat, longitude: pin.lng });
      sendRef.current(`How do I get to ${name}?`);
    } else if (choice === "ask") {
      sendRef.current(`Tell me about ${name}: opening hours, phone number and what it offers.`);
    } else if (choice === "save") {
      const now = togglePlace({ label: name, latitude: pin.lat, longitude: pin.lng });
      haptic.success();
      showToast(now ? "Saved. Find it under “To” any time" : "Removed from saved places", { icon: now ? "star" : "star-outline" });
    } else if (choice === "share") {
      openShare({ title: name, url: pointLink(pin), text: `${name} on the map` });
    }
  }, [pins, userPoint, savedPlaces, togglePlace]);

  // Pressing and holding the map: start here, go here, or share the spot.
  const onMapHold = useCallback(async (point: MapPoint) => {
    haptic.select();
    const choice = await showDialog({
      title: "This spot on the map",
      message: userPoint ? `${distanceText(distanceMeters(userPoint, point))} from you (straight line)` : undefined,
      icon: "pin-outline",
      actions: [
        { id: "start", label: "I'm here (start from this spot)" },
        { id: "go", label: "Go here" },
        { id: "share", label: "Share this spot" },
        { id: "cancel", label: "Cancel", style: "cancel" },
      ],
    });
    if (choice === "start") {
      setPinned(point.lat, point.lng);
      setLocationNote("");
      showToast("Starting point set here", { icon: "location-outline" });
    } else if (choice === "go") {
      useMapLocation.getState().setDestination({ kind: "place", label: "Point on the map", latitude: point.lat, longitude: point.lng });
      showToast("Destination set. Ask anything about getting there", { icon: "flag-outline" });
    } else if (choice === "share") {
      openShare({ title: "A spot in Epe Division", url: pointLink(point), text: "Here on the map" });
    }
  }, [userPoint, setPinned]);

  const shareMyLocation = () => {
    if (!userPoint) { void useMyLocation(); return; }
    haptic.tap();
    openShare({ title: "My location", url: pointLink(userPoint), text: "I'm here" });
  };

  const [townsOpen, setTownsOpen] = useState(false);
  const jumpToTown = (town: (typeof WEATHER_PLACES)[number]) => {
    setTownsOpen(false);
    haptic.select();
    if (restingHeight > snaps.mid) snapTo(snaps.low);
    mapRef.current?.focus({ lat: town.latitude, lng: town.longitude, zoom: 15 });
  };

  // Map options: the style (remembered), jump to a town, share where I am.
  const pickLayer = async () => {
    const choice = await showDialog({
      title: "Map options",
      icon: "layers-outline",
      actions: [
        ...layerOrder.map((id) => ({ id, label: id === layer ? `${layerName[id]} ✓` : layerName[id] })),
        { id: "towns", label: "Jump to a town" },
        { id: "share", label: userPoint ? "Share my location" : "Find and share my location" },
        { id: "cancel", label: "Cancel", style: "cancel" as const },
      ],
    });
    if (choice === "towns") { setTownsOpen(true); return; }
    if (choice === "share") { shareMyLocation(); return; }
    const next = layerOrder.find((id) => id === choice);
    if (!next || next === layer) return;
    haptic.select();
    setLayer(next);
    history.setPref("mapLayer", next);
  };

  // Trip weather: rain soon at the destination town (Open-Meteo, cached like the Weather page).
  const goalTown = useMemo(() => weatherTownFor(WEATHER_PLACES, goal ? { label: goal.label, latitude: goal.latitude, longitude: goal.longitude } : null), [goal]);
  const tripForecast = useQuery({
    queryKey: goalTown ? ["weather", "forecast", goalTown.id, goalTown.latitude.toFixed(2), goalTown.longitude.toFixed(2)] : ["weather", "forecast", "none"],
    queryFn: () => fetchForecast(goalTown!),
    enabled: Boolean(goalTown) && !offline,
    staleTime: 30 * 60_000,
  });
  const weatherLine = goalTown && tripForecast.data ? tripWeatherLine(goalTown.name.replace(/ town$/, ""), tripForecast.data.hours) : null;
  const recent = useMemo(() => recentQuestions(history.conversations, 3), [history.conversations]);

  const layerOrder: MapLayer[] = ["light", "streets", "satellite"];
  const layerName = { light: "Light map", streets: "Street map", satellite: "Satellite" } as const;

  return (
    <View ref={rootRef} style={styles.screen}>
      <StatusBar style="dark" />
      <View style={styles.flex} onLayout={(event) => setContainerHeight(event.nativeEvent.layout.height)}>
        <AskMapView ref={mapRef} pins={pins} user={userPoint} route={journeyPhase === "active" ? null : route} layer={layer} padBottom={restingHeight} onRoute={setRouteResult} onPinPress={(name) => void onPinPress(name)} onSetHere={(point) => void onMapHold(point)} journey={journeyOverlay} live={journeyPhase === "idle" && userPoint ? { lat: userPoint.lat, lng: userPoint.lng, heading: liveHeading } : null} />

        {/* Map controls */}
        <View style={[styles.mapTop, { top: insets.top + spacing.sm }]} pointerEvents="box-none">
          <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Back" style={({ pressed }) => [styles.mapButton, pressed && styles.pressed]}>
            <Ionicons name="arrow-back" size={22} color={colors.heading} />
          </Pressable>
          <View style={styles.tripChips}>
            <Pressable onPress={() => setShowAreaPicker(true)} accessibilityRole="button" accessibilityLabel={location ? `From: ${location.source === "gps" ? "My location" : location.label}. Change` : "Choose where you are"} style={({ pressed }) => [styles.areaChip, pressed && styles.pressed]}>
              <Ionicons name={location?.source === "gps" ? "locate" : "location-outline"} size={15} color={colors.royalSteel} />
              <AppText variant="small" numberOfLines={1} style={styles.areaChipText}>{location ? (location.pinned ? "Point on map" : location.source === "gps" ? "My location" : location.label) : "From: set your area"}</AppText>
              <Ionicons name="chevron-down" size={14} color={colors.inkMuted} />
            </Pressable>
            <Pressable onPress={() => setGoalOpen(true)} accessibilityRole="button" accessibilityLabel={goal ? `To: ${goal.label}. Change` : "Choose where you are going"} style={({ pressed }) => [styles.areaChip, pressed && styles.pressed]}>
              <Ionicons name="flag-outline" size={15} color={goal ? colors.royalSteel : colors.inkMuted} />
              <AppText variant="small" numberOfLines={1} style={[styles.areaChipText, !goal && styles.chipPlaceholder]}>{goal ? goal.label : "To: choose destination"}</AppText>
              {goal ? (
                <Pressable onPress={() => { haptic.select(); setGoal(null); showToast("Destination cleared", { icon: "flag-outline" }); }} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Clear destination ${goal.label}`}>
                  <Ionicons name="close-circle" size={17} color={colors.inkMuted} />
                </Pressable>
              ) : <Ionicons name="chevron-down" size={14} color={colors.inkMuted} />}
            </Pressable>
            {weatherLine ? (
              <View style={styles.weatherChip} accessibilityLiveRegion="polite">
                <Ionicons name={/^Rain likely/.test(weatherLine) ? "rainy-outline" : "partly-sunny-outline"} size={14} color={colors.royalSteel} />
                <AppText variant="caption" numberOfLines={2} style={styles.weatherText}>{weatherLine}</AppText>
              </View>
            ) : null}
          </View>
          <View style={styles.flex} />
          <Pressable
            onPress={() => void pickLayer()}
            accessibilityRole="button"
            accessibilityLabel={`Map options. Style: ${layerName[layer]}`}
            style={({ pressed }) => [styles.mapButton, pressed && styles.pressed]}
          >
            <Ionicons name="layers-outline" size={22} color={colors.heading} />
          </Pressable>
        </View>
        <Animated.View style={[styles.mapSide, { bottom: Animated.add(Animated.add(sheetHeight, keyboard.inset), spacing.md) }]} pointerEvents="box-none">
          {pins.length ? (
            <Pressable onPress={() => mapRef.current?.fit()} accessibilityRole="button" accessibilityLabel="Show all places" style={({ pressed }) => [styles.mapButton, pressed && styles.pressed]}>
              <Ionicons name="scan-outline" size={21} color={colors.heading} />
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => {
              if (userPoint) mapRef.current?.focus(userPoint);
              else void useMyLocation();
            }}
            disabled={locating}
            accessibilityRole="button"
            accessibilityLabel={userPoint ? "Show my location" : "Use my location"}
            style={({ pressed }) => [styles.mapButton, styles.locateButton, pressed && styles.pressed]}
          >
            {locating ? <ActivityIndicator size="small" color={colors.royalSteel} /> : <Ionicons name={userPoint ? "locate" : "locate-outline"} size={22} color={colors.royalSteel} />}
          </Pressable>
        </Animated.View>

        <JourneyBanner top={insets.top + spacing.sm + 92} />
        <JourneyCard destination={destination} bottom={restingHeight + spacing.md} onStarted={() => snapTo(snaps.low)} />

        {/* The answer sheet */}
        <Animated.View style={[styles.sheet, { height: sheetHeight, maxHeight: Math.max(MIN_SHEET_WITH_KEYBOARD, snaps.max - keyboardHeight), bottom: keyboard.inset }]}>
          <View {...pan.panHandlers}>
            <Pressable onPress={cycleSheet} accessibilityRole="adjustable" accessibilityLabel="Resize answer panel" accessibilityHint="Drag up or down, or tap to change the size" style={styles.handleArea}>
              <View style={styles.handle} />
            </Pressable>
            <View style={styles.sheetHead}>
              <Ionicons name="sparkles" size={22} color={colors.royalSteel} />
              <AppText variant="headline" style={styles.sheetTitle}>Map AI</AppText>
              <View style={styles.flex} />
              <Pressable onPress={() => setHistoryOpen(true)} accessibilityRole="button" accessibilityLabel="Past conversations" style={({ pressed }) => [styles.headButton, pressed && styles.pressed]}>
                <Ionicons name="time-outline" size={20} color={ask.text} />
              </Pressable>
              <Pressable onPress={newChat} disabled={!messages.length} accessibilityRole="button" accessibilityLabel="New conversation" style={({ pressed }) => [styles.headButton, !messages.length && styles.dim, pressed && styles.pressed]}>
                <Ionicons name="create-outline" size={20} color={ask.text} />
              </Pressable>
              <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Close Map AI" style={({ pressed }) => [styles.headButton, pressed && styles.pressed]}>
                <Ionicons name="close" size={21} color={ask.text} />
              </Pressable>
            </View>
          </View>

          <ScrollView ref={scrollRef} style={styles.flex} contentContainerStyle={styles.thread} keyboardShouldPersistTaps="handled">
            {messages.length === 0 ? (
              <View style={styles.intro}>
                <AppText variant="title" style={styles.introTitle}>Where do you want to go?</AppText>
                <AppText variant="small" style={styles.introText}>
                  Routes, fares, opening hours and places anywhere in Epe Division, shown on the map. English, Yorùbá and Pidgin all work.
                </AppText>
                <View style={styles.categories} accessibilityLabel="Find the nearest">
                  {QUICK_CATEGORIES.map((c) => (
                    <Pressable key={c.key} onPress={() => void send(c.question)} accessibilityRole="button" accessibilityLabel={`Nearest ${c.label.toLowerCase()}`} style={({ pressed }) => [styles.category, pressed && styles.pressed]}>
                      <Ionicons name={c.icon as keyof typeof Ionicons.glyphMap} size={16} color={ask.accent} />
                      <AppText variant="small" style={styles.lightText}>{c.label}</AppText>
                    </Pressable>
                  ))}
                </View>
                {recent.length ? <AppText variant="label" style={styles.introLabel}>Asked recently</AppText> : null}
                {recent.map((question) => (
                  <Pressable key={`recent-${question}`} onPress={() => void send(question)} accessibilityRole="button" accessibilityLabel={`Ask again: ${question}`} style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}>
                    <Ionicons name="time-outline" size={20} color={ask.accent} />
                    <AppText variant="body" style={[styles.flex, styles.lightText]} numberOfLines={2}>{question}</AppText>
                    <Ionicons name="arrow-up-outline" size={16} color={ask.muted} style={styles.diagonal} />
                  </Pressable>
                ))}
                {recent.length ? <AppText variant="label" style={styles.introLabel}>Try asking</AppText> : null}
                {SUGGESTIONS.map((suggestion) => (
                  <Pressable key={suggestion} onPress={() => void send(suggestion)} accessibilityRole="button" style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}>
                    <Ionicons name="navigate-circle-outline" size={20} color={ask.accent} />
                    <AppText variant="body" style={[styles.flex, styles.lightText]}>{suggestion}</AppText>
                    <Ionicons name="arrow-up-outline" size={16} color={ask.muted} style={styles.diagonal} />
                  </Pressable>
                ))}
              </View>
            ) : null}

            {messages.map((message, index) =>
              message.role === "user" ? (
                <View key={index} style={styles.userBubble}>
                  <AppText variant="body" style={styles.lightText}>{message.text}</AppText>
                </View>
              ) : (
                <View key={index} style={styles.answerBlock}>
                  <AskAnswer
                    reply={message.reply ?? null}
                    text={message.text}
                    route={index === latestAnswerIndex ? route : null}
                    routeResult={index === latestAnswerIndex ? routeResult : null}
                    onPlace={showPlace}
                    onFollowUp={(q) => void send(q)}
                  />
                  <View style={styles.answerActions}>
                    {message.reply?.cached ? (
                      <View style={styles.instant} accessibilityLabel="Instant answer from recent questions">
                        <Ionicons name="flash" size={11} color={colors.successSoft} />
                        <AppText variant="caption" style={styles.instantText}>Instant</AppText>
                      </View>
                    ) : null}
                    <View style={styles.flex} />
                    <Pressable onPress={() => toggleSpeak(index, message)} hitSlop={8} accessibilityRole="button" accessibilityLabel={speakingIndex === index ? "Stop reading" : "Read answer aloud"} style={styles.answerAction}>
                      <Ionicons name={speakingIndex === index ? "stop-circle-outline" : "volume-high-outline"} size={18} color={ask.muted} />
                    </Pressable>
                    <Pressable onPress={() => void Clipboard.setStringAsync(plainAnswer(message)).then(() => showToast("Answer copied", { icon: "copy-outline" }))} hitSlop={8} accessibilityRole="button" accessibilityLabel="Copy answer" style={styles.answerAction}>
                      <Ionicons name="copy-outline" size={17} color={ask.muted} />
                    </Pressable>
                    <Pressable onPress={() => openShare({ title: "Map AI · EPE LAWA", url: siteLink("/map"), text: plainAnswer(message) })} hitSlop={8} accessibilityRole="button" accessibilityLabel="Share answer" style={styles.answerAction}>
                      <Ionicons name="share-social-outline" size={17} color={ask.muted} />
                    </Pressable>
                    <Pressable onPress={() => void reportAnswer(index, message)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Report answer" style={styles.answerAction}>
                      <Ionicons name="flag-outline" size={17} color={ask.muted} />
                    </Pressable>
                    {index === messages.length - 1 && !streaming ? (
                      <Pressable onPress={retry} hitSlop={8} accessibilityRole="button" accessibilityLabel="Ask again" style={styles.answerAction}>
                        <Ionicons name="refresh" size={17} color={ask.muted} />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              ),
            )}

            {streaming ? (
              <View style={styles.answerBlock} accessibilityLiveRegion="polite">
                {streamText ? (
                  <AppText variant="body" style={styles.streamText}>{streamText}</AppText>
                ) : (
                  <View style={styles.statusRow}>
                    <ActivityIndicator size="small" color={ask.accent} />
                    <RotatingStatus live={statusLine} style={styles.mutedText} />
                  </View>
                )}
              </View>
            ) : null}

            {waiting ? (
              <View style={styles.notice} accessibilityLiveRegion="polite">
                <View style={styles.noticeHead}>
                  <Ionicons name="cloud-offline-outline" size={18} color={ask.accent} />
                  <AppText variant="small" style={[styles.flex, styles.lightText]}>You are offline. I will ask “{waiting.question}” as soon as you are back online.</AppText>
                  <Pressable onPress={() => setWaiting(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancel this question">
                    <AppText variant="small" style={styles.link}>Cancel</AppText>
                  </Pressable>
                </View>
                {waitingSaved.length ? (
                  <>
                    <AppText variant="small" style={styles.mutedText}>Meanwhile, from answers saved on this phone:</AppText>
                    {waitingSaved.map((item) => (
                      <View key={`${item.conversationId}-${item.question}`} style={styles.savedAnswer}>
                        <AppText variant="small" style={[styles.lightText, styles.bold]}>You asked: {item.question}</AppText>
                        <AppText variant="small" style={styles.mutedText} numberOfLines={8}>{plainAnswer(item.answer)}</AppText>
                        <AppText variant="caption" style={styles.mutedText}>Saved {relativeTime(new Date(item.updatedAt).toISOString())} · may be out of date</AppText>
                      </View>
                    ))}
                  </>
                ) : (
                  <AppText variant="small" style={styles.mutedText}>Nothing saved on this phone matches this question yet.</AppText>
                )}
              </View>
            ) : null}

            {error ? (
              <View style={styles.errorBox} accessibilityLiveRegion="polite">
                <Ionicons name="alert-circle-outline" size={18} color={colors.dangerSoft} />
                <AppText variant="small" style={[styles.flex, styles.errorText]}>{error}</AppText>
                {lastQuestion && !streaming ? (
                  <Pressable onPress={retry} hitSlop={8} accessibilityRole="button" accessibilityLabel="Try again">
                    <AppText variant="small" style={styles.link}>Try again</AppText>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {needsLocation ? (
              <Pressable onPress={() => void useMyLocation()} style={styles.notice} accessibilityRole="button">
                <View style={styles.noticeHead}>
                  <Ionicons name="locate" size={18} color={ask.accent} />
                  <AppText variant="small" style={[styles.flex, styles.link]}>Share your approximate location for nearby answers</AppText>
                </View>
              </Pressable>
            ) : null}
            {locationNote ? <AppText variant="caption" style={styles.mutedText}>{locationNote}</AppText> : null}
          </ScrollView>

          <View style={[styles.composer, { paddingBottom: (keyboard.open ? 0 : insets.bottom) + spacing.sm }]}>
            {voice.error ? <AppText variant="caption" style={styles.mutedText} onPress={voice.clearError}>{voice.error}</AppText> : null}
            {voice.state === "listening" ? (
              <View style={styles.listening} accessibilityLiveRegion="polite">
                <View style={styles.recDot} />
                <AppText variant="caption" style={styles.listeningText}>Listening… speak your question, it sends when you stop</AppText>
              </View>
            ) : null}
            <View style={styles.inputPill}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder="Ask a question"
                placeholderTextColor={ask.muted}
                multiline
                maxLength={500}
                style={styles.input}
                accessibilityLabel="Question for Map AI"
                onFocus={() => { if (restingHeight < snaps.mid) snapTo(snaps.mid); }}
                onSubmitEditing={() => void send(draft)}
                blurOnSubmit
                returnKeyType="send"
              />
              {streaming ? (
                <Pressable onPress={stop} accessibilityRole="button" accessibilityLabel="Stop answer" style={[styles.inputButton, styles.stop]}>
                  <Ionicons name="stop" size={16} color={colors.white} />
                </Pressable>
              ) : voice.state === "listening" ? (
                <Pressable onPress={voice.stop} accessibilityRole="button" accessibilityLabel="Stop listening" style={[styles.inputButton, styles.stop]}>
                  <Ionicons name="mic" size={20} color={colors.white} />
                </Pressable>
              ) : draft.trim() ? (
                <Pressable onPress={() => void send(draft)} accessibilityRole="button" accessibilityLabel="Send question" style={[styles.inputButton, styles.sendOn]}>
                  <Ionicons name="arrow-up" size={20} color={colors.midnight} />
                </Pressable>
              ) : (
                <Pressable onPress={() => { haptic.tap(); void voice.start(); }} accessibilityRole="button" accessibilityLabel="Ask with your voice" style={styles.inputButton}>
                  <Ionicons name="mic" size={22} color={ask.text} />
                </Pressable>
              )}
            </View>
          </View>
        </Animated.View>
      </View>

      <Sheet visible={showAreaPicker} onClose={() => setShowAreaPicker(false)} title="Choose your area" subtitle="Answers will be tailored to this area. Nothing is saved.">
        <View style={styles.sheetBody}>
          <Pressable
            onPress={() => { setShowAreaPicker(false); void useMyLocation(); }}
            accessibilityRole="button"
            style={styles.area}
          >
            <Ionicons name="locate" size={18} color={colors.royalSteel} />
            <View style={styles.flex}>
              <AppText variant="body">Use my location</AppText>
              <AppText variant="caption">GPS, Wi-Fi and mobile signal (about 10 m), only for your questions</AppText>
            </View>
          </Pressable>
          <Pressable
            onPress={() => {
              const next = !history.autoLocation;
              haptic.select();
              history.setPref("autoLocation", next);
              if (next && !location) void useMyLocation();
            }}
            accessibilityRole="switch"
            accessibilityState={{ checked: history.autoLocation }}
            style={styles.area}
          >
            <Ionicons name="flash-outline" size={18} color={colors.royalSteel} />
            <AppText variant="body" style={styles.flex}>Find my location automatically</AppText>
            <Ionicons name={history.autoLocation ? "toggle" : "toggle-outline"} size={30} color={history.autoLocation ? colors.royalSteel : colors.silver} />
          </Pressable>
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
      <Sheet visible={townsOpen} onClose={() => setTownsOpen(false)} title="Jump to a town" subtitle="Moves the map there. Your starting point stays the same.">
        <ScrollView style={styles.areaList}>
          {WEATHER_PLACES.map((town) => (
            <Pressable key={town.id} onPress={() => jumpToTown(town)} accessibilityRole="button" style={styles.area}>
              <Ionicons name="business-outline" size={18} color={colors.royalSteel} />
              <View style={styles.flex}>
                <AppText variant="body">{town.name}</AppText>
                {town.area ? <AppText variant="caption">{town.area}</AppText> : null}
              </View>
              {userPoint ? <AppText variant="caption">{distanceText(distanceMeters(userPoint, { lat: town.latitude, lng: town.longitude }))}</AppText> : null}
            </Pressable>
          ))}
        </ScrollView>
      </Sheet>
      <DestinationPicker
        visible={goalOpen}
        onClose={() => setGoalOpen(false)}
        pins={pins}
        current={goal}
        onPick={(next) => {
          setGoal(next);
          setGoalOpen(false);
          if (!next) { showToast("Destination cleared", { icon: "flag-outline" }); return; }
          // Picking where to go is the question: ask the way there straight away.
          if (!streaming) setTimeout(() => sendRef.current(`How do I get to ${next.label}?`), 0);
        }}
      />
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
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ask.sheet },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  dim: { opacity: 0.4 },
  pressed: { opacity: 0.8 },
  diagonal: { transform: [{ rotate: "45deg" }] },
  lightText: { color: ask.text },
  mutedText: { color: ask.muted },
  link: { color: ask.accent, fontWeight: "700" },
  // map controls
  mapTop: { position: "absolute", left: spacing.md, right: spacing.md, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  mapSide: { position: "absolute", right: spacing.md, gap: spacing.sm, alignItems: "flex-end" },
  // White map controls on the always-light map.
  mapButton: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, ...shadow.raised },
  locateButton: { width: 56, height: 56, borderRadius: 18 },
  tripChips: { flexShrink: 1, maxWidth: "62%", gap: 6, alignItems: "flex-start" },
  chipPlaceholder: { color: colors.inkMuted },
  areaChip: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%", height: 40, paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, ...shadow.card },
  areaChipText: { color: colors.heading, fontWeight: "600", flexShrink: 1 },
  // sheet
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: ask.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden", ...shadow.raised },
  handleArea: { alignItems: "center", paddingTop: spacing.sm, paddingBottom: spacing.xs },
  handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: "rgba(166,178,197,0.5)" },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  sheetTitle: { color: ask.text },
  headButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: ask.card, alignItems: "center", justifyContent: "center" },
  thread: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.lg, gap: spacing.lg },
  intro: { gap: spacing.sm },
  introLabel: { color: ask.muted, marginTop: spacing.sm },
  categories: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.xs },
  category: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: ask.card },
  weatherChip: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%", paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, ...shadow.card },
  weatherText: { color: colors.heading, flexShrink: 1 },
  introTitle: { color: ask.text },
  introText: { color: ask.muted, marginBottom: spacing.xs },
  suggestion: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: ask.card, borderRadius: radius.lg, padding: spacing.md },
  userBubble: { alignSelf: "flex-end", maxWidth: "88%", backgroundColor: ask.raised, borderRadius: 22, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  answerBlock: { gap: spacing.sm },
  streamText: { color: ask.text, lineHeight: 24 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  answerActions: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  answerAction: { minWidth: 30, minHeight: 30, alignItems: "center", justifyContent: "center" },
  instant: { flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: "rgba(38,97,74,0.45)", paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  instantText: { color: colors.successSoft, fontWeight: "800", fontSize: 10 },
  notice: { gap: spacing.sm, backgroundColor: ask.card, borderRadius: radius.md, padding: spacing.md },
  noticeHead: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  savedAnswer: { gap: 4, backgroundColor: ask.raised, borderRadius: radius.sm, padding: spacing.sm },
  errorBox: { flexDirection: "row", gap: spacing.sm, backgroundColor: "rgba(167,53,69,0.28)", borderRadius: radius.md, padding: spacing.md },
  errorText: { color: colors.dangerSoft },
  composer: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs, backgroundColor: ask.sheet, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: ask.line },
  inputPill: { flexDirection: "row", alignItems: "flex-end", backgroundColor: ask.card, borderRadius: 28, paddingLeft: spacing.lg, paddingRight: 6, minHeight: 56 },
  input: { flex: 1, maxHeight: 120, paddingTop: 16, paddingBottom: 16, fontSize: 16, color: ask.text },
  inputButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  sendOn: { backgroundColor: ask.accent },
  stop: { backgroundColor: colors.dangerFill },
  listening: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  listeningText: { color: colors.dangerSoft, fontWeight: "700" },
  recDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live },
  // light modal sheets (history, area picker)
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

/** The picked destination joins the pins when it has a point and no answer pin sits on it already. */
function withGoal(pins: MapPin[], goal: { label: string; latitude?: number; longitude?: number } | null): MapPin[] {
  if (!goal || typeof goal.latitude !== "number" || typeof goal.longitude !== "number") return pins;
  const lat = goal.latitude, lng = goal.longitude;
  if (pins.some((pin) => Math.abs(pin.lat - lat) < 0.0005 && Math.abs(pin.lng - lng) < 0.0005)) return pins;
  return [...pins, { name: goal.label, lat, lng, verified: false }];
}
