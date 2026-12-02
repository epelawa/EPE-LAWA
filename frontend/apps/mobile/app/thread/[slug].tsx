import { useState } from "react";
import { Alert, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Screen } from "../../src/components/ui/screen";
import { AppText } from "../../src/components/ui/text";
import { Card } from "../../src/components/ui/card";
import { ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { colors, radius, spacing } from "../../src/theme";
import { relativeTime } from "../../src/lib/dates";
import { useAuth } from "../../src/stores/auth";
import { useAuthGate } from "../../src/lib/auth-intent";
import { fetchThreadBySlug, replyToThread, toggleReaction, reportPost } from "../../src/features/community/queries";
import type { SquarePost } from "../../src/features/community/types";

function PostBubble({ post, canReact, onReact, onReport }: {
  post: SquarePost;
  canReact: boolean;
  onReact: () => void;
  onReport: () => void;
}) {
  return (
    <Card>
      <View style={styles.postHead}>
        <View style={styles.avatar}>
          <AppText variant="caption" style={styles.avatarText}>
            {(post.author_name ?? "•").trim().slice(0, 1).toUpperCase()}
          </AppText>
        </View>
        <AppText variant="caption" style={styles.author}>
          {post.author_name ?? "Community member"}
        </AppText>
        <AppText variant="caption" style={styles.when}>
          {relativeTime(post.created_at)}
        </AppText>
      </View>
      <AppText variant="body" style={styles.postBody}>
        {post.body}
      </AppText>
      <View style={styles.postActions}>
        <Pressable
          onPress={onReact}
          disabled={!canReact}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={canReact ? "React to this post" : "Sign in to react"}
        >
          <AppText variant="caption" style={canReact ? styles.action : styles.actionMuted}>
            {`♥ ${post.reactions}`}
          </AppText>
        </Pressable>
        <Pressable onPress={onReport} hitSlop={8} accessibilityRole="button">
          <AppText variant="caption" style={styles.actionMuted}>
            Report
          </AppText>
        </Pressable>
      </View>
    </Card>
  );
}

export default function ThreadScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const queryClient = useQueryClient();
  const gate = useAuthGate();
  const session = useAuth((state) => state.session);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  const thread = useQuery({
    queryKey: ["square", "thread", slug],
    queryFn: () => fetchThreadBySlug(slug),
  });

  const submitReply = async () => {
    if (!session || !thread.data) return;
    setBusy(true);
    try {
      await replyToThread(thread.data.id, session.user.id, reply);
      setReply("");
      await queryClient.refetchQueries({ queryKey: ["square", "thread", slug] });
    } catch {
      Alert.alert("Could not post", "Your reply could not be posted just now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const react = (post: SquarePost) => {
    if (!session) {
      gate(`/thread/${slug}`);
      return;
    }
    void toggleReaction(post.id)
      .then(() => queryClient.refetchQueries({ queryKey: ["square", "thread", slug] }))
      .catch(() => Alert.alert("Could not react", "Please try again in a moment."));
  };

  const report = (post: SquarePost) => {
    if (!session) {
      gate(`/thread/${slug}`);
      return;
    }
    Alert.prompt(
      "Report this post",
      "Tell us briefly what is wrong.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Send report",
          onPress: (text) => {
            if (!text?.trim()) return;
            void reportPost(post.id, session.user.id, text)
              .then(() => Alert.alert("Thank you", "Our moderators will review this post."))
              .catch(() => Alert.alert("Could not report", "Please try again in a moment."));
          },
        },
      ],
      "plain-text",
    );
  };

  if (thread.isPending) {
    return (
      <Screen>
        <View style={styles.pad}>
          <SkeletonRow height={80} />
          <SkeletonRow height={120} />
          <SkeletonRow height={120} />
        </View>
      </Screen>
    );
  }

  if (thread.isError) {
    return (
      <Screen>
        <View style={styles.pad}>
          <ErrorState title="This conversation could not be loaded" onRetry={() => thread.refetch()} />
        </View>
      </Screen>
    );
  }

  const detail = thread.data;
  if (!detail) {
    return (
      <Screen>
        <View style={styles.pad}>
          <ErrorState title="Conversation not found" onRetry={() => router.back()} />
        </View>
      </Screen>
    );
  }

  const canReply = Boolean(session) && detail.state === "open";

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      <Screen>
        <FlatList
          data={detail.posts}
          keyExtractor={(post) => post.id}
          contentContainerStyle={styles.pad}
          ListHeaderComponent={
            <Card>
              <View style={styles.headBody}>
                {detail.category_label ? (
                  <AppText variant="caption" style={styles.category}>
                    {detail.category_label}
                  </AppText>
                ) : null}
                <AppText variant="headline">{detail.title}</AppText>
                {detail.state === "locked" ? (
                  <AppText variant="caption" style={styles.locked}>
                    This conversation is locked. Replies are closed.
                  </AppText>
                ) : null}
              </View>
            </Card>
          }
          ListFooterComponent={
            detail.posts.length === 0 ? (
              <AppText variant="caption" style={styles.empty}>
                No replies yet.
              </AppText>
            ) : undefined
          }
          renderItem={({ item }) => (
            <PostBubble
              post={item}
              canReact={Boolean(session)}
              onReact={() => react(item)}
              onReport={() => report(item)}
            />
          )}
        />
        {detail.state === "open" ? (
          <View style={styles.composer}>
            <TextInput
              style={styles.input}
              value={reply}
              onChangeText={setReply}
              placeholder={session ? "Add to the conversation…" : "Sign in to join the conversation"}
              placeholderTextColor={colors.charcoalMuted}
              editable={canReply}
              multiline
              maxLength={4000}
            />
            <Pressable
              onPress={submitReply}
              disabled={!canReply || busy || !reply.trim()}
              accessibilityRole="button"
              style={[styles.send, !canReply || busy || !reply.trim() ? styles.sendDisabled : null]}
            >
              <AppText variant="caption" style={styles.sendText}>
                {busy ? "Posting…" : "Post"}
              </AppText>
            </Pressable>
          </View>
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  headBody: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  category: {
    color: colors.forest,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  locked: {
    color: colors.warning,
    fontWeight: "600",
  },
  postHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.forest,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    color: colors.white,
    fontWeight: "700",
  },
  author: {
    color: colors.charcoal,
    fontWeight: "700",
    flex: 1,
  },
  when: {
    color: colors.charcoalMuted,
  },
  postBody: {
    paddingHorizontal: spacing.lg,
    color: colors.charcoal,
  },
  postActions: {
    flexDirection: "row",
    gap: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  action: {
    color: colors.forest,
    fontWeight: "700",
  },
  actionMuted: {
    color: colors.charcoalMuted,
  },
  empty: {
    color: colors.charcoalMuted,
    textAlign: "center",
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    backgroundColor: colors.ivory,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    backgroundColor: colors.white,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 15,
    color: colors.charcoal,
  },
  send: {
    backgroundColor: colors.forest,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  sendDisabled: {
    opacity: 0.5,
  },
  sendText: {
    color: colors.white,
    fontWeight: "700",
  },
});
