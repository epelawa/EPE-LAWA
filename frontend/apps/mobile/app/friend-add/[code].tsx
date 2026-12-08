import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Button } from "../../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, SkeletonRow } from "../../src/components/ui/state-views";
import { showToast } from "../../src/components/ui/dialog";
import { useAuth } from "../../src/stores/auth";
import { publicMediaUrl } from "../../src/lib/media";
import { errorMessage, toAppError } from "../../src/lib/errors";
import { haptic } from "../../src/lib/haptics";
import { chatErrorText, friendAddByCode, openDm, type Friend } from "../../src/features/chat/api";

const CODE = /^[a-z0-9]{16}$/;

/** Someone's personal QR code was scanned (or their link opened): you become friends. */
export default function FriendAddScreen() {
  const { code: raw } = useLocalSearchParams<{ code: string }>();
  const code = typeof raw === "string" && CODE.test(raw.toLowerCase()) ? raw.toLowerCase() : "";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const [friend, setFriend] = useState<Friend | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!userId || !code || started.current) return;
    started.current = true;
    friendAddByCode(code)
      .then((added) => {
        haptic.success();
        setFriend(added);
        void client.invalidateQueries({ queryKey: ["chat", "friends"] });
      })
      .catch((error) => {
        const app = toAppError(error);
        setProblem(app.code ? chatErrorText(app.code) : errorMessage(error));
      });
  }, [userId, code, client]);

  const message = async () => {
    if (!friend) return;
    try { router.replace(`/chats/${await openDm(friend.user_id)}` as Href); } catch (error) { showToast(errorMessage(error)); }
  };

  let body: React.ReactNode;
  if (!userId) body = <EmptyState icon="person-add-outline" title="Sign in to add a friend" note="Personal QR codes work once you're signed in." actionLabel="Sign in" onAction={() => router.push("/auth/sign-in" as Href)} />;
  else if (!code) body = <EmptyState icon="qr-code-outline" title="This QR code isn't valid" note="It may have been reset. Ask them to show you their code again." />;
  else if (problem) body = <EmptyState icon="alert-circle-outline" title="Couldn't add this friend" note={problem} actionLabel="Done" onAction={() => router.back()} />;
  else if (!friend) body = <View style={styles.pad}><SkeletonRow /><SkeletonRow /></View>;
  else body = (
    <View style={styles.hero}>
      <Avatar name={friend.display_name} uri={publicMediaUrl(friend.avatar_key)} size={96} />
      <AppText variant="headline" style={styles.center}>{friend.display_name}</AppText>
      {friend.handle ? <AppText variant="small" tone="muted">@{friend.handle}</AppText> : null}
      <AppText variant="body" tone="soft" style={styles.center}>You're now friends. You follow each other and can message straight away.</AppText>
      <Button label="Send a message" icon="chatbubble-outline" onPress={() => void message()} fullWidth />
      {friend.handle ? <Button label="View profile" variant="secondary" onPress={() => router.replace(`/member/${friend.handle}` as Href)} fullWidth /> : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <DetailHeader title="Add friend" />
      <View style={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT, paddingBottom: insets.bottom }}>{body}</View>
    </View>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { padding: spacing.lg, gap: spacing.md },
  hero: { alignItems: "center", gap: spacing.sm, padding: spacing.xl, maxWidth: 520, width: "100%", alignSelf: "center" },
  center: { textAlign: "center" },
});
