import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { publicMediaUrl } from "../../lib/media";
import { relativeTime } from "../../lib/dates";
import { AppText } from "../ui/text";
import { Avatar } from "../ui/avatar";
import { isHot } from "../../features/community/chat";

type BusinessLike = { slug: string; name: string; category_label: string; area: string | null; is_verified: boolean; logo_key: string | null; description?: string | null };
type PersonLike = { slug: string; full_name: string; preferred_name: string | null; community: string | null; is_verified: boolean; portrait_key: string | null };
type ThreadLike = { slug: string; title: string; post_count: number | null; last_activity_at: string | null; category_label: string | null; is_pinned?: boolean | null; state?: string };

function Verified() {
  return <Ionicons name="checkmark-circle" size={15} color={colors.cobalt} accessibilityLabel="Verified" />;
}

export function BusinessRow({ business }: { business: BusinessLike }) {
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/business/[slug]", params: { slug: business.slug } })}
      accessibilityRole="link"
      accessibilityLabel={business.name}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <Avatar name={business.name} uri={publicMediaUrl(business.logo_key)} size={52} square />
      <View style={styles.copy}>
        <View style={styles.titleLine}>
          <AppText variant="subtitle" numberOfLines={1} style={styles.flex}>
            {business.name}
          </AppText>
          {business.is_verified ? <Verified /> : null}
        </View>
        <AppText variant="caption" tone="accent" numberOfLines={1}>
          {business.category_label}
        </AppText>
        {business.description ? (
          <AppText variant="small" tone="muted" numberOfLines={2}>
            {business.description}
          </AppText>
        ) : null}
        {business.area ? (
          <View style={styles.metaLine}>
            <Ionicons name="location-outline" size={12} color={colors.inkMuted} />
            <AppText variant="caption" numberOfLines={1}>
              {business.area}
            </AppText>
          </View>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.silver} />
    </Pressable>
  );
}

export function BusinessChip({ business }: { business: BusinessLike }) {
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/business/[slug]", params: { slug: business.slug } })}
      accessibilityRole="link"
      accessibilityLabel={business.name}
      style={({ pressed }) => [styles.chipCard, pressed && styles.pressed]}
    >
      <Avatar name={business.name} uri={publicMediaUrl(business.logo_key)} size={44} square />
      <View style={styles.titleLine}>
        <AppText variant="subtitle" numberOfLines={1} style={styles.flexShrink}>
          {business.name}
        </AppText>
        {business.is_verified ? <Verified /> : null}
      </View>
      <AppText variant="caption" numberOfLines={1}>
        {[business.category_label, business.area].filter(Boolean).join(" · ")}
      </AppText>
    </Pressable>
  );
}

export function PersonRow({ person }: { person: PersonLike }) {
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/person/[slug]", params: { slug: person.slug } })}
      accessibilityRole="link"
      accessibilityLabel={person.full_name}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <Avatar name={person.full_name} uri={publicMediaUrl(person.portrait_key)} size={52} />
      <View style={styles.copy}>
        <View style={styles.titleLine}>
          <AppText variant="subtitle" numberOfLines={1} style={styles.flex}>
            {person.full_name}
          </AppText>
          {person.is_verified ? <Verified /> : null}
        </View>
        {person.preferred_name ? (
          <AppText variant="caption" tone="accent" numberOfLines={1}>
            “{person.preferred_name}”
          </AppText>
        ) : null}
        {person.community ? (
          <AppText variant="caption" numberOfLines={1}>
            {person.community}
          </AppText>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.silver} />
    </Pressable>
  );
}

export function PersonBubble({ person }: { person: PersonLike }) {
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/person/[slug]", params: { slug: person.slug } })}
      accessibilityRole="link"
      accessibilityLabel={person.full_name}
      style={({ pressed }) => [styles.bubble, pressed && styles.pressed]}
    >
      <View style={styles.bubbleRing}>
        <Avatar name={person.full_name} uri={publicMediaUrl(person.portrait_key)} size={64} />
      </View>
      <AppText variant="caption" tone="soft" numberOfLines={2} style={styles.bubbleName}>
        {person.preferred_name || person.full_name}
      </AppText>
    </Pressable>
  );
}

export function ThreadRow({ thread, unread = false, saved = false }: { thread: ThreadLike; unread?: boolean; saved?: boolean }) {
  const replies = Math.max(0, (thread.post_count ?? 1) - 1);
  const hot = isHot(thread);
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/thread/[slug]", params: { slug: thread.slug } })}
      accessibilityRole="link"
      accessibilityLabel={`${thread.title}${unread ? ", new replies" : ""}${hot ? ", busy now" : ""}`}
      style={({ pressed }) => [styles.thread, unread && styles.threadUnread, pressed && styles.pressed]}
    >
      <View style={styles.threadIcon}>
        <Ionicons name={thread.is_pinned ? "pin" : thread.state === "locked" ? "lock-closed" : "chatbubbles"} size={18} color={colors.royalSteel} />
        {unread ? <View style={styles.unreadDot} accessibilityElementsHidden /> : null}
      </View>
      <View style={styles.copy}>
        <View style={styles.titleLine}>
          {thread.category_label ? (
            <AppText variant="overline" tone="accent" numberOfLines={1} style={styles.flexShrink}>
              {thread.category_label}
            </AppText>
          ) : null}
          {hot ? (
            <View style={styles.hot}>
              <Ionicons name="flame" size={11} color={colors.warning} />
              <AppText variant="caption" style={styles.hotText}>
                Busy
              </AppText>
            </View>
          ) : null}
          {saved ? <Ionicons name="bookmark" size={12} color={colors.royalSteel} accessibilityLabel="Saved" /> : null}
        </View>
        <AppText variant="subtitle" numberOfLines={2} style={unread ? styles.bold : undefined}>
          {thread.title}
        </AppText>
        <View style={styles.metaLine}>
          <Ionicons name="chatbubble-outline" size={12} color={colors.inkMuted} />
          <AppText variant="caption">
            {replies === 1 ? "1 reply" : `${replies} replies`}
            {thread.last_activity_at ? `  ·  active ${relativeTime(thread.last_activity_at)}` : ""}
          </AppText>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.9, transform: [{ scale: 0.985 }] },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
  },
  copy: { flex: 1, gap: 2 },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  metaLine: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  chipCard: {
    width: 168,
    gap: spacing.xs,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
  },
  bubble: { width: 84, alignItems: "center", gap: spacing.xs },
  bubbleRing: { padding: 3, borderRadius: 40, borderWidth: 2, borderColor: colors.iceBlue },
  bubbleName: { textAlign: "center" },
  thread: {
    flexDirection: "row",
    gap: spacing.md,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
  },
  threadUnread: { borderColor: colors.iceBlue, borderWidth: 1 },
  unreadDot: { position: "absolute", top: 0, right: 0, width: 11, height: 11, borderRadius: 6, backgroundColor: colors.danger, borderWidth: 2, borderColor: colors.white },
  hot: { flexDirection: "row", alignItems: "center", gap: 2, backgroundColor: colors.warningSoft, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8 },
  hotText: { color: colors.warning, fontWeight: "800", fontSize: 10 },
  bold: { fontWeight: "800" },
  threadIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
});
