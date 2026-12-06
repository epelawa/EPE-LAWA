import { useState } from "react";
import { Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScrollView } from "../../src/components/ui/scroll";
import { colors, gradients, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Badge } from "../../src/components/ui/badge";
import { Button } from "../../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { IconButton } from "../../src/components/ui/icon-button";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { openShare } from "../../src/components/ui/share-sheet";
import { useAuth } from "../../src/stores/auth";
import { useAuthGate } from "../../src/lib/auth-intent";
import { publicMediaUrl } from "../../src/lib/media";
import { siteLink } from "../../src/lib/config";
import { formatDate, relativeTime } from "../../src/lib/dates";
import { haptic } from "../../src/lib/haptics";
import { errorMessage } from "../../src/lib/errors";
import { BLOCKS_QUERY_KEY, blockMember, forgetBlock, rememberBlock, unblockMember } from "../../src/features/community/blocks";
import {
  cleanHandle, fetchMemberCard, fetchMemberThreads, MESSAGE_BLOCK_COPY, MESSAGE_POLICIES, openConversation, setMessagePolicy, toggleFollow,
  type MemberCard, type MessagePolicy,
} from "../../src/features/community/social";

function Stat({ value, label, onPress }: { value: number; label: string; onPress?: () => void }) {
  const body = <><AppText variant="title" tone="inverse">{value.toLocaleString("en-NG")}</AppText><AppText variant="caption" tone="inverseMuted">{label}</AppText></>;
  return onPress
    ? <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${value} ${label}`} style={({ pressed }) => [styles.stat, pressed && styles.pressed]}>{body}</Pressable>
    : <View style={styles.stat}>{body}</View>;
}

/**
 * A member's public profile: who they are, their Village Square activity, and
 * Follow / Message / Block. The card comes from member_profile_card, which
 * already knows the viewer's relationship and whether a message is allowed.
 */
export default function MemberScreen() {
  const { slug: raw } = useLocalSearchParams<{ slug: string }>();
  const handle = cleanHandle(typeof raw === "string" ? raw : "") ?? "";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const gate = useAuthGate();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const key = ["member", handle, userId] as const;
  const card = useQuery({ queryKey: key, queryFn: () => fetchMemberCard(handle), enabled: Boolean(handle), staleTime: 30_000 });
  const threads = useQuery({ queryKey: ["member-threads", card.data?.user_id], queryFn: () => fetchMemberThreads(card.data!.user_id), enabled: Boolean(card.data?.user_id), staleTime: 60_000 });
  const [busy, setBusy] = useState<string | null>(null);
  const topPad = insets.top + DETAIL_BAR_HEIGHT;
  const intent = `/member/${handle}`;

  const patch = (change: Partial<MemberCard>) => client.setQueryData<MemberCard | null>(key, (old) => (old ? { ...old, ...change } : old));

  const follow = useMutation({
    mutationFn: (member: MemberCard) => toggleFollow(member.user_id),
    onMutate: (member) => {
      haptic.tap();
      patch({ viewer_follows: !member.viewer_follows, followers: Math.max(0, member.followers + (member.viewer_follows ? -1 : 1)) });
    },
    onError: (error, member) => {
      patch({ viewer_follows: member.viewer_follows, followers: member.followers });
      showToast(errorMessage(error), { icon: "alert-circle-outline" });
    },
    onSuccess: (now) => {
      showToast(now ? "Following. Their new discussions appear in your feed." : "Unfollowed", { icon: now ? "person-add-outline" : "person-remove-outline" });
      void client.invalidateQueries({ queryKey: key });
    },
  });

  if (!handle || card.data === null) {
    return (
      <View style={[styles.screen, { paddingTop: topPad }]}>
        <DetailHeader title="Member" />
        <EmptyState icon="person-outline" title="Member not found" note="This member may have changed their handle or closed their account." actionLabel="Go back" onAction={goBack} />
      </View>
    );
  }
  if (!card.data) {
    return (
      <View style={[styles.screen, styles.pad, { paddingTop: topPad }]}>
        <DetailHeader title="Member" />
        {card.isError ? <ErrorState error={card.error} onRetry={() => void card.refetch()} /> : [0, 1, 2].map((i) => <SkeletonRow key={i} />)}
      </View>
    );
  }

  const m = card.data;
  const message = async () => {
    if (!gate(intent)) return;
    if (m.message_block && m.message_block !== "self") { showToast(MESSAGE_BLOCK_COPY[m.message_block] ?? "Messages are not available.", { icon: "lock-closed-outline" }); return; }
    setBusy("message");
    try {
      const id = await openConversation(m.user_id);
      router.push(`/messages/${id}` as Href);
    } catch (error) {
      showToast(errorMessage(error), { icon: "alert-circle-outline" });
    } finally {
      setBusy(null);
    }
  };
  const toggleBlock = async () => {
    if (!userId || !gate(intent)) return;
    if (m.viewer_blocked) {
      setBusy("block");
      try { await unblockMember(m.user_id); forgetBlock(client, userId, m.user_id); patch({ viewer_blocked: false }); showToast("Unblocked"); }
      catch (error) { showToast(errorMessage(error)); }
      finally { setBusy(null); void client.invalidateQueries({ queryKey: BLOCKS_QUERY_KEY }); void client.invalidateQueries({ queryKey: key }); }
      return;
    }
    const ok = await confirmDialog({ title: `Block ${m.display_name}?`, message: "You won't see their posts or messages, they can't message you, and any follows between you end. They are not told.", confirmLabel: "Block", destructive: true, icon: "hand-left-outline" });
    if (!ok) return;
    setBusy("block");
    try { await blockMember(userId, m.user_id); rememberBlock(client, userId, m.user_id); patch({ viewer_blocked: true, viewer_follows: false }); showToast("Blocked"); }
    catch (error) { showToast(errorMessage(error)); }
    finally { setBusy(null); void client.invalidateQueries({ queryKey: BLOCKS_QUERY_KEY }); void client.invalidateQueries({ queryKey: key }); }
  };
  const choosePolicy = async (policy: MessagePolicy) => {
    if (policy === m.message_policy) return;
    const previous = m.message_policy;
    patch({ message_policy: policy });
    try { await setMessagePolicy(policy); showToast("Message setting saved", { icon: "checkmark-circle-outline" }); }
    catch (error) { patch({ message_policy: previous }); showToast(errorMessage(error)); }
  };
  const connections = (tab: "followers" | "following") => router.push({ pathname: "/member/connections", params: { id: m.user_id, handle: m.handle, name: m.display_name, tab } } as unknown as Href);

  return (
    <View style={styles.screen}>
      <DetailHeader
        title={m.display_name}
        right={<IconButton icon="share-social-outline" label={`Share ${m.display_name}'s profile`} tone="glass" onPress={() => openShare({ title: m.display_name, url: siteLink(`/members/${m.handle}`), text: `${m.display_name} (@${m.handle}) on EPE LAWA's Village Square` })} />}
      />
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }}
        refreshControl={<RefreshControl refreshing={card.isRefetching} onRefresh={() => void Promise.all([card.refetch(), threads.refetch()])} progressViewOffset={topPad} />}
      >
        <LinearGradient colors={[...gradients.hero]} style={[styles.hero, { paddingTop: topPad + spacing.lg }]}>
          <Avatar name={m.display_name} uri={publicMediaUrl(m.avatar_key)} size={88} />
          <View style={styles.names}>
            <AppText variant="headline" tone="inverse" style={styles.center}>{m.display_name}</AppText>
            <View style={styles.handleRow}>
              <AppText variant="small" tone="inverseMuted">@{m.handle}</AppText>
              {m.verified ? <Badge label="Verified" tone="success" icon="checkmark-circle" /> : null}
              {m.follows_viewer && !m.is_self ? <Badge label="Follows you" /> : null}
            </View>
            {m.joined_at ? <AppText variant="caption" tone="inverseMuted">Member since {formatDate(m.joined_at)}</AppText> : null}
          </View>
          {m.bio ? <AppText variant="body" tone="inverse" style={styles.bio}>{m.bio}</AppText> : null}
          <View style={styles.stats}>
            <Stat value={m.followers} label="Followers" onPress={() => connections("followers")} />
            <Stat value={m.following} label="Following" onPress={() => connections("following")} />
            <Stat value={m.threads} label="Discussions" />
            <Stat value={m.answers} label="Answers" />
          </View>
        </LinearGradient>

        <View style={styles.body}>
          {m.is_self ? (
            <View style={styles.card}>
              <AppText variant="title">Who can message you</AppText>
              {MESSAGE_POLICIES.map((option) => (
                <Pressable key={option.value} onPress={() => void choosePolicy(option.value)} accessibilityRole="radio" accessibilityState={{ checked: m.message_policy === option.value }} style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
                  <Ionicons name={m.message_policy === option.value ? "radio-button-on" : "radio-button-off"} size={22} color={colors.royalSteel} />
                  <View style={styles.flex}><AppText variant="subtitle">{option.label}</AppText><AppText variant="caption">{option.hint}</AppText></View>
                </Pressable>
              ))}
              <View style={styles.actions}>
                <Button label="Edit profile" icon="create-outline" variant="secondary" onPress={() => router.push("/profile/edit")} />
                <Button label="Messages" icon="chatbubbles-outline" variant="secondary" onPress={() => router.push("/messages" as Href)} />
              </View>
            </View>
          ) : (
            <View style={styles.actions}>
              {m.viewer_blocked ? null : (
                <Button
                  label={m.viewer_follows ? "Following" : m.follows_viewer ? "Follow back" : "Follow"}
                  icon={m.viewer_follows ? "checkmark" : "person-add-outline"}
                  variant={m.viewer_follows ? "secondary" : "primary"}
                  loading={follow.isPending}
                  onPress={() => { if (gate(intent)) follow.mutate(m); }}
                />
              )}
              {m.viewer_blocked ? null : <Button label="Message" icon="chatbubble-ellipses-outline" variant="secondary" loading={busy === "message"} onPress={() => void message()} />}
              <Button label={m.viewer_blocked ? "Unblock" : "Block"} icon="hand-left-outline" variant="ghost" loading={busy === "block"} onPress={() => void toggleBlock()} />
            </View>
          )}
          {!m.is_self && m.message_block && m.message_block !== "sign_in" && !m.viewer_blocked ? (
            <AppText variant="caption" style={styles.note}>{MESSAGE_BLOCK_COPY[m.message_block] ?? ""}</AppText>
          ) : null}

          <AppText variant="title" style={styles.section}>Discussions started</AppText>
          {threads.isLoading ? <SkeletonRow height={64} /> : null}
          {threads.data && !threads.data.length ? <AppText variant="small" tone="muted">No discussions yet.</AppText> : null}
          {(threads.data ?? []).map((thread) => (
            <Pressable key={thread.id} onPress={() => router.push(`/thread/${thread.slug}` as Href)} accessibilityRole="link" style={({ pressed }) => [styles.thread, pressed && styles.pressed]}>
              <View style={styles.flex}>
                <AppText variant="subtitle" numberOfLines={2}>{thread.title}</AppText>
                <AppText variant="caption">{Math.max(0, (thread.post_count ?? 1) - 1)} replies{thread.last_activity_at ? ` · ${relativeTime(thread.last_activity_at)}` : ""}</AppText>
              </View>
              {thread.solved_post_id ? <Badge label="Solved" tone="success" icon="checkmark-circle" /> : <Ionicons name="chevron-forward" size={18} color={colors.silver} />}
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg, gap: spacing.md },
  hero: { alignItems: "center", paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  names: { alignItems: "center", gap: 4 },
  handleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap", justifyContent: "center" },
  center: { textAlign: "center" },
  bio: { textAlign: "center", opacity: 0.92 },
  stats: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  stat: { alignItems: "center", minWidth: 72, paddingVertical: spacing.xs, paddingHorizontal: spacing.sm, borderRadius: radius.md },
  body: { padding: spacing.lg, gap: spacing.md },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: spacing.lg, gap: spacing.sm, borderWidth: 1, borderColor: colors.hairline },
  option: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm, minHeight: 44 },
  flex: { flex: 1, gap: 2 },
  note: { marginTop: -spacing.xs },
  section: { marginTop: spacing.md },
  thread: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: colors.hairline },
  pressed: { opacity: 0.75 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
