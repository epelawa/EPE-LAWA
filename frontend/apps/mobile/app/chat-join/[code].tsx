import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { ScrollView } from "../../src/components/ui/scroll";
import { TextField } from "../../src/components/ui/text-field";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { showToast } from "../../src/components/ui/dialog";
import { useAuth } from "../../src/stores/auth";
import { errorMessage } from "../../src/lib/errors";
import { chatErrorText, INBOX_KEY, invitePreview, join } from "../../src/features/chat/api";
import { ChatAvatar } from "../../src/features/chat/components/chat-avatar";

const CODE = /^[A-Za-z0-9_-]{6,64}$/;

/** Invite link / QR landing: preview the group, then join or ask to join. */
export default function ChatJoinScreen() {
  const { code: raw } = useLocalSearchParams<{ code: string }>();
  const code = typeof raw === "string" && CODE.test(raw) ? raw : "";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const preview = useQuery({ queryKey: ["chat", "invite", code], queryFn: () => invitePreview(code), enabled: Boolean(code && userId) });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [requested, setRequested] = useState(false);
  const group = preview.data;

  const go = async () => {
    if (!group) return;
    setBusy(true);
    try {
      const result = await join(group.id, code, note.trim() || undefined);
      void client.invalidateQueries({ queryKey: INBOX_KEY });
      if (result === "joined") router.replace(`/chats/${group.id}` as Href);
      else if (result === "requested") setRequested(true);
      else showToast(chatErrorText(result));
    } catch (error) { showToast(errorMessage(error)); } finally { setBusy(false); }
  };

  let body: React.ReactNode;
  if (!userId) body = <EmptyState icon="person-circle-outline" title="Sign in to join" note="Group invites open once you're signed in." actionLabel="Sign in" onAction={() => router.push("/auth/sign-in" as Href)} />;
  else if (!code || group === null) body = <EmptyState icon="link-outline" title="This invite link isn't valid" note="It may have been reset by the group admins. Ask them for a new one." />;
  else if (preview.isError) body = <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />;
  else if (!group) body = <View style={styles.pad}><SkeletonRow /><SkeletonRow /></View>;
  else body = (
    <View style={styles.hero}>
      <ChatAvatar kind={group.kind} title={group.title} photoKey={group.photo_key} size={96} />
      <AppText variant="headline" style={styles.center}>{group.title}</AppText>
      <AppText variant="small" tone="muted">{group.members} {group.members === 1 ? "member" : "members"}</AppText>
      {group.about ? <AppText variant="body" tone="soft" style={styles.center}>{group.about}</AppText> : null}
      {group.joined ? (
        <Button label="Open chat" onPress={() => router.replace(`/chats/${group.id}` as Href)} fullWidth />
      ) : requested ? (
        <AppText variant="body" tone="accent" style={styles.center}>Request sent. You'll be notified when an admin approves it.</AppText>
      ) : (
        <>
          {group.join_approval ? <TextField label="Message to the admins (optional)" value={note} onChangeText={setNote} maxLength={200} /> : null}
          <Button label={group.join_approval ? "Ask to join" : "Join group"} loading={busy} disabled={busy} onPress={() => void go()} fullWidth />
        </>
      )}
    </View>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
      <DetailHeader title="Group invite" />
      {/* Scrolls so a long description and the keyboard never hide the Join button on small phones. */}
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {body}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { padding: spacing.lg, gap: spacing.md },
  hero: { alignItems: "stretch", gap: spacing.sm, padding: spacing.xl },
  center: { textAlign: "center", alignSelf: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
