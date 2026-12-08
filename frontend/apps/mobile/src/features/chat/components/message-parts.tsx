import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Animated, Easing, Linking, Modal, Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import * as Sharing from "expo-sharing";
import { useRouter, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "../../../components/ui/text";
import { showToast } from "../../../components/ui/dialog";
import { colors, radius, spacing } from "../../../theme";
import { resolveDeepLink } from "../../../lib/deep-links";
import { errorMessage } from "../../../lib/errors";
import { cachedMediaUri, cancelDownload, downloadProgress, localMediaUri, signedMediaUrl, subscribeDownloads } from "../media";
import { useAutoDownloadMedia } from "../../library/prefs";
import { readJson, writeJson } from "../../../lib/storage";
import { segments } from "../format";
import { ENTER_MS, prefersReducedMotion } from "../../../lib/motion";
import type { ChatContent, MediaRef } from "../api";

function useMediaUri(media: MediaRef | undefined, eager: boolean): { uri: string | null; failed: boolean; load: () => Promise<string | null> } {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const load = async () => {
    if (!media) return null;
    if (uri) return uri;
    try {
      const next = await signedMediaUrl(media);
      setUri(next);
      return next;
    } catch (error) {
      // Cancelled by the member: back to "tap to download", not "Not available".
      if ((error as { code?: string })?.code !== "cancelled") setFailed(true);
      return null;
    }
  };
  useEffect(() => {
    if (eager && media) void load();
  }, [media?.key, eager]); // eslint-disable-line react-hooks/exhaustive-deps
  return { uri, failed, load };
}

export function RichText({ text, own, onMention }: { text: string; own: boolean; onMention?: (handle: string) => void }) {
  const router = useRouter();
  return (
    <AppText variant="body" tone={own ? "inverse" : "default"} selectable>
      {segments(text).map((part, index) => {
        if (part.type === "text") return part.value;
        const linkStyle = [styles.link, own && styles.linkOwn];
        // @all / @everyone: highlighted like a mention, but it's the whole chat, not a profile.
        if (part.type === "everyone") return <AppText key={index} variant="body" style={[styles.everyone, own && styles.linkOwn]} accessibilityLabel="Mention of everyone in this chat">{part.value}</AppText>;
        // Phone numbers and e-mail addresses open the dialler / mail app.
        if (part.type === "phone") return <AppText key={index} variant="body" style={linkStyle} onPress={() => void Linking.openURL(`tel:${part.value.replace(/[\s-]/g, "")}`).catch(() => showToast("Calls aren't available on this phone."))} accessibilityRole="link" accessibilityHint="Calls this number">{part.value}</AppText>;
        if (part.type === "email") return <AppText key={index} variant="body" style={linkStyle} onPress={() => void Linking.openURL(`mailto:${part.value}`).catch(() => showToast("No mail app is set up on this phone."))} accessibilityRole="link" accessibilityHint="Writes an e-mail">{part.value}</AppText>;
        if (part.type === "mention") {
          return <AppText key={index} variant="body" style={linkStyle} onPress={() => (onMention ? onMention(part.value.slice(1)) : router.push(`/member/${part.value.slice(1).toLowerCase()}` as Href))}>{part.value}</AppText>;
        }
        return <AppText key={index} variant="body" style={linkStyle} onPress={() => openLink(router, part.value)}>{part.value}</AppText>;
      })}
    </AppText>
  );
}

/**
 * A message that is just one to three emoji: big and without a bubble. New
 * ones pop in (ease-out, no bounce); a single emoji then breathes gently a few
 * times, and a tap plays it again. "Reduce motion" keeps it still.
 */
export function BigEmoji({ text, count, fresh }: { text: string; count: number; fresh: boolean }) {
  const scale = useRef(new Animated.Value(fresh && !prefersReducedMotion() ? 0.4 : 1)).current;
  const play = (intro: boolean) => {
    if (prefersReducedMotion()) return;
    const pulse = Animated.sequence([
      Animated.timing(scale, { toValue: 1.12, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    const steps: Animated.CompositeAnimation[] = [];
    if (intro) steps.push(Animated.timing(scale, { toValue: 1, duration: ENTER_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }));
    if (count === 1) steps.push(Animated.loop(pulse, { iterations: intro ? 3 : 1 }));
    else if (!intro) steps.push(pulse);
    if (steps.length) Animated.sequence(steps).start();
  };
  useEffect(() => {
    if (fresh) play(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const size = count === 1 ? 64 : count === 2 ? 48 : 40;
  return (
    <Pressable onPress={() => play(false)} accessibilityRole="text" accessibilityLabel={text}>
      <Animated.Text style={[styles.bigEmoji, { fontSize: size, lineHeight: Math.round(size * 1.2), transform: [{ scale }] }]} allowFontScaling={false}>
        {text.trim()}
      </Animated.Text>
    </Pressable>
  );
}

export function openLink(router: ReturnType<typeof useRouter>, url: string): void {
  const route = resolveDeepLink(url);
  if (route) router.push(route as Href);
  else void Linking.openURL(url).catch(() => showToast("That link couldn't be opened."));
}

export function ImagePart({ media, onOpen }: { media: MediaRef; onOpen: (uri: string) => void }) {
  // "Download media on mobile data: Wi-Fi only" — on mobile data a photo waits for a tap (unless it's already on the phone).
  const auto = useAutoDownloadMedia() || Boolean(cachedMediaUri(media));
  const [asked, setAsked] = useState(false);
  const { uri, failed, load } = useMediaUri(media, auto || asked);
  const ratio = media.w && media.h ? Math.max(0.5, Math.min(1.8, media.w / media.h)) : 1;
  const waiting = !uri && !failed && !auto && !asked;
  return (
    <Pressable
      onPress={() => { if (uri) onOpen(uri); else if (waiting) { setAsked(true); void load(); } }}
      accessibilityRole="imagebutton"
      accessibilityLabel={waiting ? `Photo${media.size ? `, ${formatSize(media.size)}` : ""}. Tap to download` : "Photo. Tap to view"}
      style={[styles.media, { aspectRatio: ratio }]}
    >
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} accessibilityIgnoresInvertColors /> : null}
      {waiting ? (
        <View style={styles.downloadHint}>
          <Ionicons name="download-outline" size={26} color={colors.white} />
          {media.size ? <AppText variant="caption" tone="inverse">{formatSize(media.size)}</AppText> : null}
        </View>
      ) : null}
      {!uri && !failed && !waiting ? <ActivityIndicator color={colors.white} /> : null}
      {failed ? <MediaFailed /> : null}
    </Pressable>
  );
}


/** Live download progress (0–1) for an attachment, or null when it isn't downloading. */
function useDownload(key: string): number | null {
  return useSyncExternalStore(subscribeDownloads, () => downloadProgress(key));
}

/** "Downloading 42%" with a cancel button, over a photo/video or inside a document row. */
function DownloadBadge({ mediaKey, progress, dark = true }: { mediaKey: string; progress: number; dark?: boolean }) {
  return (
    <View style={[styles.downloadBadge, !dark && styles.downloadBadgeLight]}>
      <AppText variant="caption" tone={dark ? "inverse" : "default"} style={styles.bold}>{Math.round(progress * 100)}%</AppText>
      <Pressable onPress={() => cancelDownload(mediaKey)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Cancel download" style={styles.downloadCancel}>
        <Ionicons name="close" size={16} color={dark ? colors.white : colors.ink} />
      </Pressable>
    </View>
  );
}

export function VideoPart({ media, onOpen }: { media: MediaRef; onOpen: (uri: string) => void }) {
  const { failed, load } = useMediaUri(media, false);
  const [busy, setBusy] = useState(false);
  const progress = useDownload(media.key);
  const ratio = media.w && media.h ? Math.max(0.5, Math.min(1.8, media.w / media.h)) : 16 / 9;
  return (
    <Pressable
      onPress={async () => { setBusy(true); const uri = await load(); setBusy(false); if (uri) onOpen(uri); }}
      accessibilityRole="button" accessibilityLabel={`Video${media.duration ? `, ${Math.round(media.duration)} seconds` : ""}. Tap to play`}
      style={[styles.media, styles.video, { aspectRatio: ratio }]}
    >
      {busy && progress !== null ? <DownloadBadge mediaKey={media.key} progress={progress} /> : busy ? <ActivityIndicator color={colors.white} /> : failed ? <MediaFailed /> : <Ionicons name="play-circle" size={52} color={colors.white} />}
      {media.duration ? <AppText variant="caption" tone="inverse" style={styles.duration}>{formatDuration(media.duration)}</AppText> : null}
    </Pressable>
  );
}

function MediaFailed() {
  return (
    <View style={styles.failed}>
      <Ionicons name="alert-circle-outline" size={22} color={colors.white} />
      <AppText variant="caption" tone="inverse">Not available</AppText>
    </View>
  );
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const SPEEDS = [1, 1.5, 2] as const;
type Speed = (typeof SPEEDS)[number];

/**
 * Voice notes play one at a time (starting one pauses any other), stop by
 * themselves at the end, and the next voice note in the chat starts on its own
 * (like WhatsApp). The chosen speed is remembered on this phone.
 */
type VoiceEntry = { key: string; at: string; play: () => void; pause: () => void };
const voiceEntries = new Map<string, VoiceEntry>();
let voiceNow: string | null = null;
let savedSpeed: Speed = 1;
let speedLoaded = false;
const SPEED_FILE = "voice-speed";

function voiceStarted(key: string): void {
  if (voiceNow && voiceNow !== key) voiceEntries.get(voiceNow)?.pause();
  voiceNow = key;
}

/** The voice note right after this one (by time), if it is on screen. */
export function nextVoiceAfter(at: string, keys: { key: string; at: string }[]): string | null {
  const later = keys.filter((entry) => entry.at > at).sort((a, b) => (a.at < b.at ? -1 : 1));
  return later[0]?.key ?? null;
}

function voiceFinished(key: string): void {
  const entry = voiceEntries.get(key);
  if (voiceNow === key) voiceNow = null;
  if (!entry) return;
  const next = nextVoiceAfter(entry.at, [...voiceEntries.values()]);
  if (next) voiceEntries.get(next)?.play();
}

export function VoicePart({ media, own, at = "" }: { media: MediaRef; own: boolean; at?: string }) {
  // Wide enough for the waveform on most phones, never wider than a 320 dp screen allows.
  const { width: screenWidth } = useWindowDimensions();
  const rowWidth = Math.round(Math.min(280, Math.max(200, screenWidth * 0.6)));
  const player = useRef<AudioPlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [speed, setSpeed] = useState<Speed>(savedSpeed);
  const waveWidth = useRef(0);
  const playingRef = useRef(false);
  const key = `${media.key}:${at}`;

  useEffect(() => {
    if (speedLoaded) return;
    speedLoaded = true;
    void readJson<number>(SPEED_FILE, 1).then((value) => {
      if (value === 1 || value === 1.5 || value === 2) { savedSpeed = value; setSpeed(value); }
    });
  }, []);

  const stop = (rewind: boolean) => {
    playingRef.current = false;
    setPlaying(false);
    if (rewind) { setProgress(0); setElapsed(0); }
    const current = player.current;
    if (!current) return;
    try { current.pause(); } catch { /* already stopped */ }
    if (rewind) void current.seekTo(0).catch(() => undefined);
  };

  const ensurePlayer = async (): Promise<AudioPlayer> => {
    if (player.current) return player.current;
    setBusy(true);
    try {
      const uri = await localMediaUri(media);
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => undefined);
      const next = createAudioPlayer({ uri }, { updateInterval: 200 });
      next.addListener("playbackStatusUpdate", (status) => {
        const duration = status.duration || media.duration || 0;
        const time = status.currentTime || 0;
        setProgress(duration ? Math.min(1, time / duration) : 0);
        setElapsed(time);
        // The end: stop for real (pause the player too) and hand over to the next voice note.
        const ended = status.didJustFinish || (duration > 0 && time >= duration - 0.05 && playingRef.current && !status.playing);
        if (ended && playingRef.current) {
          stop(true);
          voiceFinished(key);
        }
      });
      next.setPlaybackRate(speed);
      player.current = next;
      return next;
    } finally {
      setBusy(false);
    }
  };

  const play = async () => {
    try {
      const current = await ensurePlayer();
      voiceStarted(key);
      current.setPlaybackRate(speed);
      current.play();
      playingRef.current = true;
      setPlaying(true);
    } catch (error) {
      showToast(errorMessage(error));
    }
  };

  const playRef = useRef(play);
  playRef.current = play;
  useEffect(() => {
    voiceEntries.set(key, { key, at, play: () => void playRef.current(), pause: () => stop(false) });
    return () => {
      voiceEntries.delete(key);
      if (voiceNow === key) voiceNow = null;
      player.current?.remove();
      player.current = null;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    if (playing) stop(false);
    else void play();
  };

  // Tap anywhere on the waveform to jump there.
  const seek = async (x: number) => {
    const duration = media.duration || player.current?.duration || 0;
    if (!waveWidth.current || !duration) return;
    const fraction = Math.max(0, Math.min(1, x / waveWidth.current));
    try {
      const current = await ensurePlayer();
      await current.seekTo(fraction * duration);
      setProgress(fraction);
      setElapsed(fraction * duration);
      if (!playing) void play();
    } catch {
      // The file isn't ready yet: the tap does nothing.
    }
  };

  const bars = (media.waveform?.length ? media.waveform : Array.from({ length: 28 }, (_, i) => 0.3 + 0.5 * Math.abs(Math.sin(i * 1.7)))).slice(0, 40);
  const tint = own ? colors.white : colors.accentFill;
  const total = media.duration ?? 0;
  return (
    <View style={[styles.voice, { width: rowWidth }]}>
      <Pressable onPress={toggle} style={[styles.voiceButton, own && styles.voiceButtonOwn]} accessibilityRole="button" accessibilityLabel={playing ? "Pause voice message" : "Play voice message"}>
        {busy ? <ActivityIndicator color={own ? colors.accentFill : colors.white} /> : <Ionicons name={playing ? "pause" : "play"} size={20} color={own ? colors.accentFill : colors.white} />}
      </Pressable>
      <View style={styles.voiceMiddle}>
        <Pressable
          onPress={(event) => void seek(event.nativeEvent.locationX)}
          onLayout={(event) => { waveWidth.current = event.nativeEvent.layout.width; }}
          style={styles.wave}
          accessibilityRole="adjustable"
          accessibilityLabel="Voice message position"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(event) => {
            const step = event.nativeEvent.actionName === "increment" ? 0.1 : -0.1;
            void seek(Math.max(0, Math.min(1, progress + step)) * waveWidth.current);
          }}
        >
          {bars.map((value, index) => (
            <View key={index} style={[styles.bar, { height: 4 + Math.max(0, Math.min(1, value)) * 22, backgroundColor: tint, opacity: index / bars.length <= progress ? 1 : 0.4 }]} />
          ))}
        </Pressable>
        {total || elapsed ? (
          <AppText variant="caption" tone={own ? "inverseMuted" : "muted"}>
            {playing || elapsed > 0 ? `${formatDuration(elapsed)} / ${formatDuration(total)}` : formatDuration(total)}
          </AppText>
        ) : null}
      </View>
      <Pressable
        onPress={() => {
          const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
          setSpeed(next);
          savedSpeed = next;
          void writeJson(SPEED_FILE, next);
          player.current?.setPlaybackRate(next);
        }}
        style={[styles.speed, own && styles.speedOwn]}
        accessibilityRole="button"
        accessibilityLabel={`Playback speed ${speed} times. Tap to change`}
        hitSlop={6}
      >
        <AppText variant="label" style={[styles.speedText, own && styles.speedTextOwn]}>{speed}×</AppText>
      </Pressable>
    </View>
  );
}

export function DocumentPart({ media, own }: { media: MediaRef; own: boolean }) {
  const [busy, setBusy] = useState(false);
  const progress = useDownload(media.key);
  const open = async () => {
    setBusy(true);
    try {
      const uri = await localMediaUri(media);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: media.mime, dialogTitle: media.name ?? "Open document" });
      else await Linking.openURL(uri);
    } catch (error) {
      if ((error as { code?: string })?.code !== "cancelled") showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Pressable onPress={() => void open()} style={[styles.doc, own && styles.docOwn]} accessibilityRole="button" accessibilityLabel={`Document ${media.name ?? ""}. Tap to open`}>
      <View style={styles.docIcon}>{busy ? <ActivityIndicator color={colors.royalSteel} /> : <Ionicons name="document-text" size={24} color={colors.royalSteel} />}</View>
      <View style={styles.flex}>
        <AppText variant="small" tone={own ? "inverse" : "default"} numberOfLines={2} style={styles.bold}>{media.name ?? "Document"}</AppText>
        {busy && progress !== null ? <DownloadBadge mediaKey={media.key} progress={progress} dark={own} /> : null}
        <AppText variant="caption" tone={own ? "inverseMuted" : "muted"}>{formatSize(media.size)}{media.mime ? ` · ${(media.name?.split(".").pop() ?? "").toUpperCase()}` : ""}</AppText>
      </View>
    </Pressable>
  );
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export function LocationPart({ location, own }: { location: NonNullable<ChatContent["location"]>; own: boolean }) {
  const open = () => {
    const label = encodeURIComponent(location.label ?? "Shared location");
    const url = Platform.OS === "ios" ? `http://maps.apple.com/?ll=${location.lat},${location.lng}&q=${label}` : `geo:${location.lat},${location.lng}?q=${location.lat},${location.lng}(${label})`;
    void Linking.openURL(url).catch(() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`));
  };
  return (
    <Pressable onPress={open} style={[styles.doc, own && styles.docOwn]} accessibilityRole="button" accessibilityLabel={`Location ${location.label ?? ""}. Tap to open in maps`}>
      <View style={styles.docIcon}><Ionicons name="location" size={24} color={colors.danger} /></View>
      <View style={styles.flex}>
        <AppText variant="small" tone={own ? "inverse" : "default"} style={styles.bold} numberOfLines={2}>{location.label ?? "Shared location"}</AppText>
        <AppText variant="caption" tone={own ? "inverseMuted" : "muted"}>{location.lat.toFixed(5)}, {location.lng.toFixed(5)} · Open in maps</AppText>
      </View>
    </Pressable>
  );
}

export function PollPart({ poll, results, own, onVote }: {
  poll: NonNullable<ChatContent["poll"]>;
  results: { counts: number[]; voters: number; mine: number[] } | null;
  own: boolean;
  onVote: (options: number[]) => void;
}) {
  const counts = results?.counts ?? [];
  const total = counts.reduce((a, b) => a + b, 0);
  const mine = new Set(results?.mine ?? []);
  return (
    <View style={styles.poll}>
      <AppText variant="subtitle" tone={own ? "inverse" : "default"}>{poll.question}</AppText>
      <AppText variant="caption" tone={own ? "inverseMuted" : "muted"}>{poll.multi ? "Choose one or more" : "Choose one"}</AppText>
      {poll.options.map((option, index) => {
        const count = counts[index] ?? 0;
        const share = total ? count / total : 0;
        const selected = mine.has(index);
        return (
          <Pressable
            key={index}
            onPress={() => {
              const next = new Set(mine);
              if (selected) next.delete(index); else { if (!poll.multi) next.clear(); next.add(index); }
              onVote([...next].sort((a, b) => a - b));
            }}
            style={[styles.option, own && styles.optionOwn]}
            accessibilityRole={poll.multi ? "checkbox" : "radio"}
            accessibilityState={{ checked: selected }}
            accessibilityLabel={`${option}, ${count} ${count === 1 ? "vote" : "votes"}`}
          >
            <View style={[styles.optionFill, { width: `${Math.round(share * 100)}%` }, own && styles.optionFillOwn]} />
            <Ionicons name={selected ? (poll.multi ? "checkbox" : "radio-button-on") : poll.multi ? "square-outline" : "radio-button-off"} size={18} color={own ? colors.white : colors.royalSteel} />
            <AppText variant="small" tone={own ? "inverse" : "default"} style={styles.flex}>{option}</AppText>
            <AppText variant="caption" tone={own ? "inverseMuted" : "muted"}>{count}</AppText>
          </Pressable>
        );
      })}
      <AppText variant="caption" tone={own ? "inverseMuted" : "muted"}>{results?.voters ?? 0} {results?.voters === 1 ? "person voted" : "people voted"}</AppText>
    </View>
  );
}

export function LinkCard({ link, own }: { link: NonNullable<ChatContent["link"]> | NonNullable<ChatContent["share"]>; own: boolean }) {
  const router = useRouter();
  const image = "image" in link ? link.image : null;
  const title = link.title;
  const description = "description" in link ? link.description : "kind" in link ? `Epe Lawa · ${link.kind}` : undefined;
  return (
    <Pressable onPress={() => openLink(router, link.url)} style={[styles.linkCard, own && styles.linkCardOwn]} accessibilityRole="link" accessibilityLabel={`${title ?? link.url}. Open`}>
      {image ? <Image source={{ uri: image }} style={styles.linkImage} contentFit="cover" accessibilityIgnoresInvertColors /> : null}
      <View style={styles.linkText}>
        {title ? <AppText variant="small" tone={own ? "inverse" : "default"} style={styles.bold} numberOfLines={2}>{title}</AppText> : null}
        {description ? <AppText variant="caption" tone={own ? "inverseMuted" : "muted"} numberOfLines={2}>{description}</AppText> : null}
        <AppText variant="caption" tone={own ? "inverseMuted" : "accent"} numberOfLines={1}>{hostOf(link.url)}</AppText>
      </View>
    </Pressable>
  );
}

function hostOf(url: string): string {
  try { return new URL(url).host; } catch { return url; }
}

/** Full-screen photo or video. Shared from here goes through the system share sheet. */
export function MediaViewer({ item, onClose }: { item: { uri: string; video: boolean } | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={Boolean(item)} animationType="fade" onRequestClose={onClose} supportedOrientations={["portrait", "landscape"]} statusBarTranslucent>
      <View style={styles.viewer}>
        {item?.video ? <ViewerVideo uri={item.uri} /> : item ? <Image source={{ uri: item.uri }} style={styles.flex} contentFit="contain" accessibilityIgnoresInvertColors /> : null}
        <View style={[styles.viewerBar, { top: insets.top + spacing.sm }]}>
          <Pressable onPress={onClose} style={styles.viewerButton} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={24} color={colors.white} /></Pressable>
          {item ? (
            <Pressable onPress={() => void Sharing.shareAsync(item.uri).catch(() => undefined)} style={styles.viewerButton} accessibilityRole="button" accessibilityLabel="Share or save">
              <Ionicons name="share-outline" size={22} color={colors.white} />
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function ViewerVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => { p.play(); });
  return <VideoView player={player} style={styles.flex} nativeControls contentFit="contain" />;
}

const styles = StyleSheet.create({
  downloadHint: { alignItems: "center", gap: 4 },
  downloadBadge: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 12, paddingRight: 4, minHeight: 36, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.55)", alignSelf: "center" },
  downloadBadgeLight: { backgroundColor: "rgba(255,255,255,0.7)", alignSelf: "flex-start", marginTop: 4 },
  downloadCancel: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  everyone: { fontWeight: "700", color: colors.cobalt },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  bigEmoji: { textAlign: "center", color: colors.ink },
  link: { textDecorationLine: "underline", color: colors.cobalt },
  linkOwn: { color: colors.white },
  media: { width: 240, maxWidth: "100%", borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.navy, alignItems: "center", justifyContent: "center" },
  video: { backgroundColor: colors.midnight },
  duration: { position: "absolute", right: 8, bottom: 6 },
  failed: { alignItems: "center", gap: 4 },
  voice: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minWidth: 200 },
  voiceButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  voiceButtonOwn: { backgroundColor: colors.white },
  voiceMiddle: { flex: 1, minWidth: 0, gap: 2 },
  // The bars shrink a little on narrow phones (320 dp) so the speed button always fits.
  wave: { flexDirection: "row", alignItems: "center", gap: 2, height: 30, overflow: "hidden" },
  bar: { width: 3, minWidth: 1, flexShrink: 1, borderRadius: 2 },
  // A clear pill (not a faint label): solid colour, bold, big enough to hit.
  speed: { minWidth: 48, height: 32, paddingHorizontal: 10, borderRadius: 16, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  speedOwn: { backgroundColor: colors.white },
  speedText: { color: colors.white, fontSize: 14, lineHeight: 18, fontWeight: "800" },
  speedTextOwn: { color: colors.accentFill },
  doc: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.cloud, minWidth: 220 },
  docOwn: { backgroundColor: "rgba(255,255,255,0.14)" },
  docIcon: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  poll: { gap: spacing.xs, minWidth: 196 },
  option: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.hairline, overflow: "hidden" },
  optionOwn: { borderColor: "rgba(255,255,255,0.35)" },
  optionFill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: colors.pollFill },
  optionFillOwn: { backgroundColor: "rgba(255,255,255,0.18)" },
  linkCard: { borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.cloud, marginTop: 4, maxWidth: 260 },
  linkCardOwn: { backgroundColor: "rgba(255,255,255,0.14)" },
  linkImage: { width: "100%", aspectRatio: 1.9 },
  linkText: { padding: spacing.sm, gap: 2 },
  viewer: { flex: 1, backgroundColor: colors.midnight },
  viewerBar: { position: "absolute", left: spacing.md, right: spacing.md, flexDirection: "row", justifyContent: "space-between" },
  viewerButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
});
