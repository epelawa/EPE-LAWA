/**
 * Likes and the comment thread under a story, the same conversation readers
 * see on the website. Anyone can read; members like, comment, reply, mark
 * comments helpful, edit or delete their own, and report others privately.
 * Members stay anonymous ("Community member"), as on the website.
 */
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { TextField } from "../../components/ui/text-field";
import { Chip } from "../../components/ui/chip";
import { Sheet } from "../../components/ui/sheet";
import { confirmDialog, showToast } from "../../components/ui/dialog";
import { relativeTime } from "../../lib/dates";
import { haptic } from "../../lib/haptics";
import { useAuthGate } from "../../lib/auth-intent";
import { useAuth } from "../../stores/auth";
import {
  COMMENT_MAX, REPORT_REASONS, commentAction, commentAuthor, fetchCommentThread, fetchLikeTotal, fetchReaderState,
  type CommentThread, type ReaderState, type StoryComment,
} from "./comments";

const PAGE = 10;

export function CommentSection({ articleId, slug }: { articleId: string; slug: string }) {
  const session = useAuth((state) => state.session);
  const token = session?.access_token ?? null;
  const userId = session?.user.id ?? null;
  const gate = useAuthGate();
  const queryClient = useQueryClient();
  const threadKey = ["story-comments", articleId] as const;
  const readerKey = ["story-reader", articleId, userId] as const;
  const [shown, setShown] = useState(PAGE);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const thread = useQuery({ queryKey: threadKey, queryFn: () => fetchCommentThread(articleId), staleTime: 30_000 });
  const visibleIds = thread.data ? [...thread.data.top, ...Object.values(thread.data.replies).flat()].filter((c) => c.state === "visible").map((c) => c.id) : [];
  const reader = useQuery({
    queryKey: readerKey,
    enabled: Boolean(token) && thread.isSuccess,
    queryFn: () => fetchReaderState(token!, articleId, visibleIds),
    staleTime: 30_000,
  });
  const likeTotal = useQuery({ queryKey: ["story-likes", articleId], queryFn: () => fetchLikeTotal(articleId), enabled: !token, staleTime: 60_000 });
  const own = new Set(reader.data?.ownIds ?? []);
  const voted = new Set(reader.data?.votedIds ?? []);
  const liked = reader.data?.liked ?? false;
  const likes = token ? reader.data?.likes ?? 0 : likeTotal.data ?? 0;
  const intent = `/article/${slug}`;

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: threadKey });
    await queryClient.invalidateQueries({ queryKey: ["story-reader", articleId] });
  };

  /** Run a member action; on success optionally refresh, toast the server's sentence. */
  const act = async (id: string, action: string, payload: Record<string, unknown>, options: { refresh?: boolean; toast?: boolean } = {}) => {
    if (!token) { gate(intent); return null; }
    setBusy(id);
    try {
      const result = await commentAction<Record<string, unknown>>(token, action, { slug, ...payload });
      if (options.refresh !== false) await refreshAll();
      if (options.toast !== false && typeof result.message === "string") showToast(result.message, { icon: "checkmark-circle" });
      return result;
    } catch (error) {
      showToast(error instanceof Error ? error.message : "That did not go through.", { icon: "alert-circle" });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const like = useMutation({
    mutationFn: () => commentAction<{ liked: boolean; likes: number }>(token!, "like", { articleId, slug }),
    onMutate: async () => {
      haptic.select();
      await queryClient.cancelQueries({ queryKey: readerKey });
      const before = queryClient.getQueryData<ReaderState>(readerKey);
      if (before) queryClient.setQueryData<ReaderState>(readerKey, { ...before, liked: !before.liked, likes: Math.max(0, before.likes + (before.liked ? -1 : 1)) });
      return { before };
    },
    onError: (error, _vars, context) => {
      if (context?.before) queryClient.setQueryData(readerKey, context.before);
      showToast(error instanceof Error ? error.message : "That did not go through.", { icon: "alert-circle" });
    },
    onSuccess: (data) => {
      queryClient.setQueryData<ReaderState>(readerKey, (current) => (current ? { ...current, liked: data.liked === true, likes: data.likes ?? current.likes } : current));
    },
  });

  const vote = async (comment: StoryComment) => {
    haptic.select();
    const result = await act(comment.id, "vote", { commentId: comment.id }, { refresh: false, toast: false });
    if (!result) return;
    queryClient.setQueryData<CommentThread>(threadKey, (current) => (current ? { ...current, votes: { ...current.votes, [comment.id]: Number(result.count ?? 0) } } : current));
    queryClient.setQueryData<ReaderState>(readerKey, (current) => {
      if (!current) return current;
      const ids = new Set(current.votedIds);
      if (result.voted) ids.add(comment.id); else ids.delete(comment.id);
      return { ...current, votedIds: [...ids] };
    });
  };

  const remove = async (comment: StoryComment) => {
    const noun = comment.parent_id ? "reply" : "comment";
    const ok = await confirmDialog({ title: `Delete your ${noun}?`, message: "Replies stay in the thread, but your words are removed for everyone. This cannot be undone.", confirmLabel: "Delete", destructive: true, icon: "trash-outline" });
    if (ok) await act(comment.id, "delete", { commentId: comment.id });
  };

  const total = thread.data?.visibleCount ?? 0;
  const top = thread.data?.top ?? [];

  return (
    <View style={styles.wrap} accessibilityLabel="Comments">
      <View style={styles.header}>
        <AppText variant="title" style={styles.flex}>Comments{total ? ` (${total})` : ""}</AppText>
        <Pressable
          onPress={() => { if (!token) { gate(intent); return; } like.mutate(); }}
          disabled={like.isPending}
          accessibilityRole="button"
          accessibilityState={{ selected: liked }}
          accessibilityLabel={`${liked ? "Unlike" : "Like"} this story. ${likes} ${likes === 1 ? "like" : "likes"}`}
          style={({ pressed }) => [styles.likeButton, liked && styles.likeOn, pressed && styles.pressed]}
          hitSlop={6}
        >
          <Ionicons name={liked ? "heart" : "heart-outline"} size={18} color={liked ? colors.white : colors.danger} />
          <AppText variant="small" tone={liked ? "inverse" : "default"} style={styles.bold}>{likes ? likes.toLocaleString() : "Like"}</AppText>
        </Pressable>
      </View>
      <AppText variant="caption">Keep it kind and on topic. Comments follow the community guidelines; members appear as “Community member”.</AppText>

      {!token ? (
        <View style={styles.cta}>
          <AppText variant="body" style={styles.flex}>Sign in to like, comment and reply.</AppText>
          <Button label="Sign in" size="sm" onPress={() => gate(intent)} />
        </View>
      ) : reader.data && !reader.data.canPost ? (
        <View style={styles.cta}><AppText variant="small" tone="muted">Confirm your email address to comment. Check your inbox for the link.</AppText></View>
      ) : (
        <Composer
          key="new"
          label="Add a comment"
          busy={busy === "new"}
          onSubmit={async (body) => Boolean(await act("new", "post", { articleId, body }))}
        />
      )}

      {thread.isPending ? <AppText variant="small" tone="muted">Loading comments…</AppText> : null}
      {thread.isError ? (
        <Pressable onPress={() => void thread.refetch()} accessibilityRole="button" style={styles.cta}>
          <AppText variant="small" tone="muted" style={styles.flex}>Comments didn’t load. Tap to try again.</AppText>
          <Ionicons name="refresh" size={16} color={colors.royalSteel} />
        </Pressable>
      ) : null}
      {thread.isSuccess && top.length === 0 ? <AppText variant="small" tone="muted">No comments yet. Start the conversation.</AppText> : null}

      {top.slice(0, shown).map((comment) => (
        <View key={comment.id} style={styles.card}>
          <CommentBody
            comment={comment}
            mine={own.has(comment.id)}
            voted={voted.has(comment.id)}
            votes={thread.data?.votes[comment.id] ?? 0}
            busy={busy === comment.id}
            editing={editing === comment.id}
            onVote={() => void vote(comment)}
            onReply={comment.state === "visible" ? () => { if (gate(intent)) setReplyTo(replyTo === comment.id ? null : comment.id); } : undefined}
            onEdit={() => setEditing(comment.id)}
            onCancelEdit={() => setEditing(null)}
            onSave={async (body) => { const ok = Boolean(await act(comment.id, "edit", { commentId: comment.id, body })); if (ok) setEditing(null); return ok; }}
            onDelete={() => void remove(comment)}
            onReport={() => { if (gate(intent)) setReporting(comment.id); }}
          />
          {(thread.data?.replies[comment.id] ?? []).length ? (
            <View style={styles.replies}>
              {(thread.data?.replies[comment.id] ?? []).map((item) => (
                <CommentBody
                  key={item.id}
                  comment={item}
                  mine={own.has(item.id)}
                  voted={voted.has(item.id)}
                  votes={thread.data?.votes[item.id] ?? 0}
                  busy={busy === item.id}
                  editing={editing === item.id}
                  onVote={() => void vote(item)}
                  onEdit={() => setEditing(item.id)}
                  onCancelEdit={() => setEditing(null)}
                  onSave={async (body) => { const ok = Boolean(await act(item.id, "edit", { commentId: item.id, body })); if (ok) setEditing(null); return ok; }}
                  onDelete={() => void remove(item)}
                  onReport={() => { if (gate(intent)) setReporting(item.id); }}
                />
              ))}
            </View>
          ) : null}
          {replyTo === comment.id && token ? (
            <Composer
              key={`reply-${comment.id}`}
              label="Your reply"
              autoFocus
              busy={busy === `reply-${comment.id}`}
              onCancel={() => setReplyTo(null)}
              onSubmit={async (body) => {
                const ok = Boolean(await act(`reply-${comment.id}`, "post", { articleId, parentId: comment.id, body }));
                if (ok) setReplyTo(null);
                return ok;
              }}
            />
          ) : null}
        </View>
      ))}
      {top.length > shown ? <Button label={`Show more comments (${top.length - shown})`} variant="secondary" onPress={() => setShown((count) => count + PAGE)} /> : null}

      <ReportSheet
        visible={reporting !== null}
        busy={reporting !== null && busy === reporting}
        onClose={() => setReporting(null)}
        onSend={async (reason, note) => {
          if (!reporting) return;
          const ok = await act(reporting, "report", { commentId: reporting, reason, note }, { refresh: false });
          if (ok) setReporting(null);
        }}
      />
    </View>
  );
}

function Composer({ label, busy, autoFocus, onSubmit, onCancel, initial = "" }: { label: string; busy: boolean; autoFocus?: boolean; initial?: string; onSubmit: (body: string) => Promise<boolean>; onCancel?: () => void }) {
  const [text, setText] = useState(initial);
  const trimmed = text.trim();
  const over = text.length > COMMENT_MAX;
  return (
    <View style={styles.composer}>
      <TextField
        label={label}
        value={text}
        onChangeText={setText}
        multiline
        autoFocus={autoFocus}
        maxLength={COMMENT_MAX + 200}
        placeholder="Share what you know, respectfully"
        hint={text.length > COMMENT_MAX - 400 ? `${text.length.toLocaleString()} / ${COMMENT_MAX.toLocaleString()}` : undefined}
        error={over ? `Keep it under ${COMMENT_MAX.toLocaleString()} characters.` : undefined}
      />
      <View style={styles.row}>
        {onCancel ? <Button label="Cancel" variant="ghost" size="sm" onPress={onCancel} disabled={busy} /> : null}
        <Button
          label={initial ? "Save changes" : "Post"}
          size="sm"
          icon={initial ? "checkmark" : "send"}
          loading={busy}
          disabled={!trimmed || over || busy || (Boolean(initial) && trimmed === initial.trim())}
          onPress={() => void onSubmit(trimmed).then((ok) => { if (ok && !initial) setText(""); })}
        />
      </View>
    </View>
  );
}

function CommentBody(props: {
  comment: StoryComment; mine: boolean; voted: boolean; votes: number; busy: boolean; editing: boolean;
  onVote: () => void; onReply?: () => void; onEdit: () => void; onCancelEdit: () => void; onSave: (body: string) => Promise<boolean>; onDelete: () => void; onReport: () => void;
}) {
  const { comment, mine, voted, votes, busy, editing } = props;
  const noun = comment.parent_id ? "reply" : "comment";
  const meta = [commentAuthor(comment), relativeTime(comment.created_at), comment.state === "visible" && comment.edited_at ? "Edited" : null].filter(Boolean).join(" · ");
  if (comment.state !== "visible") {
    return (
      <View style={styles.item}>
        <AppText variant="caption">{meta}</AppText>
        <AppText variant="small" tone="muted" style={styles.italic}>This {noun} was removed by its author.</AppText>
      </View>
    );
  }
  return (
    <View style={styles.item}>
      <AppText variant="caption">{meta}</AppText>
      {editing ? (
        <Composer label={`Edit your ${noun}`} initial={comment.body} busy={busy} autoFocus onCancel={props.onCancelEdit} onSubmit={props.onSave} />
      ) : (
        <AppText variant="body" selectable>{comment.body}</AppText>
      )}
      {!editing ? (
        <View style={styles.actions}>
          <Action icon={voted ? "thumbs-up" : "thumbs-up-outline"} label={votes ? `Helpful · ${votes}` : "Helpful"} active={voted} onPress={props.onVote} disabled={busy} a11y={`${voted ? "Remove helpful mark" : "Mark helpful"}. ${votes} helpful`} />
          {props.onReply ? <Action icon="chatbubble-outline" label="Reply" onPress={props.onReply} /> : null}
          {mine ? <Action icon="create-outline" label="Edit" onPress={props.onEdit} disabled={busy} /> : null}
          {mine ? <Action icon="trash-outline" label="Delete" onPress={props.onDelete} disabled={busy} danger /> : null}
          {!mine ? <Action icon="flag-outline" label="Report" onPress={props.onReport} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function Action({ icon, label, onPress, active, disabled, danger, a11y }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; active?: boolean; disabled?: boolean; danger?: boolean; a11y?: string }) {
  const tint = danger ? colors.danger : active ? colors.cobalt : colors.royalSteel;
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={a11y ?? label} accessibilityState={{ selected: active, disabled }} hitSlop={6} style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.disabled]}>
      <Ionicons name={icon} size={15} color={tint} />
      <AppText variant="small" style={[styles.bold, { color: tint }]}>{label}</AppText>
    </Pressable>
  );
}

function ReportSheet({ visible, busy, onClose, onSend }: { visible: boolean; busy: boolean; onClose: () => void; onSend: (reason: string, note: string) => Promise<void> }) {
  const [reason, setReason] = useState<string>("");
  const [note, setNote] = useState("");
  return (
    <Sheet visible={visible} onClose={() => { setReason(""); setNote(""); onClose(); }} title="Report this comment" subtitle="Only the moderators see your report." scroll footer={<Button label="Send private report" icon="flag" loading={busy} disabled={!reason || busy} onPress={() => void onSend(reason, note).then(() => { setReason(""); setNote(""); })} />}>
      <View style={styles.sheet}>
        <View style={styles.chips}>
          {REPORT_REASONS.map((item) => <Chip key={item.value} label={item.label} selected={reason === item.value} onPress={() => setReason(item.value)} />)}
        </View>
        <TextField label="Anything else (optional)" value={note} onChangeText={setNote} multiline maxLength={1000} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.xl, gap: spacing.md },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  italic: { fontStyle: "italic" },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.5 },
  likeButton: { flexDirection: "row", alignItems: "center", gap: spacing.xs, minHeight: 40, paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.surface },
  likeOn: { backgroundColor: colors.dangerFill, borderColor: colors.dangerFill },
  cta: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.cloud, borderRadius: radius.lg, padding: spacing.md },
  composer: { gap: spacing.sm },
  row: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm },
  card: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, backgroundColor: colors.surface },
  item: { gap: spacing.xs },
  replies: { marginLeft: spacing.md, paddingLeft: spacing.md, borderLeftWidth: 2, borderLeftColor: colors.mist, gap: spacing.md },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg, paddingTop: spacing.xs },
  action: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 },
  sheet: { gap: spacing.md, paddingBottom: spacing.lg },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
