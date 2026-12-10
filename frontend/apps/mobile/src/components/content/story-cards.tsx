import { Pressable, StyleSheet, View } from "react-native";
import { useContentWidth } from "../../lib/content-frame";
import { Highlight } from "../ui/highlight";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, gradients, radius, shadow, spacing } from "../../theme";
import { relativeTime } from "../../lib/dates";
import { AppText } from "../ui/text";
import { Badge } from "../ui/badge";
import { CoverImage } from "../ui/cover-image";
import { useLibrary } from "../../features/library/store";
import { haptic } from "../../lib/haptics";
import { showToast } from "../ui/dialog";

export type StoryLike = {
  slug: string;
  title: string;
  summary?: string | null;
  published_at: string | null;
  category_label?: string | null;
  cover_url?: string | null;
  cover_alt?: string | null;
  is_breaking?: boolean;
  author_name?: string | null;
  views?: number;
};

const openStory = (slug: string) => router.push({ pathname: "/article/[slug]", params: { slug } });

/** Long-press any story card to save it for later (or remove it). */
function quickSave(story: StoryLike) {
  const saved = useLibrary.getState().toggleSaved(story);
  if (saved) haptic.success();
  else haptic.select();
  showToast(saved ? "Saved for later — find it in Account → Saved stories" : "Removed from saved", { icon: saved ? "bookmark" : "bookmark-outline" });
}

function Meta({ story, inverse }: { story: StoryLike; inverse?: boolean }) {
  const parts = [story.category_label, relativeTime(story.published_at)].filter(Boolean).join("  ·  ");
  return (
    <AppText variant="caption" tone={inverse ? "inverseMuted" : "muted"} numberOfLines={1}>
      {parts}
    </AppText>
  );
}

/** Full-bleed lead story: image with a deep gradient and the headline over it. */
export function StoryHero({ story, height = 300 }: { story: StoryLike; height?: number }) {
  return (
    <Pressable
      onPress={() => openStory(story.slug)}
      onLongPress={() => quickSave(story)}
      delayLongPress={400}
      accessibilityHint="Long-press to save for later"
      accessibilityRole="link"
      accessibilityLabel={story.title}
      style={({ pressed }) => [styles.hero, { height }, pressed && styles.pressed]}
    >
      <CoverImage uri={story.cover_url} alt={story.cover_alt} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={[...gradients.scrimBottom]} locations={[0.25, 1]} style={StyleSheet.absoluteFill} />
      <View style={styles.heroCopy}>
        {story.is_breaking ? <Badge label="Breaking" tone="live" icon="flash" /> : null}
        <AppText variant="headline" tone="inverse" numberOfLines={3}>
          {story.title}
        </AppText>
        <Meta story={story} inverse />
      </View>
    </Pressable>
  );
}

/** Horizontal-rail card: image on top, two-line headline. */
export function StoryTile({ story, width }: { story: StoryLike; width?: number }) {
  const screen = useContentWidth();
  const w = width ?? Math.min(280, screen * 0.68);
  return (
    <Pressable
      onPress={() => openStory(story.slug)}
      onLongPress={() => quickSave(story)}
      delayLongPress={400}
      accessibilityHint="Long-press to save for later"
      accessibilityRole="link"
      accessibilityLabel={story.title}
      style={({ pressed }) => [styles.tile, { width: w }, pressed && styles.pressed]}
    >
      <CoverImage uri={story.cover_url} alt={story.cover_alt} style={[styles.tileImage, { height: w * 0.56 }]} />
      <View style={styles.tileCopy}>
        <AppText variant="subtitle" numberOfLines={2}>
          {story.title}
        </AppText>
        <Meta story={story} />
      </View>
    </Pressable>
  );
}

/** Compact list row: text left, square thumbnail right. */
export function StoryRow({ story, rank, highlight }: { story: StoryLike; rank?: number; highlight?: string }) {
  return (
    <Pressable
      onPress={() => openStory(story.slug)}
      onLongPress={() => quickSave(story)}
      delayLongPress={400}
      accessibilityHint="Long-press to save for later"
      accessibilityRole="link"
      accessibilityLabel={story.title}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {rank !== undefined ? (
        <AppText variant="display" style={styles.rank}>
          {rank}
        </AppText>
      ) : null}
      <View style={styles.rowCopy}>
        {story.is_breaking ? (
          <View style={styles.breakingLine}>
            <View style={styles.liveDot} />
            <AppText variant="label" style={{ color: colors.live }}>
              Breaking
            </AppText>
          </View>
        ) : null}
        <AppText variant="subtitle" numberOfLines={3}>
          {highlight ? <Highlight text={story.title} query={highlight} /> : story.title}
        </AppText>
        <View style={styles.rowMeta}>
          <Meta story={story} />
          {story.views ? (
            <View style={styles.views}>
              <Ionicons name="eye-outline" size={12} color={colors.inkMuted} />
              <AppText variant="caption">{story.views.toLocaleString()}</AppText>
            </View>
          ) : null}
        </View>
      </View>
      <CoverImage uri={story.cover_url} alt={story.cover_alt} style={styles.thumb} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.9, transform: [{ scale: 0.985 }] },
  hero: { borderRadius: radius.xl, overflow: "hidden", backgroundColor: colors.navy, ...shadow.raised },
  heroCopy: { position: "absolute", left: 0, right: 0, bottom: 0, padding: spacing.lg, gap: spacing.sm, alignItems: "flex-start" },
  tile: { backgroundColor: colors.surface, borderRadius: radius.lg, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  tileImage: { width: "100%" },
  tileCopy: { padding: spacing.md, gap: spacing.xs },
  row: {
    flexDirection: "row",
    gap: spacing.md,
    alignItems: "center",
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  rank: { width: 30, color: colors.iceBlue, textAlign: "center" },
  rowCopy: { flex: 1, gap: spacing.xs },
  rowMeta: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  views: { flexDirection: "row", alignItems: "center", gap: 3 },
  thumb: { width: 84, height: 84, borderRadius: radius.md },
  breakingLine: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.live },
});
