/**
 * Me → Help & Support. Members open a ticket (category, subject, message and
 * up to 5 photos) and follow their tickets here. The team's replies and every
 * status change arrive as a push (Help & Support channel) and in Notifications.
 */
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Badge } from "../../src/components/ui/badge";
import { Button } from "../../src/components/ui/button";
import { Chip } from "../../src/components/ui/chip";
import { TextField } from "../../src/components/ui/text-field";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { showToast } from "../../src/components/ui/dialog";
import { ScrollView } from "../../src/components/ui/scroll";
import { haptic } from "../../src/lib/haptics";
import { useAuth } from "../../src/stores/auth";
import { relativeTime } from "../../src/lib/dates";
import { SUPPORT_CATEGORIES, categoryLabel, fetchTickets, openTicket, supportErrorText, ticketStatus, uploadSupportPhotos, type SupportCategory, type TicketSummary } from "../../src/features/support/api";
import { TicketPhotos } from "../../src/features/support/photos";
import type { DraftPhoto } from "../../src/features/listings/api";

export default function SupportTicketsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const session = useAuth((s) => s.session);
  const [composing, setComposing] = useState(false);
  const tickets = useQuery({ queryKey: ["support", "tickets", session?.user.id ?? null], queryFn: fetchTickets, enabled: Boolean(session), refetchOnWindowFocus: true });
  const top = insets.top + DETAIL_BAR_HEIGHT;

  if (!session) {
    return (
      <View style={[styles.screen, { paddingTop: top }]}>
        <DetailHeader title="Help & Support" />
        <EmptyState icon="help-buoy-outline" title="Sign in to get help" note="Tickets belong to your account so the team can reply and you can follow them on any phone." actionLabel="Sign in" onAction={() => router.push("/auth/sign-in")} />
      </View>
    );
  }
  if (composing) {
    return (
      <View style={[styles.screen, { paddingTop: top }]}>
        <DetailHeader title="New ticket" />
        <NewTicket onCancel={() => setComposing(false)} onOpened={(id) => { setComposing(false); router.push(`/support-tickets/${id}` as Href); }} />
      </View>
    );
  }
  const list = tickets.data ?? [];
  return (
    <View style={[styles.screen, { paddingTop: top }]}>
      <DetailHeader title="Help & Support" />
      {tickets.isError ? <ErrorState error={tickets.error} onRetry={() => void tickets.refetch()} /> : !tickets.data ? (
        <View style={styles.pad}>{[0, 1, 2].map((i) => <SkeletonRow key={i} height={76} />)}</View>
      ) : (
        <FlatList<TicketSummary>
          data={list}
          keyExtractor={(t) => t.id}
          contentContainerStyle={[styles.pad, { paddingBottom: insets.bottom + spacing.xxl }]}
          refreshControl={<RefreshControl refreshing={tickets.isRefetching} onRefresh={() => void tickets.refetch()} tintColor={colors.royalSteel} />}
          ListHeaderComponent={
            <View style={styles.intro}>
              <AppText variant="body" tone="soft">Ask a question, report a problem or ask about your listing. The EPE LAWA team replies here and you get a notification.</AppText>
              <Button label="Open a new ticket" icon="add" onPress={() => setComposing(true)} />
              {list.length ? <AppText variant="label" tone="accent">Your tickets</AppText> : null}
            </View>
          }
          ListEmptyComponent={<EmptyState icon="chatbubbles-outline" title="No tickets yet" note="When you open one it appears here with its status." />}
          renderItem={({ item }) => {
            const status = ticketStatus(item.status);
            return (
              <Pressable onPress={() => router.push(`/support-tickets/${item.id}` as Href)} accessibilityRole="button" accessibilityLabel={`${item.subject}, ${status.label}${item.unread ? ", new reply" : ""}`} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                <View style={styles.flex}>
                  <View style={styles.between}>
                    <AppText variant="caption" tone="muted">{`${item.reference} · ${categoryLabel(item.category)}`}</AppText>
                    {item.unread ? <View style={styles.dot} accessibilityLabel="New reply" /> : null}
                  </View>
                  <AppText variant="subtitle" numberOfLines={2}>{item.subject}</AppText>
                  <View style={styles.between}>
                    <Badge label={status.label} tone={status.tone} />
                    <AppText variant="caption" tone="muted">{relativeTime(item.last_message_at)}</AppText>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.silver} />
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

function NewTicket({ onCancel, onOpened }: { onCancel: () => void; onOpened: (id: string) => void }) {
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const session = useAuth((s) => s.session);
  const [category, setCategory] = useState<SupportCategory>("general");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const valid = subject.trim().length >= 3 && message.trim().length >= 5;
  const send = async () => {
    if (!session) return;
    setError(null);
    try {
      let keys: string[] = [];
      if (photos.length) {
        setBusy(`Attaching ${photos.length} photo${photos.length > 1 ? "s" : ""}…`);
        keys = await uploadSupportPhotos(session.access_token, photos);
      }
      setBusy("Sending…");
      const ticket = await openTicket(category, subject.trim(), message.trim(), keys);
      haptic.success();
      showToast(`Ticket ${ticket.reference} opened`, { icon: "checkmark-circle" });
      void client.invalidateQueries({ queryKey: ["support", "tickets"] });
      onOpened(ticket.id);
    } catch (e) {
      setError(supportErrorText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: insets.bottom + spacing.xxl }]} keyboardShouldPersistTaps="handled">
      <AppText variant="label" tone="accent">What is it about?</AppText>
      <View style={styles.chips}>
        {SUPPORT_CATEGORIES.map((c) => <Chip key={c.value} label={c.label} selected={category === c.value} onPress={() => setCategory(c.value)} />)}
      </View>
      <TextField label="Subject" value={subject} onChangeText={setSubject} maxLength={160} placeholder="A few words" />
      <TextField label="Message" hint="Tell us what happened, and on which screen if it is an app problem." value={message} onChangeText={setMessage} multiline maxLength={8000} />
      <AppText variant="label" tone="accent">Photos or screenshots (optional)</AppText>
      <TicketPhotos photos={photos} onChange={setPhotos} disabled={Boolean(busy)} />
      {error ? <AppText variant="small" tone="danger">{error}</AppText> : null}
      <Button label={busy ?? "Send ticket"} icon="send" loading={Boolean(busy)} disabled={!valid || Boolean(busy)} onPress={() => void send()} />
      <Button label="Cancel" variant="ghost" onPress={onCancel} disabled={Boolean(busy)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1, gap: 4 },
  pad: { padding: spacing.lg, gap: spacing.md },
  intro: { gap: spacing.md, marginBottom: spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  pressed: { opacity: 0.85 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.dangerFill },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
