/**
 * A Village Square discussion as a live chat: replies arrive in real time,
 * own messages sit on the right, day separators, quote-replies, @mentions and
 * links, polls, a long-press action sheet (reply · copy · share · report),
 * optimistic sending with retry, drafts that survive closing the app, and a
 * jump-to-latest pill. Reads/writes are the website's own tables and RPCs.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Animated, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Badge } from "../../src/components/ui/badge";
import { Button } from "../../src/components/ui/button";
import { IconButton } from "../../src/components/ui/icon-button";
import { DETAIL_BAR_HEIGHT, DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { relativeTime } from "../../src/lib/dates";
import { errorMessage } from "../../src/lib/errors";
import { publicMediaUrl } from "../../src/lib/media";
import { siteLink } from "../../src/lib/config";
import { openInApp } from "../../src/lib/browser";
import { haptic } from "../../src/lib/haptics";
import { useAuth } from "../../src/stores/auth";
import { useAuthGate } from "../../src/lib/auth-intent";
import { BODY_MAX, NOTE_MAX, deleteOwnPost, fetchPoll, fetchThreadBySlug, markThreadRead, reactToPost, replyToThread, reportPost, voteInPoll } from "../../src/features/community/queries";
import { applyReaction, cleanHandle, EMPTY_REACTIONS, REACTION_KINDS, reactionTotal, topReactions, type ReactionKind, type ReactionSummary } from "../../src/features/community/social";
import { buildQuote, pollPercents, safePosts, segmentBody, splitQuote, withDaySeparators, type ChatItem } from "../../src/features/community/chat";
import { RowBoundary } from "../../src/components/ui/row-boundary";
import { BLOCKS_QUERY_KEY, blockMember, markBlocked, rememberBlock, useBlockList } from "../../src/features/community/blocks";
import { useThreadLive } from "../../src/features/community/live";
import { useSquareStore } from "../../src/features/community/store";
import { REPORT_REASONS, type ReportReason, type SquarePoll, type SquarePost } from "../../src/features/community/types";
import { confirmDialog, showDialog, showToast } from "../../src/components/ui/dialog";
import { openShare } from "../../src/components/ui/share-sheet";
import { Sheet } from "../../src/components/ui/sheet";

type Pending = { id: string; body: string; status: "sending" | "failed"; at: string };

function RichBody({ text, own, onMention }: { text: string; own: boolean; onMention: (handle: string) => void }) {
  const { quote, text: rest } = splitQuote(text);
  return (
    <View style={styles.bodyWrap}>
      {quote ? (
        <View style={[styles.quote, own && styles.quoteOwn]}>
          <AppText variant="caption" tone={own ? "inverseMuted" : "soft"} numberOfLines={3}>
            {quote}
          </AppText>
        </View>
      ) : null}
      {rest ? (
        <AppText variant="body" tone={own ? "inverse" : "default"} selectable>
          {segmentBody(rest).map((segment, i) =>
            segment.type === "link" ? (
              <AppText key={i} variant="body" style={[styles.link, own && styles.linkOwn]} onPress={() => void openInApp(segment.value)} accessibilityRole="link">
                {segment.value}
              </AppText>
            ) : segment.type === "mention" ? (
              <AppText key={i} variant="body" style={[styles.mention, own && styles.linkOwn]} onPress={() => onMention(segment.value)}>
                {segment.value}
              </AppText>
            ) : (
              segment.value
            ),
          )}
        </AppText>
      ) : null}
    </View>
  );
}

function summaryOf(post: SquarePost): ReactionSummary {
  return (post.reaction as ReactionSummary | undefined) ?? EMPTY_REACTIONS;
}

/**
 * One reaction per member. Tap: 👍 (or take yours back). Long-press: choose
 * 👍 ❤️ 😂 💡 😢 🙏. Shows the most used emojis and the total.
 */
function Heart({ count, summary, onPress, onPick }: { count: number; summary: ReactionSummary; onPress: () => void; onPick: () => void }) {
  const scale = useRef(new Animated.Value(1)).current;
  const top = topReactions(summary);
  const mine = summary.mine ? REACTION_KINDS.find((entry) => entry.kind === summary.mine) : null;
  return (
    <Pressable
      onLongPress={() => { haptic.select(); onPick(); }}
      delayLongPress={300}
      onPress={() => {
        haptic.tap();
        Animated.sequence([
          Animated.spring(scale, { toValue: 1.35, useNativeDriver: true, speed: 50 }),
          Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 20 }),
        ]).start();
        onPress();
      }}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={mine ? `You reacted ${mine.label}. ${count} reactions. Tap to remove, long-press to change` : `React to this post, ${count} so far. Long-press for more reactions`}
      style={[styles.action, mine ? styles.reactedChip : null]}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        {top.length ? <AppText variant="caption">{top.join("")}</AppText> : <Ionicons name="heart-outline" size={15} color={colors.inkMuted} />}
      </Animated.View>
      {count > 0 ? (
        <AppText variant="caption" style={styles.bold}>
          {count}
        </AppText>
      ) : null}
    </Pressable>
  );
}

function Message({
  post,
  grouped,
  own,
  first,
  onReact,
  onPick,
  onAuthor,
  onLongPress,
  onMention,
}: {
  post: SquarePost;
  grouped: boolean;
  own: boolean;
  first: boolean;
  onReact: () => void;
  onPick: () => void;
  onAuthor: () => void;
  onLongPress: () => void;
  onMention: (handle: string) => void;
}) {
  if (post.blocked) {
    return (
      <View style={[styles.row, first && styles.blockedFirst]}>
        <View style={[styles.bubble, styles.bubbleRemoved]}>
          <AppText variant="small" tone="muted" style={styles.italic}>
            {first ? "This discussion was started by a member you blocked." : "Message from a member you blocked"}
          </AppText>
        </View>
      </View>
    );
  }
  if (first) {
    return (
      <Pressable onLongPress={onLongPress} delayLongPress={350} style={[styles.post, styles.opening]} accessibilityHint="Long-press for more actions">
        <View style={styles.postHead}>
          <Pressable onPress={onAuthor} disabled={!post.author.handle} accessibilityRole="link" accessibilityLabel={`${post.author.name}'s profile`}>
            <Avatar name={post.author.name} uri={publicMediaUrl(post.author.avatar_key)} size={36} />
          </Pressable>
          <View style={styles.flex}>
            <View style={styles.nameLine}>
              <AppText variant="small" style={styles.bold} numberOfLines={1} onPress={post.author.handle ? onAuthor : undefined}>
                {post.author.name}
              </AppText>
              {post.author.verified ? <Ionicons name="checkmark-circle" size={14} color={colors.cobalt} accessibilityLabel="Verified" /> : null}
            </View>
            <AppText variant="caption">
              {post.author.handle ? `@${post.author.handle} · ` : ""}
              {relativeTime(post.created_at)}
            </AppText>
          </View>
          <Badge label="Original post" tone="info" />
        </View>
        <RichBody text={post.body} own={false} onMention={onMention} />
        <View style={styles.actions}>
          <Heart count={post.reactions} summary={summaryOf(post)} onPress={onReact} onPick={onPick} />
          <Pressable onPress={onLongPress} hitSlop={8} accessibilityRole="button" accessibilityLabel="More actions" style={styles.action}>
            <Ionicons name="ellipsis-horizontal" size={16} color={colors.inkMuted} />
          </Pressable>
        </View>
      </Pressable>
    );
  }
  if (post.removed) {
    return (
      <View style={[styles.row, own && styles.rowOwn]}>
        <View style={[styles.bubble, styles.bubbleRemoved]}>
          <AppText variant="small" tone="muted" style={styles.italic}>
            Message removed
          </AppText>
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.row, own && styles.rowOwn, grouped && styles.rowGrouped]}>
      {!own ? <View style={styles.avatarSlot}>{grouped ? null : <Pressable onPress={onAuthor} disabled={!post.author.handle} accessibilityRole="link" accessibilityLabel={`${post.author.name}'s profile`}><Avatar name={post.author.name} uri={publicMediaUrl(post.author.avatar_key)} size={30} /></Pressable>}</View> : null}
      <Pressable onLongPress={onLongPress} delayLongPress={300} style={[styles.bubble, own ? styles.bubbleOwn : styles.bubbleOther]} accessibilityHint="Long-press to reply, copy, share or report">
        {!own && !grouped ? (
          <View style={styles.nameLine}>
            <AppText variant="caption" tone="accent" style={styles.bold} numberOfLines={1} onPress={post.author.handle ? onAuthor : undefined}>
              {post.author.name}
            </AppText>
            {post.author.verified ? <Ionicons name="checkmark-circle" size={12} color={colors.cobalt} accessibilityLabel="Verified" /> : null}
          </View>
        ) : null}
        <RichBody text={post.body} own={own} onMention={onMention} />
        <View style={styles.bubbleFoot}>
          <AppText variant="caption" tone={own ? "inverseMuted" : "muted"} style={styles.time}>
            {new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", hour: "numeric", minute: "2-digit" }).format(new Date(post.created_at))}
          </AppText>
        </View>
      </Pressable>
      <View style={styles.sideHeart}>
        <Heart count={post.reactions} summary={summaryOf(post)} onPress={onReact} onPick={onPick} />
      </View>
    </View>
  );
}

function PollCard({ poll, open, signedIn, onVote, voting, onSignIn }: { poll: SquarePoll; open: boolean; signedIn: boolean; onVote: (optionId: string) => void; voting: string | null; onSignIn: () => void }) {
  const closed = !open || (poll.closes_at ? new Date(poll.closes_at).getTime() <= Date.now() : false);
  const showResults = closed || Boolean(poll.myChoice);
  const percents = pollPercents(poll.options.map((o) => o.votes));
  const total = poll.options.reduce((sum, o) => sum + o.votes, 0);
  return (
    <View style={styles.poll}>
      <View style={styles.pollHead}>
        <Ionicons name="stats-chart" size={16} color={colors.royalSteel} />
        <AppText variant="label" tone="accent">
          Poll
        </AppText>
      </View>
      <AppText variant="subtitle">{poll.question}</AppText>
      {poll.options.map((option, i) =>
        showResults ? (
          <View key={option.id} style={styles.pollResult} accessible accessibilityLabel={`${option.label}: ${option.votes} votes, ${percents[i]} percent${poll.myChoice === option.id ? ", your choice" : ""}`}>
            <View style={[styles.pollBar, { width: `${percents[i] ?? 0}%` }, poll.myChoice === option.id && styles.pollBarMine]} />
            <AppText variant="small" style={[styles.flex, poll.myChoice === option.id && styles.bold]}>
              {option.label}
              {poll.myChoice === option.id ? "  ✓" : ""}
            </AppText>
            <AppText variant="small" style={styles.bold}>
              {percents[i]}%
            </AppText>
          </View>
        ) : (
          <Pressable
            key={option.id}
            onPress={() => (signedIn ? onVote(option.id) : onSignIn())}
            disabled={Boolean(voting)}
            style={({ pressed }) => [styles.pollOption, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Vote for ${option.label}`}
          >
            <Ionicons name={voting === option.id ? "hourglass-outline" : "radio-button-off"} size={18} color={colors.royalSteel} />
            <AppText variant="body" style={styles.flex}>
              {option.label}
            </AppText>
          </Pressable>
        ),
      )}
      <AppText variant="caption" tone="muted">
        {total} {total === 1 ? "vote" : "votes"} · totals only; ballots are private{closed ? " · voting closed" : !signedIn ? " · sign in to vote" : ""}
      </AppText>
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
      void showDialog({ title: "Thank you", message: "Moderators will review this post.", icon: "checkmark-circle", tone: "success" });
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
    <Sheet visible={Boolean(postId)} onClose={close} title="Report this post" subtitle="Reports are private. Choose the reason that fits best.">
      <View style={styles.sheetBody}>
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
        <TextInput value={note} onChangeText={setNote} placeholder="Add a note (optional)" placeholderTextColor={colors.silver} maxLength={NOTE_MAX} multiline style={styles.noteInput} />
        {report.isError ? (
          <AppText variant="small" tone="danger">
            {errorMessage(report.error)}
          </AppText>
        ) : null}
        <Button label="Send report" onPress={() => report.mutate()} disabled={!reason} loading={report.isPending} fullWidth />
      </View>
    </Sheet>
  );
}

export default function ThreadScreen() {
  const { slug: rawSlug } = useLocalSearchParams<{ slug: string }>();
  const slug = typeof rawSlug === "string" ? rawSlug : "";
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const session = useAuth((s) => s.session);
  const userId = session?.user.id ?? null;
  const gate = useAuthGate();
  const router = useRouter();
  const listRef = useRef<FlatList<ChatItem>>(null);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const nearBottom = useRef(true);
  const [reporting, setReporting] = useState<string | null>(null);
  const [actionsFor, setActionsFor] = useState<SquarePost | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [unseen, setUnseen] = useState(0);
  const [voting, setVoting] = useState<string | null>(null);
  const [picking, setPicking] = useState<SquarePost | null>(null);

  const hydrate = useSquareStore((s) => s.hydrate);
  const drafts = useSquareStore((s) => s.drafts);
  const setDraftFor = useSquareStore((s) => s.setDraft);
  const saved = useSquareStore((s) => s.saved);
  const toggleSaved = useSquareStore((s) => s.toggleSaved);

  const thread = useQuery({ queryKey: ["thread", slug], queryFn: () => fetchThreadBySlug(slug), enabled: Boolean(slug) });
  const threadId = thread.data?.id;
  const poll = useQuery({ queryKey: ["thread-poll", threadId, userId], queryFn: () => fetchPoll(threadId!, userId), enabled: Boolean(threadId), staleTime: 60_000 });
  const intent = `/thread/${encodeURIComponent(slug)}`;
  const draft = threadId ? drafts[threadId] ?? "" : "";
  const setDraft = (text: string) => {
    if (threadId) setDraftFor(threadId, text);
  };
  const isSaved = threadId ? saved.includes(threadId) : false;

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Unread tracking — same marker the website sets; once on open and once on leave.
  useEffect(() => {
    if (!threadId || !userId || thread.data?.state !== "open") return;
    void markThreadRead(threadId).then(() => client.invalidateQueries({ queryKey: ["square", "unread"] }));
    return () => {
      void markThreadRead(threadId).then(() => client.invalidateQueries({ queryKey: ["square", "unread"] }));
    };
  }, [client, thread.data?.state, threadId, userId]);

  const scrollToEnd = useCallback((animated = true) => {
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated }));
    setUnseen(0);
  }, []);

  const { hereNow } = useThreadLive(threadId, slug, (_postId, authorId) => {
    if (authorId && authorId === userId) return;
    if (nearBottom.current) scrollToEnd();
    else setUnseen((n) => n + 1);
  });

  const send = async (body: string, retryId?: string) => {
    if (!threadId || !userId) return;
    const id = retryId ?? `pending-${Date.now()}`;
    haptic.tap();
    setPending((list) => (retryId ? list.map((p) => (p.id === id ? { ...p, status: "sending" } : p)) : [...list, { id, body, status: "sending", at: new Date().toISOString() }]));
    if (!retryId) setDraft("");
    scrollToEnd();
    try {
      await replyToThread(threadId, userId, body);
      await client.invalidateQueries({ queryKey: ["thread", slug] });
      setPending((list) => list.filter((p) => p.id !== id));
      void client.invalidateQueries({ queryKey: ["square"] });
      scrollToEnd();
    } catch (error) {
      haptic.error();
      setPending((list) => list.map((p) => (p.id === id ? { ...p, status: "failed" } : p)));
      showToast(errorMessage(error), { icon: "alert-circle-outline" });
    }
  };

  const setPostReaction = (postId: string, summary: ReactionSummary) =>
    client.setQueryData(["thread", slug], (old: typeof thread.data) =>
      old ? { ...old, posts: safePosts(old.posts).map((p) => (p.id === postId ? { ...p, reaction: summary, reactions: reactionTotal(summary) } : p)) } : old,
    );
  const react = useMutation({
    // `kind` null = tap: 👍, or take back whatever you reacted with.
    mutationFn: ({ postId, kind }: { postId: string; kind: ReactionKind | null; current: ReactionSummary }) => reactToPost(postId, kind),
    onMutate: ({ postId, kind, current }) => {
      setPostReaction(postId, applyReaction(current, kind ?? current.mine ?? "support"));
    },
    onSuccess: (summary, { postId }) => setPostReaction(postId, summary),
    onError: (error) => {
      void client.invalidateQueries({ queryKey: ["thread", slug] });
      void showDialog({ title: "Couldn’t save that", message: errorMessage(error), icon: "alert-circle", tone: "danger" });
    },
  });

  const vote = async (optionId: string) => {
    if (!poll.data || voting) return;
    setVoting(optionId);
    try {
      await voteInPoll(poll.data.id, optionId);
      haptic.success();
      await poll.refetch();
    } catch (error) {
      haptic.error();
      showToast(errorMessage(error), { icon: "alert-circle-outline" });
      void poll.refetch();
    } finally {
      setVoting(null);
    }
  };

  // Shape-checked: a malformed post from an old cache or the server is skipped, never a crash.
  const blockList = useBlockList();
  const blocked = blockList.ids;
  // Messages only appear once the block list is known (loading rows until then), so a
  // blocked member never flashes up and nobody else is wrongly shown as blocked.
  const posts = useMemo(() => markBlocked(safePosts(thread.data?.posts), blocked), [thread.data?.posts, blocked]);
  const items = useMemo(() => withDaySeparators(posts.slice(1)), [posts]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    nearBottom.current = contentSize.height - (contentOffset.y + layoutMeasurement.height) < 160;
    if (nearBottom.current && unseen) setUnseen(0);
  };

  const quote = (post: SquarePost) => {
    if (!gate(intent)) return;
    setDraft(buildQuote(post.author.name, post.body) + draft);
    setTimeout(() => inputRef.current?.focus(), 250);
  };
  // Tapping an @mention opens that member's profile (as on the website).
  const mention = (handle: string) => openMember(handle);
  const openMember = (handle: string | null | undefined) => {
    const clean = cleanHandle(handle);
    if (clean) router.push(`/member/${clean}` as Href);
  };
  const tapReact = (post: SquarePost) => {
    if (!gate(intent)) return;
    const current = summaryOf(post);
    react.mutate({ postId: post.id, kind: current.mine ? current.mine : "support", current });
  };
  const pick = (post: SquarePost, kind: ReactionKind) => {
    setPicking(null);
    haptic.tap();
    react.mutate({ postId: post.id, kind, current: summaryOf(post) });
  };
  const share = () => {
    if (!thread.data) return;
    openShare({ title: thread.data.title, url: siteLink(`/forum/thread/${encodeURIComponent(thread.data.slug)}`), text: `Join the conversation on EPE LAWA's Village Square: ${thread.data.title}` });
  };

  if (thread.data === null) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
        <DetailHeader title="Discussion" />
        <EmptyState icon="chatbubbles-outline" title="Discussion not found" note="It may have been removed by moderators, or the link is incomplete." actionLabel="Go back" onAction={goBack} />
      </View>
    );
  }
  if (!thread.data || !blockList.ready) {
    return (
      <View style={[styles.screen, styles.pad, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
        <DetailHeader title="Discussion" />
        {thread.isError ? <ErrorState error={thread.error} onRetry={() => void thread.refetch()} /> : [0, 1, 2].map((i) => <SkeletonRow key={i} height={120} />)}
      </View>
    );
  }

  const detail = thread.data;
  const open = detail.state === "open";
  const opening = posts[0];
  const replies = Math.max(0, posts.length - 1);

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <DetailHeader
        title={detail.title}
        right={
          <View style={styles.headerActions}>
            <IconButton
              icon={isSaved ? "bookmark" : "bookmark-outline"}
              label={isSaved ? "Remove from saved" : "Save discussion"}
              tone="light"
              onPress={() => {
                if (!threadId) return;
                const now = toggleSaved(threadId);
                haptic.select();
                showToast(now ? "Saved — find it under Saved in the Square" : "Removed from saved", { icon: now ? "bookmark" : "bookmark-outline" });
              }}
            />
            <IconButton icon="share-social-outline" label="Share discussion" tone="light" onPress={share} />
          </View>
        }
      />
      <FlatList<ChatItem>
        ref={listRef}
        data={items}
        keyExtractor={(item) => item.key}
        onScroll={onScroll}
        scrollEventThrottle={64}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.list, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md }]}
        ListHeaderComponent={
          <View style={styles.header}>
            {detail.category_label ? (
              <AppText variant="label" tone="accent">
                {detail.category_label}
              </AppText>
            ) : null}
            <AppText variant="headline" accessibilityRole="header">
              {detail.title}
            </AppText>
            <View style={styles.metaRow}>
              <AppText variant="caption">
                Started {relativeTime(detail.created_at)} · {replies === 1 ? "1 reply" : `${replies} replies`}
              </AppText>
              {hereNow > 1 ? (
                <View style={styles.here} accessibilityLabel={`${hereNow} people reading now`}>
                  <View style={styles.hereDot} />
                  <AppText variant="caption" style={styles.hereText}>
                    {hereNow} here now
                  </AppText>
                </View>
              ) : null}
            </View>
            {!open ? (
              <View style={styles.locked}>
                <Ionicons name="lock-closed" size={14} color={colors.warning} />
                <AppText variant="small" style={{ color: colors.warning }}>
                  This discussion is locked. Replies are closed.
                </AppText>
              </View>
            ) : null}
            {opening ? (
              <RowBoundary name="thread-opening">
                <Message post={opening} grouped={false} own={false} first onReact={() => tapReact(opening)} onPick={() => { if (gate(intent)) setPicking(opening); }}
                  onAuthor={() => openMember(opening.author.handle)} onLongPress={() => setActionsFor(opening)} onMention={mention} />
              </RowBoundary>
            ) : null}
            {poll.data ? <PollCard poll={poll.data} open={open} signedIn={Boolean(session)} onVote={(id) => void vote(id)} voting={voting} onSignIn={() => gate(intent)} /> : null}
            {replies === 0 ? (
              <View style={styles.firstReply}>
                <Ionicons name="chatbubble-ellipses-outline" size={22} color={colors.royalSteel} />
                <AppText variant="small" tone="soft" style={styles.flex}>
                  {open ? "No replies yet — be the first to answer. Long-press any message to quote it." : "No replies were posted before this discussion was locked."}
                </AppText>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) =>
          item.kind === "day" ? (
            <View style={styles.day}>
              <AppText variant="caption" style={styles.dayText}>
                {item.label}
              </AppText>
            </View>
          ) : (
            <RowBoundary name="thread-post">
              <Message
                post={item.post}
                grouped={item.grouped}
                own={Boolean(userId && item.post.author_id === userId)}
                first={false}
                onReact={() => tapReact(item.post)}
                onPick={() => { if (gate(intent)) setPicking(item.post); }}
                onAuthor={() => openMember(item.post.author.handle)}
                onLongPress={() => {
                  haptic.select();
                  setActionsFor(item.post);
                }}
                onMention={mention}
              />
            </RowBoundary>
          )
        }
        ListFooterComponent={
          pending.length ? (
            <View style={styles.pendingWrap}>
              {pending.map((p) => (
                <Pressable
                  key={p.id}
                  disabled={p.status === "sending"}
                  onPress={() => void send(p.body, p.id)}
                  onLongPress={() => setPending((list) => list.filter((x) => x.id !== p.id))}
                  style={[styles.row, styles.rowOwn]}
                  accessibilityRole="button"
                  accessibilityLabel={p.status === "failed" ? "Not sent. Tap to retry, long-press to delete" : "Sending"}
                >
                  <View style={[styles.bubble, styles.bubbleOwn, p.status === "failed" ? styles.bubbleFailed : styles.bubbleSending]}>
                    <AppText variant="body" tone="inverse">
                      {p.body}
                    </AppText>
                    <View style={styles.bubbleFoot}>
                      <Ionicons name={p.status === "failed" ? "alert-circle" : "time-outline"} size={12} color={colors.white} />
                      <AppText variant="caption" tone="inverseMuted">
                        {p.status === "failed" ? "Not sent · tap to retry" : "Sending…"}
                      </AppText>
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : undefined
        }
      />

      {unseen > 0 ? (
        <Pressable onPress={() => scrollToEnd()} style={styles.jump} accessibilityRole="button" accessibilityLabel={`${unseen} new messages. Jump to latest`}>
          <Ionicons name="arrow-down" size={14} color={colors.white} />
          <AppText variant="small" tone="inverse" style={styles.bold}>
            {unseen === 1 ? "1 new message" : `${unseen} new messages`}
          </AppText>
        </Pressable>
      ) : null}

      <View style={[styles.composer, { paddingBottom: insets.bottom + spacing.sm }]}>
        {!open ? (
          <AppText variant="small" tone="muted" style={styles.center}>
            Replies are closed on locked discussions.
          </AppText>
        ) : session ? (
          <>
            {splitQuote(draft).quote ? (
              <View style={styles.replyingTo}>
                <Ionicons name="return-down-forward" size={14} color={colors.royalSteel} />
                <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.flex}>
                  Quoting {splitQuote(draft).quote}
                </AppText>
                <Pressable onPress={() => setDraft(splitQuote(draft).text)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Remove quote">
                  <Ionicons name="close" size={16} color={colors.inkMuted} />
                </Pressable>
              </View>
            ) : null}
            <View style={styles.inputRow}>
              <TextInput
                ref={inputRef}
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
                onPress={() => void send(draft.trim())}
                disabled={!draft.trim()}
                accessibilityRole="button"
                accessibilityLabel="Send reply"
                style={[styles.send, !draft.trim() && styles.sendOff]}
              >
                <Ionicons name="send" size={18} color={colors.white} />
              </Pressable>
            </View>
            {draft.length > BODY_MAX - 500 ? (
              <AppText variant="caption" tone="muted">
                {BODY_MAX - draft.length} characters left
              </AppText>
            ) : null}
          </>
        ) : (
          <Button label="Sign in to join the conversation" icon="log-in-outline" onPress={() => gate(intent)} fullWidth />
        )}
      </View>

      <Sheet visible={Boolean(picking)} onClose={() => setPicking(null)} title="React" subtitle="One reaction per member. Tap yours again to remove it.">
        <View style={styles.pickerRow}>
          {REACTION_KINDS.map((entry) => {
            const current = picking ? summaryOf(picking) : EMPTY_REACTIONS;
            const chosen = current.mine === entry.kind;
            return (
              <Pressable key={entry.kind} onPress={() => picking && pick(picking, entry.kind)} accessibilityRole="button" accessibilityState={{ selected: chosen }} accessibilityLabel={`${entry.label}${current.counts[entry.kind] ? `, ${current.counts[entry.kind]}` : ""}`} style={({ pressed }) => [styles.pickerItem, chosen && styles.pickerChosen, pressed && styles.pressedSoft]}>
                <AppText style={styles.pickerEmoji}>{entry.emoji}</AppText>
                <AppText variant="caption">{current.counts[entry.kind] ? current.counts[entry.kind] : entry.label}</AppText>
              </Pressable>
            );
          })}
        </View>
      </Sheet>

      <Sheet visible={Boolean(actionsFor)} onClose={() => setActionsFor(null)} title={actionsFor ? actionsFor.author.name : undefined} subtitle={actionsFor ? relativeTime(actionsFor.created_at) : undefined}>
        <View style={styles.sheetBody}>
          {actionsFor && !actionsFor.removed && session ? (
            <View style={styles.pickerRow}>
              {REACTION_KINDS.map((entry) => (
                <Pressable key={entry.kind} onPress={() => { const post = actionsFor; setActionsFor(null); if (post) pick(post, entry.kind); }} accessibilityRole="button" accessibilityLabel={`React ${entry.label}`} style={({ pressed }) => [styles.pickerItem, summaryOf(actionsFor).mine === entry.kind && styles.pickerChosen, pressed && styles.pressedSoft]}>
                  <AppText style={styles.pickerEmoji}>{entry.emoji}</AppText>
                </Pressable>
              ))}
            </View>
          ) : null}
          {actionsFor?.author.handle ? (
            <Button
              label={`View ${actionsFor.author.name}'s profile`}
              icon="person-circle-outline"
              variant="secondary"
              fullWidth
              onPress={() => {
                const handle = actionsFor.author.handle;
                setActionsFor(null);
                openMember(handle);
              }}
            />
          ) : null}
          {open ? (
            <Button
              label="Reply with quote"
              icon="return-down-forward"
              variant="secondary"
              fullWidth
              onPress={() => {
                const post = actionsFor;
                setActionsFor(null);
                if (post) quote(post);
              }}
            />
          ) : null}
          <Button
            label="Copy text"
            icon="copy-outline"
            variant="secondary"
            fullWidth
            onPress={() => {
              const body = actionsFor?.body ?? "";
              setActionsFor(null);
              void Clipboard.setStringAsync(splitQuote(body).text || body).then(() => showToast("Copied", { icon: "copy-outline" }));
            }}
          />
          <Button
            label="Share discussion"
            icon="share-social-outline"
            variant="secondary"
            fullWidth
            onPress={() => {
              setActionsFor(null);
              share();
            }}
          />
          {actionsFor && actionsFor.author_id === userId && !actionsFor.removed ? (
            <Button
              label="Delete my message"
              icon="trash-outline"
              variant="ghost"
              fullWidth
              onPress={() => {
                const post = actionsFor;
                setActionsFor(null);
                void (async () => {
                  if (!post || !(await confirmDialog({ title: "Delete your message?", message: "The text will be removed and replaced with a message tombstone. This cannot be undone.", confirmLabel: "Delete", destructive: true, icon: "trash-outline" }))) return;
                  try {
                    await deleteOwnPost(post.id);
                    await client.invalidateQueries({ queryKey: ["thread", slug] });
                    void client.invalidateQueries({ queryKey: ["square"] });
                    showToast("Your message was removed", { icon: "checkmark-circle" });
                  } catch (error) {
                    showToast(errorMessage(error), { icon: "alert-circle-outline" });
                  }
                })();
              }}
            />
          ) : null}
          {actionsFor && actionsFor.author_id !== userId ? (
            <Button
              label="Report"
              icon="flag-outline"
              variant="ghost"
              fullWidth
              onPress={() => {
                const id = actionsFor.id;
                setActionsFor(null);
                if (gate(intent)) setReporting(id);
              }}
            />
          ) : null}
          {actionsFor && actionsFor.author_id && actionsFor.author_id !== userId ? (
            <Button
              label={`Block ${actionsFor.author.name}`}
              icon="ban-outline"
              variant="ghost"
              fullWidth
              onPress={() => {
                const post = actionsFor;
                setActionsFor(null);
                if (!post?.author_id || !gate(intent) || !userId) return;
                const memberId = post.author_id;
                void (async () => {
                  const ok = await confirmDialog({
                    title: `Block ${post.author.name}?`,
                    message: "You won't see their discussions or messages in the Village Square. They aren't told. You can unblock them any time in Account → Blocked members. To flag a harmful post to moderators, use Report too.",
                    confirmLabel: "Block",
                    destructive: true,
                    icon: "ban-outline",
                  });
                  if (!ok) return;
                  try {
                    await blockMember(userId, memberId);
                    // Hidden straight away, even if the refetch below fails.
                    rememberBlock(client, userId, memberId);
                    void client.invalidateQueries({ queryKey: BLOCKS_QUERY_KEY });
                    haptic.success();
                    showToast(`${post.author.name} is blocked`, { icon: "ban-outline" });
                  } catch (error) {
                    showToast(errorMessage(error), { icon: "alert-circle-outline" });
                  }
                })();
              }}
            />
          ) : null}
        </View>
      </Sheet>
      <ReportSheet postId={reporting} onClose={() => setReporting(null)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  italic: { fontStyle: "italic" },
  center: { textAlign: "center" },
  pressed: { opacity: 0.85 },
  blockedFirst: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  headerActions: { flexDirection: "row", gap: spacing.xs },
  list: { paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
  header: { gap: spacing.sm, marginBottom: spacing.md, paddingHorizontal: spacing.xs },
  metaRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, flexWrap: "wrap" },
  here: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: colors.successSoft, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  hereDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.success },
  hereText: { color: colors.success, fontWeight: "700" },
  locked: { flexDirection: "row", alignItems: "center", gap: spacing.xs, backgroundColor: colors.warningSoft, padding: spacing.sm, borderRadius: radius.sm },
  post: { backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, marginTop: spacing.sm },
  opening: { borderColor: colors.iceBlue, borderWidth: 1 },
  postHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  nameLine: { flexDirection: "row", alignItems: "center", gap: 4 },
  actions: { flexDirection: "row", gap: spacing.xl },
  action: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 28 },
  reactedChip: { backgroundColor: colors.mist, borderRadius: radius.pill, paddingHorizontal: 6 },
  pickerRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: spacing.sm, paddingVertical: spacing.sm },
  pickerItem: { alignItems: "center", justifyContent: "center", minWidth: 48, minHeight: 56, paddingHorizontal: spacing.xs, borderRadius: radius.md, gap: 2 },
  pickerChosen: { backgroundColor: colors.mist, borderWidth: 1, borderColor: colors.cobalt },
  pickerEmoji: { fontSize: 26, lineHeight: 32 },
  pressedSoft: { opacity: 0.7 },
  firstReply: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.mist, borderRadius: radius.md, padding: spacing.md },
  day: { alignSelf: "center", backgroundColor: colors.mist, paddingHorizontal: spacing.md, paddingVertical: 3, borderRadius: 10, marginVertical: spacing.md },
  dayText: { fontWeight: "700", color: colors.inkSoft },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 6, marginTop: spacing.sm },
  rowOwn: { justifyContent: "flex-end" },
  rowGrouped: { marginTop: 3 },
  avatarSlot: { width: 30 },
  bubble: { maxWidth: "78%", borderRadius: 18, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: 2 },
  bubbleOther: { backgroundColor: colors.white, borderBottomLeftRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  bubbleOwn: { backgroundColor: colors.royalSteel, borderBottomRightRadius: 6 },
  bubbleRemoved: { backgroundColor: colors.mist },
  bubbleSending: { opacity: 0.7 },
  bubbleFailed: { backgroundColor: colors.danger },
  bubbleFoot: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4 },
  time: { fontSize: 10 },
  sideHeart: { paddingBottom: 4 },
  bodyWrap: { gap: 4 },
  quote: { borderLeftWidth: 3, borderLeftColor: colors.royalSteel, backgroundColor: colors.cloud, borderRadius: 6, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  quoteOwn: { borderLeftColor: colors.white, backgroundColor: "rgba(255,255,255,0.14)" },
  link: { color: colors.cobalt, textDecorationLine: "underline" },
  linkOwn: { color: colors.white, textDecorationLine: "underline" },
  mention: { color: colors.royalSteel, fontWeight: "700" },
  poll: { backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  pollHead: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  pollOption: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.cloud, minHeight: 48 },
  pollResult: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.cloud, overflow: "hidden", minHeight: 44 },
  pollBar: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: colors.mist },
  pollBarMine: { backgroundColor: colors.iceBlue },
  pendingWrap: { gap: 2 },
  jump: { position: "absolute", alignSelf: "center", bottom: 110, flexDirection: "row", alignItems: "center", gap: spacing.xs, backgroundColor: colors.navy, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: 20 },
  composer: { backgroundColor: colors.white, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  replyingTo: { flexDirection: "row", alignItems: "center", gap: spacing.xs, backgroundColor: colors.mist, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 6 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  input: { flex: 1, maxHeight: 140, minHeight: 44, backgroundColor: colors.cloud, borderRadius: 22, paddingHorizontal: spacing.lg, paddingTop: 12, paddingBottom: 12, fontSize: 15, color: colors.ink },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.royalSteel, alignItems: "center", justifyContent: "center" },
  sendOff: { backgroundColor: colors.silver },
  sheetBody: { gap: spacing.sm },
  reasons: { gap: spacing.xs },
  reason: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.cloud },
  reasonOn: { backgroundColor: colors.mist },
  noteInput: { minHeight: 72, backgroundColor: colors.cloud, borderRadius: radius.md, padding: spacing.md, fontSize: 15, color: colors.ink, textAlignVertical: "top" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
