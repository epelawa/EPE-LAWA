import { ItanDocumentActions } from "../../src/features/itan/documents";
/**
 * One Itan Ilu Mi story: cover, title, town, credit and date, a "Listen"
 * player when the team recorded it, the text with its pictures, bookmark (this
 * phone) and share. Opening counts one read; pressing play counts one listen.
 * Wide screens and landscape keep the text at a comfortable reading width.
 */
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useContentWidth } from "../../src/lib/content-frame";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScrollView } from "../../src/components/ui/scroll";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { IconButton } from "../../src/components/ui/icon-button";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, Skeleton } from "../../src/components/ui/state-views";
import { openShare } from "../../src/components/ui/share-sheet";
import { showToast } from "../../src/components/ui/dialog";
import { siteLink } from "../../src/lib/config";
import { haptic } from "../../src/lib/haptics";
import { useRadioStore } from "../../src/features/radio/store";
import { PhotoCarousel } from "../../src/features/listings/gallery";
import { fetchItanStory, itanDate, itanMediaUrl, markItanOpened, readingMinutes, useItanBookmarks } from "../../src/features/itan/api";

export default function ItanStoryScreen() {
  const { slug: raw } = useLocalSearchParams<{ slug: string }>();
  const slug = typeof raw === "string" ? raw : "";
  const insets = useSafeAreaInsets();
  const width = useContentWidth();
  const story = useQuery({ queryKey: ["itan", "story", slug], queryFn: () => fetchItanStory(slug), enabled: Boolean(slug), staleTime: 10 * 60_000 });
  const saved = useItanBookmarks((s) => (story.data ? s.ids.includes(story.data.id) : false));
  const toggle = useItanBookmarks((s) => s.toggle);
  const load = useItanBookmarks((s) => s.load);
  const counted = useRef<string | null>(null);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (story.data && counted.current !== story.data.id) {
      counted.current = story.data.id;
      markItanOpened(story.data.id, "read");
    }
  }, [story.data]);
  const top = insets.top + DETAIL_BAR_HEIGHT;

  if (story.data === null) {
    return (
      <View style={[styles.screen, { paddingTop: top }]}>
        <DetailHeader title="Itan Ilu Mi" />
        <EmptyState icon="book-outline" title="Story not found" note="It may have been moved or unpublished." />
      </View>
    );
  }
  if (!story.data) {
    return (
      <View style={[styles.screen, { paddingTop: top }]}>
        <DetailHeader title="Itan Ilu Mi" />
        {story.isError ? <ErrorState error={story.error} onRetry={() => void story.refetch()} /> : (
          <View style={styles.pad}><Skeleton height={200} round={radius.lg} /><Skeleton height={28} width="80%" /><Skeleton height={120} /></View>
        )}
      </View>
    );
  }
  const s = story.data;
  const cover = itanMediaUrl(s.cover_key);
  const images = (Array.isArray(s.images) ? s.images : []).flatMap((image) => {
    const url = itanMediaUrl(image?.key);
    return url ? [{ id: null, url, alt: image.caption ?? image.alt ?? s.title }] : [];
  });
  const paragraphs = s.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const share = () => openShare({ title: s.title, url: siteLink("/itan-ilu-mi"), text: [s.summary ?? s.title, s.town?.name ? `Itan Ilu Mi · ${s.town.name}` : "Itan Ilu Mi", "Read it in the EPE LAWA app."].join("\n"), imageUrl: cover });
  const readable = Math.min(width, 760);

  return (
    <View style={styles.screen}>
      <DetailHeader
        title={s.title}
        right={
          <View style={styles.actions}>
            <IconButton icon={saved ? "bookmark" : "bookmark-outline"} label={saved ? "Remove bookmark" : "Bookmark this story"} tone="scrim" onPress={() => { const on = toggle(s.id); haptic.select(); showToast(on ? "Saved on this phone" : "Removed from saved", { icon: on ? "bookmark" : "bookmark-outline" }); }} />
            <IconButton icon="share-social-outline" label="Share this story" tone="scrim" onPress={share} />
          </View>
        }
      />
      <ScrollView contentContainerStyle={{ paddingTop: top, paddingBottom: insets.bottom + spacing.xxl, alignItems: "center" }}>
        <View style={{ width: readable, paddingHorizontal: spacing.lg, gap: spacing.md }}>
          {cover ? <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" accessibilityLabel={s.cover_alt ?? s.title} /> : null}
          <View style={styles.tags}>
            {s.town?.name ? <AppText variant="label" tone="accent">{s.town.name}</AppText> : null}
            {s.category?.name ? <AppText variant="label" tone="muted">{s.category.name}</AppText> : null}
          </View>
          <AppText variant="display" accessibilityRole="header">{s.title}</AppText>
          <AppText variant="caption">{[s.credit ? `By ${s.credit}` : "EPE LAWA", itanDate(s.published_at), `${readingMinutes(s.body)} min read`].join(" · ")}</AppText>
          {s.summary ? <AppText variant="body" tone="soft" style={styles.summary}>{s.summary}</AppText> : null}
          {s.audio_url ? <Listen storyId={s.id} url={itanMediaUrl(s.audio_url) ?? s.audio_url} seconds={s.audio_seconds} /> : null}
          <ItanDocumentActions storyId={s.id} />
          {paragraphs.map((p, i) => <AppText key={i} variant="body" style={styles.paragraph} selectable>{p}</AppText>)}
          {images.length ? <PhotoCarousel photos={images} canReport={false} height={Math.round(readable * 0.62)} /> : null}
          <AppText variant="caption" tone="muted">Itan Ilu Mi stories are researched and published by the EPE LAWA team. Know more about this history? Write to us from Me → Help & Support.</AppText>
        </View>
      </ScrollView>
    </View>
  );
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function Listen({ storyId, url, seconds }: { storyId: string; url: string; seconds: number | null }) {
  const player = useAudioPlayer({ uri: url }, { updateInterval: 500 });
  const status = useAudioPlayerStatus(player);
  const [counted, setCounted] = useState(false);
  const duration = status.duration || seconds || 0;
  const progress = duration ? Math.min(1, status.currentTime / duration) : 0;
  const toggle = () => {
    haptic.tap();
    if (status.playing) return player.pause();
    // The radio and a story never talk over each other.
    try { useRadioStore.getState().pause(); } catch { /* radio not started */ }
    if (status.didJustFinish || (duration && status.currentTime >= duration - 0.5)) void player.seekTo(0);
    player.play();
    if (!counted) { setCounted(true); markItanOpened(storyId, "listen"); }
  };
  return (
    <View style={styles.listen}>
      <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={status.playing ? "Pause the story" : "Listen to the story"} style={styles.play}>
        <Ionicons name={status.playing ? "pause" : "play"} size={24} color={colors.white} />
      </Pressable>
      <View style={styles.flex}>
        <AppText variant="subtitle">{status.playing ? "Listening" : "Listen to this story"}</AppText>
        <View style={styles.track}><View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} /></View>
        <AppText variant="caption" tone="muted">{`${clock(status.currentTime)} / ${duration ? clock(duration) : "--:--"}`}</AppText>
      </View>
      <View style={styles.skips}>
        <IconButton icon="play-back-outline" label="Back 15 seconds" onPress={() => void player.seekTo(Math.max(0, status.currentTime - 15))} />
        <IconButton icon="play-forward-outline" label="Forward 15 seconds" onPress={() => void player.seekTo(Math.min(duration || status.currentTime + 15, status.currentTime + 15))} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1 },
  pad: { padding: spacing.lg, gap: spacing.md },
  actions: { flexDirection: "row", gap: spacing.xs },
  cover: { width: "100%", aspectRatio: 16 / 10, borderRadius: radius.lg, backgroundColor: colors.mist },
  tags: { flexDirection: "row", gap: spacing.md },
  summary: { fontStyle: "italic" },
  paragraph: { lineHeight: 26 },
  listen: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.cloud, borderRadius: radius.lg, padding: spacing.md },
  play: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.hairline, overflow: "hidden", marginVertical: 4 },
  fill: { height: 4, backgroundColor: colors.accentFill },
  skips: { flexDirection: "row" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
