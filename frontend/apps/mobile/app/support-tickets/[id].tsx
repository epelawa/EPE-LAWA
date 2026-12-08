/**
 * One support ticket: the conversation with the EPE LAWA team, photos (tap to
 * zoom), reply with photos, and "This is solved". Refreshes when the app comes
 * back to the front and every 30 seconds while open, so replies show up even
 * if a push was missed.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { ScrollView as RNScrollView } from "../../src/components/ui/scroll";
import { useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Badge } from "../../src/components/ui/badge";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, Skeleton } from "../../src/components/ui/state-views";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { publicMediaUrl } from "../../src/lib/media";
import { relativeTime } from "../../src/lib/dates";
import { useAuth } from "../../src/stores/auth";
import { PhotoViewer, type GalleryPhoto } from "../../src/features/listings/gallery";
import { categoryLabel, fetchTicket, replyTicket, supportErrorText, ticketStatus, uploadSupportPhotos, type TicketMessage } from "../../src/features/support/api";
import { TicketPhotos } from "../../src/features/support/photos";
import type { DraftPhoto } from "../../src/features/listings/api";

const AUTHOR: Record<TicketMessage["author"], string> = { customer: "You", staff: "EPE LAWA team", ai: "EPE LAWA assistant", system: "Update" };

export default function SupportTicketScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = typeof raw === "string" ? raw : "";
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const session = useAuth((s) => s.session);
  const ticket = useQuery({ queryKey: ["support", "ticket", id], queryFn: () => fetchTicket(id), enabled: Boolean(id && session), refetchInterval: 30_000, refetchOnWindowFocus: true });
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ photos: GalleryPhoto[]; start: number } | null>(null);
  const scroll = useRef<RNScrollView>(null);
  const count = ticket.data?.messages.length ?? 0;
  useEffect(() => {
    if (count) setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80);
    // Opening the ticket marks the replies seen; refresh the list's unread dots.
    if (count) void client.invalidateQueries({ queryKey: ["support", "tickets"] });
  }, [count, client]);
  const top = insets.top + DETAIL_BAR_HEIGHT;

  const t = ticket.data;
  const closed = t?.status === "closed";
  const status = t ? ticketStatus(t.status) : null;
  const messages = useMemo(() => t?.messages ?? [], [t]);

  if (!session) {
    return <View style={[styles.screen, { paddingTop: top }]}><DetailHeader title="Ticket" /><EmptyState icon="lock-closed-outline" title="Sign in to see this ticket" /></View>;
  }
  if (t === null) {
    return <View style={[styles.screen, { paddingTop: top }]}><DetailHeader title="Ticket" /><EmptyState icon="help-buoy-outline" title="Ticket not found" note="It may belong to another account." /></View>;
  }
  if (!t) {
    return (
      <View style={[styles.screen, { paddingTop: top }]}>
        <DetailHeader title="Ticket" />
        {ticket.isError ? <ErrorState error={ticket.error} onRetry={() => void ticket.refetch()} /> : <View style={styles.pad}><Skeleton height={60} /><Skeleton height={120} /></View>}
      </View>
    );
  }

  const send = async () => {
    if (!session) return;
    setError(null);
    try {
      let keys: string[] = [];
      if (photos.length) {
        setBusy("Attaching…");
        keys = await uploadSupportPhotos(session.access_token, photos);
      }
      setBusy("Sending…");
      await replyTicket(t.id, body.trim() || "(photos attached)", keys);
      haptic.success();
      setBody("");
      setPhotos([]);
      await ticket.refetch();
    } catch (e) {
      setError(supportErrorText(e));
    } finally {
      setBusy(null);
    }
  };
  const resolve = async () => {
    const ok = await confirmDialog({ title: "Is this solved?", message: "The ticket is marked resolved. You can still reply to reopen it until the team closes it.", confirmLabel: "Yes, it's solved", icon: "checkmark-circle-outline" });
    if (!ok) return;
    setBusy("Saving…");
    try {
      await replyTicket(t.id, "", [], true);
      showToast("Marked as resolved — thank you", { icon: "checkmark-circle" });
      await ticket.refetch();
      void client.invalidateQueries({ queryKey: ["support", "tickets"] });
    } catch (e) {
      setError(supportErrorText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <DetailHeader title={t.reference} />
      <RNScrollView ref={scroll} contentContainerStyle={[styles.pad, { paddingTop: top + spacing.md }]} keyboardShouldPersistTaps="handled">
        <View style={styles.head}>
          <AppText variant="caption" tone="muted">{`${t.reference} · ${categoryLabel(t.category)} · opened ${relativeTime(t.created_at)}`}</AppText>
          <AppText variant="title">{t.subject}</AppText>
          {status ? <Badge label={status.label} tone={status.tone} /> : null}
        </View>
        {messages.map((m) => {
          const mine = m.author === "customer";
          if (m.author === "system") return <AppText key={m.id} variant="caption" tone="muted" style={styles.system}>{`${m.body} · ${relativeTime(m.at)}`}</AppText>;
          const images: GalleryPhoto[] = (Array.isArray(m.attachments) ? m.attachments : []).flatMap((key) => { const url = publicMediaUrl(key); return url ? [{ id: null, url, alt: "Attached photo" }] : []; });
          return (
            <View key={m.id} style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
              <AppText variant="caption" tone={mine ? "inverseMuted" : "accent"}>{`${AUTHOR[m.author] ?? m.author} · ${relativeTime(m.at)}`}</AppText>
              <AppText variant="body" tone={mine ? "inverse" : "default"} selectable>{m.body}</AppText>
              {images.length ? (
                <View style={styles.images}>
                  {images.map((img, index) => (
                    <Pressable key={img.url} onPress={() => setViewer({ photos: images, start: index })} accessibilityRole="imagebutton" accessibilityLabel="Open photo">
                      <Image source={{ uri: img.url }} style={styles.image} contentFit="cover" />
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
        {closed ? (
          <AppText variant="small" tone="muted" style={styles.system}>This ticket is closed. Open a new ticket from Help & Support if you need more help.</AppText>
        ) : (
          <View style={styles.reply}>
            <TextField label={t.status === "awaiting_customer" ? "The team is waiting for your reply" : "Reply"} value={body} onChangeText={setBody} multiline maxLength={8000} placeholder="Write a message" />
            <TicketPhotos photos={photos} onChange={setPhotos} disabled={Boolean(busy)} />
            {error ? <AppText variant="small" tone="danger">{error}</AppText> : null}
            <Button label={busy ?? "Send reply"} icon="send" loading={Boolean(busy)} disabled={Boolean(busy) || (!body.trim() && !photos.length)} onPress={() => void send()} />
            {t.status !== "resolved" ? <Button label="This is solved" variant="ghost" icon="checkmark-circle-outline" disabled={Boolean(busy)} onPress={() => void resolve()} /> : null}
          </View>
        )}
        <View style={{ height: insets.bottom + spacing.xl }} />
      </RNScrollView>
      <PhotoViewer photos={viewer?.photos ?? []} start={viewer ? viewer.start : null} onClose={() => setViewer(null)} canReport={false} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { padding: spacing.lg, gap: spacing.md },
  head: { gap: spacing.xs, alignItems: "flex-start" },
  bubble: { maxWidth: "88%", borderRadius: radius.lg, padding: spacing.md, gap: 4 },
  mine: { alignSelf: "flex-end", backgroundColor: colors.accentFill, borderBottomRightRadius: 4 },
  theirs: { alignSelf: "flex-start", backgroundColor: colors.surface, borderBottomLeftRadius: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  system: { textAlign: "center", alignSelf: "center" },
  images: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  image: { width: 84, height: 84, borderRadius: radius.sm, backgroundColor: colors.mist },
  reply: { gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
