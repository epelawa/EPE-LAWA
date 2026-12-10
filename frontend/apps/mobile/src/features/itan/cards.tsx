/**
 * Itan Ilu Mi cards: cover, title, town, credit and date. The large card leads
 * the feed and the Home strip; the row card fills the list.
 */
import { Pressable, StyleSheet, View } from "react-native";
import { useContentWidth } from "../../lib/content-frame";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, gradients, radius, shadow, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { haptic } from "../../lib/haptics";
import { itanDate, itanMediaUrl, useItanBookmarks, type ItanStory } from "./api";
import { savedImageUrl, smallImageUrl } from "../data/images";
import { useDataSaverEnabled } from "../data/saver";

function meta(story: ItanStory): string {
  return [story.town?.name, story.credit ? `by ${story.credit}` : null, itanDate(story.published_at)].filter(Boolean).join(" · ");
}

export function ItanCard({ story, width }: { story: ItanStory; width?: number }) {
  const router = useRouter();
  const saver = useDataSaverEnabled();
  const cover = savedImageUrl(itanMediaUrl(story.cover_key), 720, saver);
  const saved = useItanBookmarks((s) => s.ids.includes(story.id));
  return (
    <Pressable
      onPress={() => { haptic.tap(); router.push({ pathname: "/itan-story/[slug]", params: { slug: story.slug } }); }}
      accessibilityRole="button"
      accessibilityLabel={`${story.title}. ${meta(story)}`}
      style={({ pressed }) => [styles.card, width ? { width } : null, pressed && styles.pressed]}
    >
      <View style={styles.cover}>
        {cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={150} accessibilityLabel={story.cover_alt ?? story.title} /> : (
          <LinearGradient colors={[...gradients.heroSoft]} style={[StyleSheet.absoluteFill, styles.center]}><Ionicons name="book" size={36} color={colors.iceBlue} /></LinearGradient>
        )}
        <LinearGradient colors={[...gradients.scrimBottom]} style={styles.scrim} />
        <View style={styles.badges}>
          {story.is_pinned ? <Badge icon="pin" label="Pinned" /> : story.is_featured ? <Badge icon="star" label="Featured" /> : null}
          {story.audio_url ? <Badge icon="headset" label="Listen" /> : null}
        </View>
        {saved ? <Ionicons name="bookmark" size={18} color={colors.focus} style={styles.saved} /> : null}
        <View style={styles.coverText}>
          <AppText variant="title" tone="inverse" numberOfLines={2}>{story.title}</AppText>
          <AppText variant="caption" tone="inverseMuted" numberOfLines={1}>{meta(story)}</AppText>
        </View>
      </View>
    </Pressable>
  );
}

export function ItanRow({ story }: { story: ItanStory }) {
  const router = useRouter();
  // A small square thumbnail: always the resized picture, never the full cover.
  const saver = useDataSaverEnabled();
  const cover = smallImageUrl(itanMediaUrl(story.cover_key), 320, saver);
  const saved = useItanBookmarks((s) => s.ids.includes(story.id));
  return (
    <Pressable
      onPress={() => { haptic.tap(); router.push({ pathname: "/itan-story/[slug]", params: { slug: story.slug } }); }}
      accessibilityRole="button"
      accessibilityLabel={`${story.title}. ${meta(story)}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.thumb}>
        {cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" /> : <Ionicons name="book-outline" size={22} color={colors.royalSteel} />}
      </View>
      <View style={styles.flex}>
        {story.category?.name ? <AppText variant="label" tone="accent" numberOfLines={1}>{story.category.name}</AppText> : null}
        <AppText variant="subtitle" numberOfLines={2}>{story.title}</AppText>
        <AppText variant="caption" numberOfLines={1}>{meta(story)}</AppText>
      </View>
      <View style={styles.icons}>
        {story.audio_url ? <Ionicons name="headset-outline" size={16} color={colors.inkMuted} /> : null}
        {saved ? <Ionicons name="bookmark" size={16} color={colors.royalSteel} /> : null}
      </View>
    </Pressable>
  );
}

function Badge({ icon, label }: { icon: keyof typeof Ionicons.glyphMap; label: string }) {
  return (
    <View style={styles.badge}>
      <Ionicons name={icon} size={11} color={colors.heading} />
      <AppText variant="caption" style={styles.badgeText}>{label}</AppText>
    </View>
  );
}

/** Card width for horizontal rails: wider on tablets and in landscape. */
export function useRailCardWidth(): number {
  const width = useContentWidth();
  if (width >= 1000) return 340;
  if (width >= 700) return 300;
  return Math.min(300, Math.round(width * 0.78));
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.88 },
  card: { borderRadius: radius.lg, overflow: "hidden", backgroundColor: colors.navy, ...shadow.card },
  cover: { aspectRatio: 16 / 10, justifyContent: "flex-end" },
  scrim: { position: "absolute", left: 0, right: 0, bottom: 0, top: "35%" },
  coverText: { padding: spacing.md, gap: 2 },
  badges: { position: "absolute", left: spacing.sm, top: spacing.sm, flexDirection: "row", gap: 4 },
  badge: { flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: colors.focus, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  badgeText: { color: colors.heading, fontWeight: "800" },
  saved: { position: "absolute", right: spacing.sm, top: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, minHeight: 88 },
  thumb: { width: 76, height: 76, borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  icons: { gap: spacing.xs, alignItems: "center" },
});
