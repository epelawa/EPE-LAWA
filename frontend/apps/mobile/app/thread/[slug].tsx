import { useState } from "react";
import { Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Badge } from "../../src/components/ui/badge";
import { Button } from "../../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { relativeTime } from "../../src/lib/dates";
import { errorMessage } from "../../src/lib/errors";
import { publicMediaUrl } from "../../src/lib/media";
import { useAuth } from "../../src/stores/auth";
import { useAuthGate } from "../../src/lib/auth-intent";
import { BODY_MAX, NOTE_MAX, fetchThreadBySlug, replyToThread, reportPost, toggleReaction } from "../../src/features/community/queries";
import { REPORT_REASONS, type ReportReason, type SquarePost } from "../../src/features/community/types";

function PostCard({ post, first, onReact, onReport }: { post: SquarePost; first: boolean; onReact: () => void; onReport: () => void }) {
  return (
    <View style={[styles.post, first && styles.opening]}>
      <View style={styles.postHead}>
        <Avatar name={post.author.name} uri={publicMediaUrl(post.author.avatar_key)} size={36} />
        <View style={styles.flex}>
          <View style={styles.nameLine}>
            <AppText variant="small" style={styles.bold} numberOfLines={1}>
              {post.author.name}
            </AppText>
            {post.author.verified ? <Ionicons name="checkmark-circle" size={14} color={colors.cobalt} accessibilityLabel="Verified" /> : null}
          </View>
          <AppText variant="caption">
            {post.author.handle ? `@${post.author.handle} · ` : ""}
            {relativeTime(post.created_at)}
          </AppText>
        </View>
        {first ? <Badge label="Original post" tone="info" /> : null}
      </View>
      <AppText variant="body" tone={post.removed ? "muted" : "default"} style={post.removed ? styles.removed : undefined} selectable={!post.removed}>
        {post.body}
      </AppText>
      {!post.removed ? (
        <View style={styles.actions}>
          <Pressable onPress={onReact} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Appreciate this post, ${post.reactions} so far`} style={styles.action}>
            <Ionicons name="heart-outline" size={16} color={colors.royalSteel} />
            <AppText variant="caption" tone="accent" style={styles.bold}>
              {post.reactions > 0 ? post.reactions : "Appreciate"}
            </AppText>
          </Pressable>
          <Pressable onPress={onReport} hitSlop={8} accessibilityRole="button" accessibilityLabel="Report this post" style={styles.action}>
            <Ionicons name="flag-outline" size={15} color={colors.inkMuted} />
            <AppText variant="caption">Report</AppText>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function ReportSheet({ postId, onClose }: { postId: string | null; onClose: () => void }) {
  const session = useAuth((s) => s.session);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const report = useMutation({
    mutationFn: () => reportPost(postId!, session!.user.id, reason!, note),
    onSuccess: () => {
      Alert.alert("Thank you", "Moderators will review this post.");
      close();
    },
  });
  const close = () => {
    setReason(null);
    setNote("");
    report.reset();
    onClose();
  };
  return (
    <Modal visible={Boolean(postId)} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.scrim} onPress={close} accessibilityLabel="Close report" />
      <View style={styles.sheet}>
        <View style={styles.grabber} />
        <AppText variant="headline">Report this post</AppText>
        <AppText variant="small" tone="muted">
          Reports are private. Choose the reason that fits best.
        </AppText>
        <View style={styles.reasons}>
          {REPORT_REASONS.map((item) => (
            <Pressable
              key={item.value}
              onPress={() => setReason(item.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: reason === item.value }}
              style={[styles.reason, reason === item.value && styles.reasonOn]}
            >
              <Ionicons name={reason === item.value ? "radio-button-on" : "radio-button-off"} size={18} color={reason === item.value ? colors.royalSteel : colors.silver} />
              <AppText variant="body">{item.label}</AppText>
            </Pressable>
          ))}
        </View>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Add a note (optional)"
          placeholderTextColor={colors.silver}
          maxLength={NOTE_MAX}
          multiline
          style={styles.noteInput}
        />
        {report.isError ? (
          <AppText variant="small" tone="danger">
            {errorMessage(report.error)}
          </AppText>
        ) : null}
        <Button label="Send report" onPress={() => report.mutate()} disabled={!reason} loading={report.isPending} fullWidth />
      </View>
    </Modal>
  );
}

export default function ThreadScreen() {
  const { slug: rawSlug } = useLocalSearchParams<{ slug: string }>();
  const slug = typeof rawSlug === "string" ? rawSlug : "";
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const session = useAuth((s) => s.session);
  const gate = useAuthGate();
  const [draft, setDraft] = useState("");
  const [reporting, setReporting] = useState<string | null>(null);

  const thread = useQuery({ queryKey: ["thread", slug], queryFn: () => fetchThreadBySlug(slug), enabled: Boolean(slug) });
  const intent = `/thread/${encodeURIComponent(slug)}`;

  const reply = useMutation({
    mutationFn: () => replyToThread(thread.data!.id, session!.user.id, draft),
    onSuccess: async () => {
      setDraft("");
      await client.invalidateQueries({ queryKey: ["thread", slug] });
      void client.invalidateQueries({ queryKey: ["square"] });
    },
  });

  const react = useMutation({
    mutationFn: (postId: string) => toggleReaction(postId),
    onSuccess: (count, postId) => {
      if (count === null) return;
      client.setQueryData(["thread", slug], (old: typeof thread.data) =>
        old ? { ...old, posts: old.posts.map((p) => (p.id === postId ? { ...p, reactions: count } : p)) } : old,
      );
    },
    onError: (error) => Alert.alert("Couldn’t save that", errorMessage(error)),
  });

  if (thread.data === null) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
        <DetailHeader title="Discussion" />
        <EmptyState icon="chatbubbles-outline" title="Discussion not found" note="It may have been removed by moderators." actionLabel="Go back" onAction={goBack} />
      </View>
    );
  }
  if (!thread.data) {
    return (
      <View style={[styles.screen, styles.pad, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
        <DetailHeader title="Discussion" />
        {thread.isError ? <ErrorState error={thread.error} onRetry={() => void thread.refetch()} /> : [0, 1, 2].map((i) => <SkeletonRow key={i} height={120} />)}
      </View>
    );
  }

  const detail = thread.data;
  const open = detail.state === "open";

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <DetailHeader title={detail.title} />
      <FlatList
        data={detail.posts}
        keyExtractor={(post) => post.id}
        contentContainerStyle={[styles.list, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md }]}
        ListHeaderComponent={
          <View style={styles.header}>
            {detail.category_label ? (
              <AppText variant="overline" tone="accent">
                {detail.category_label}
              </AppText>
            ) : null}
            <AppText variant="headline" accessibilityRole="header">
              {detail.title}
            </AppText>
            <AppText variant="caption">
              Started {relativeTime(detail.created_at)} · {Math.max(0, detail.posts.length - 1)} replies
            </AppText>
            {!open ? (
              <View style={styles.locked}>
                <Ionicons name="lock-closed" size={14} color={colors.warning} />
                <AppText variant="small" style={{ color: colors.warning }}>
                  This discussion is locked. Replies are closed.
                </AppText>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <PostCard
            post={item}
            first={index === 0}
            onReact={() => {
              if (gate(intent)) react.mutate(item.id);
            }}
            onReport={() => {
              if (gate(intent)) setReporting(item.id);
            }}
          />
        )}
        ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
      />

      <View style={[styles.composer, { paddingBottom: insets.bottom + spacing.sm }]}>
        {!open ? (
          <AppText variant="small" tone="muted" style={styles.center}>
            Replies are closed on locked discussions.
          </AppText>
        ) : session ? (
          <>
            {reply.isError ? (
              <AppText variant="caption" tone="danger">
                {errorMessage(reply.error)}
              </AppText>
            ) : null}
            <View style={styles.inputRow}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder="Write a reply…"
                placeholderTextColor={colors.silver}
                multiline
                maxLength={BODY_MAX}
                style={styles.input}
                accessibilityLabel="Reply"
              />
              <Pressable
                onPress={() => reply.mutate()}
                disabled={!draft.trim() || reply.isPending}
                accessibilityRole="button"
                accessibilityLabel="Send reply"
                style={[styles.send, (!draft.trim() || reply.isPending) && styles.sendOff]}
              >
                <Ionicons name={reply.isPending ? "hourglass-outline" : "send"} size={18} color={colors.white} />
              </Pressable>
            </View>
          </>
        ) : (
          <Button label="Sign in to join the conversation" icon="log-in-outline" onPress={() => gate(intent)} fullWidth />
        )}
      </View>
      <ReportSheet postId={reporting} onClose={() => setReporting(null)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  center: { textAlign: "center" },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  header: { gap: spacing.xs, marginBottom: spacing.lg },
  locked: { flexDirection: "row", alignItems: "center", gap: spacing.xs, backgroundColor: colors.warningSoft, padding: spacing.sm, borderRadius: radius.sm, marginTop: spacing.sm },
  post: { backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  opening: { borderColor: colors.iceBlue, borderWidth: 1 },
  postHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  nameLine: { flexDirection: "row", alignItems: "center", gap: 4 },
  removed: { fontStyle: "italic" },
  actions: { flexDirection: "row", gap: spacing.xl },
  action: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 32 },
  composer: { backgroundColor: colors.white, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  input: { flex: 1, maxHeight: 140, minHeight: 44, backgroundColor: colors.cloud, borderRadius: 22, paddingHorizontal: spacing.lg, paddingTop: 12, paddingBottom: 12, fontSize: 15, color: colors.ink },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.royalSteel, alignItems: "center", justifyContent: "center" },
  sendOff: { backgroundColor: colors.silver },
  scrim: { flex: 1, backgroundColor: colors.scrim },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.hairline },
  reasons: { gap: spacing.xs },
  reason: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.cloud },
  reasonOn: { backgroundColor: colors.mist },
  noteInput: { minHeight: 72, backgroundColor: colors.cloud, borderRadius: radius.md, padding: spacing.md, fontSize: 15, color: colors.ink, textAlignVertical: "top" },
});
