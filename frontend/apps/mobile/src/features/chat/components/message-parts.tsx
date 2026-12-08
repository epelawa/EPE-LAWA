import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Linking, Modal, Platform, Pressable, StyleSheet, View } from "react-native";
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
import { segments } from "../format";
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
        if (part.type === "mention") {
          return <AppText key={index} variant="body" style={linkStyle} onPress={() => (onMention ? onMention(part.value.slice(1)) : router.push(`/member/${part.value.slice(1).toLowerCase()}` as Href))}>{part.value}</AppText>;
        }
        return <AppText key={index} variant="body" style={linkStyle} onPress={() => openLink(router, part.value)}>{part.value}</AppText>;
      })}
    </AppText>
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
        <Ionicons name="close" size={16} color={dark ? colors.white : colors.navy} />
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

/** Voice note: waveform, play/pause, 1x / 1.5x / 2x. */
export function VoicePart({ media, own }: { media: MediaRef; own: boolean }) {
  const player = useRef<AudioPlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  useEffect(() => () => { player.current?.remove(); player.current = null; }, []);
  const toggle = async () => {
    try {
      if (!player.current) {
        setBusy(true);
        const uri = await localMediaUri(media);
        await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => undefined);
        const next = createAudioPlayer({ uri }, { updateInterval: 200 });
        next.addListener("playbackStatusUpdate", (status) => {
          const duration = status.duration || media.duration || 0;
          setProgress(duration ? status.currentTime / duration : 0);
          if (status.didJustFinish) { setPlaying(false); setProgress(0); void next.seekTo(0); }
        });
        next.setPlaybackRate(speed);
        player.current = next;
        setBusy(false);
      }
      if (playing) { player.current.pause(); setPlaying(false); }
      else { player.current.play(); setPlaying(true); }
    } catch (error) {
      setBusy(false);
      showToast(errorMessage(error));
    }
  };
  const bars = (media.waveform?.length ? media.waveform : Array.from({ length: 28 }, (_, i) => 0.3 + 0.5 * Math.abs(Math.sin(i * 1.7)))).slice(0, 40);
  const tint = own ? colors.white : colors.royalSteel;
  return (
    <View style={styles.voice}>
      <Pressable onPress={() => void toggle()} style={[styles.voiceButton, own && styles.voiceButtonOwn]} accessibilityRole="button" accessibilityLabel={playing ? "Pause voice message" : "Play voice message"}>
        {busy ? <ActivityIndicator color={own ? colors.royalSteel : colors.white} /> : <Ionicons name={playing ? "pause" : "play"} size={20} color={own ? colors.royalSteel : colors.white} />}
      </Pressable>
      <View style={styles.wave} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {bars.map((value, index) => (
          <View key={index} style={[styles.bar, { height: 4 + Math.max(0, Math.min(1, value)) * 22, backgroundColor: tint, opacity: index / bars.length <= progress ? 1 : 0.4 }]} />
        ))}
      </View>
      <Pressable
        onPress={() => {
          const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
          setSpeed(next);
          player.current?.setPlaybackRate(next);
        }}
        style={[styles.speed, own && styles.speedOwn]}
        accessibilityRole="button"
        accessibilityLabel={`Playback speed ${speed}x. Tap to change`}
        hitSlop={8}
      >
        <AppText variant="caption" tone={own ? "inverse" : "accent"} style={styles.bold}>{speed}x</AppText>
      </Pressable>
      {media.duration ? <AppText variant="caption" tone={own ? "inverseMuted" : "muted"}>{formatDuration(media.duration)}</AppText> : null}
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
  link: { textDecorationLine: "underline", color: colors.cobalt },
  linkOwn: { color: colors.white },
  media: { width: 240, maxWidth: "100%", borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.navy, alignItems: "center", justifyContent: "center" },
  video: { backgroundColor: colors.midnight },
  duration: { position: "absolute", right: 8, bottom: 6 },
  failed: { alignItems: "center", gap: 4 },
  voice: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minWidth: 196 },
  voiceButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.royalSteel, alignItems: "center", justifyContent: "center" },
  voiceButtonOwn: { backgroundColor: colors.surface },
  wave: { flex: 1, flexDirection: "row", alignItems: "center", gap: 2, height: 28 },
  bar: { width: 3, borderRadius: 2 },
  speed: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10, backgroundColor: colors.mist, minWidth: 36, alignItems: "center" },
  speedOwn: { backgroundColor: "rgba(255,255,255,0.2)" },
  doc: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.cloud, minWidth: 220 },
  docOwn: { backgroundColor: "rgba(255,255,255,0.14)" },
  docIcon: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  poll: { gap: spacing.xs, minWidth: 196 },
  option: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.hairline, overflow: "hidden" },
  optionOwn: { borderColor: "rgba(255,255,255,0.35)" },
  optionFill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: colors.iceBlue },
  optionFillOwn: { backgroundColor: "rgba(255,255,255,0.18)" },
  linkCard: { borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.cloud, marginTop: 4, maxWidth: 260 },
  linkCardOwn: { backgroundColor: "rgba(255,255,255,0.14)" },
  linkImage: { width: "100%", aspectRatio: 1.9 },
  linkText: { padding: spacing.sm, gap: 2 },
  viewer: { flex: 1, backgroundColor: colors.midnight },
  viewerBar: { position: "absolute", left: spacing.md, right: spacing.md, flexDirection: "row", justifyContent: "space-between" },
  viewerButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
});
