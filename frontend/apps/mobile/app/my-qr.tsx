import { useState } from "react";
import { Pressable, Share, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Avatar } from "../src/components/ui/avatar";
import { Button } from "../src/components/ui/button";
import { QrCode } from "../src/components/ui/qr-code";
import { ScrollView } from "../src/components/ui/scroll";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../src/components/ui/state-views";
import { confirmDialog, showToast } from "../src/components/ui/dialog";
import { useAuth } from "../src/stores/auth";
import { siteUrl } from "../src/lib/config";
import { publicMediaUrl } from "../src/lib/media";
import { errorMessage } from "../src/lib/errors";
import { haptic } from "../src/lib/haptics";
import { friendCodeMine, friendsList, openDm, type Friend } from "../src/features/chat/api";
import { QrScanner } from "../src/features/chat/components/qr-scanner";
import { resolveDeepLink } from "../src/lib/deep-links";

const FRIEND_CODE_KEY = ["chat", "friend-code"] as const;
const FRIENDS_KEY = ["chat", "friends"] as const;

/** Your personal QR code: anyone who scans it becomes your friend (you follow each other). */
export default function MyQrScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const profile = useAuth((s) => s.profile);
  const code = useQuery({ queryKey: FRIEND_CODE_KEY, queryFn: () => friendCodeMine(false), enabled: Boolean(userId), staleTime: Infinity });
  const friends = useQuery({ queryKey: FRIENDS_KEY, queryFn: friendsList, enabled: Boolean(userId) });
  const [scanning, setScanning] = useState(false);
  const [resetting, setResetting] = useState(false);
  const link = code.data ? `${siteUrl()}/friend/${code.data}` : null;
  const name = profile?.display_name || (profile?.handle ? `@${profile.handle}` : "You");

  const reset = async () => {
    if (!(await confirmDialog({ title: "Reset your QR code?", message: "Your old QR code and link stop working. Friends you've already added stay.", confirmLabel: "Reset" }))) return;
    setResetting(true);
    try {
      client.setQueryData(FRIEND_CODE_KEY, await friendCodeMine(true));
      showToast("Your QR code was reset");
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setResetting(false);
    }
  };

  const message = async (friend: Friend) => {
    haptic.tap();
    try { router.push(`/chats/${await openDm(friend.user_id)}` as Href); } catch (error) { showToast(errorMessage(error)); }
  };

  if (!userId) {
    return (
      <View style={styles.screen}>
        <DetailHeader title="My QR code" />
        <View style={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT }}>
          <EmptyState icon="qr-code-outline" title="Sign in to get your QR code" note="People scan it to add you as a friend." actionLabel="Sign in" onAction={() => router.push("/auth/sign-in" as Href)} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <DetailHeader title="My QR code" />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.sm, paddingBottom: insets.bottom + spacing.xxl }]}>
        <View style={styles.card}>
          <Avatar name={name} uri={publicMediaUrl(profile?.avatar_key)} size={64} />
          <AppText variant="title" style={[styles.center, styles.onWhite]} numberOfLines={2}>{name}</AppText>
          {profile?.handle ? <AppText variant="small" style={styles.onWhiteSoft}>@{profile.handle}</AppText> : null}
          <View style={styles.qr}>
            {link ? <QrCode value={link} size={248} label={`Your QR code. Scanning it adds ${name} as a friend.`} />
              : code.isError ? <ErrorState error={code.error} onRetry={() => void code.refetch()} />
              : <View style={styles.qrLoading}><SkeletonRow /></View>}
          </View>
          <AppText variant="caption" style={[styles.center, styles.onWhiteSoft]}>Scan with EPE LAWA (or any phone camera) to add me as a friend</AppText>
        </View>

        <View style={styles.actions}>
          <Button label="Scan a code" icon="scan-outline" onPress={() => setScanning(true)} style={styles.flex} />
          <Button label="Share" icon="share-outline" variant="secondary" disabled={!link} onPress={() => { if (link) void Share.share({ message: `Add me as a friend on EPE LAWA: ${link}` }); }} style={styles.flex} />
        </View>
        <Pressable onPress={() => void reset()} disabled={resetting || !link} style={styles.reset} accessibilityRole="button">
          <Ionicons name="refresh" size={14} color={colors.inkMuted} />
          <AppText variant="caption">{resetting ? "Resetting…" : "Reset my QR code"}</AppText>
        </Pressable>

        <AppText variant="label" style={styles.section}>Friends{friends.data?.length ? ` · ${friends.data.length}` : ""}</AppText>
        <View style={styles.list}>
          {friends.isError ? <ErrorState error={friends.error} onRetry={() => void friends.refetch()} />
            : !friends.data ? <View style={styles.pad}><SkeletonRow /><SkeletonRow /></View>
            : !friends.data.length ? <AppText variant="small" tone="soft" style={styles.pad}>No friends yet. When someone scans your code, or you scan theirs, you're added to each other's friends.</AppText>
            : friends.data.map((friend, index) => (
              <Pressable key={friend.user_id} onPress={() => void message(friend)} style={({ pressed }) => [styles.row, index > 0 && styles.rowLine, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${friend.display_name}. Message`}>
                <Avatar name={friend.display_name} uri={publicMediaUrl(friend.avatar_key)} size={40} />
                <View style={styles.flex}>
                  <View style={styles.nameRow}>
                    <AppText variant="subtitle" numberOfLines={1}>{friend.display_name}</AppText>
                    {friend.verified ? <Ionicons name="checkmark-circle" size={14} color={colors.cobalt} /> : null}
                  </View>
                  {friend.handle ? <AppText variant="caption">@{friend.handle}</AppText> : null}
                </View>
                <Ionicons name="chatbubble-outline" size={20} color={colors.royalSteel} />
              </Pressable>
            ))}
        </View>
      </ScrollView>
      <QrScanner visible={scanning} onClose={() => setScanning(false)} onCode={(scanned) => {
        setScanning(false);
        const route = resolveDeepLink(scanned);
        if (route) router.push(route as Href);
        else showToast("That QR code isn't an Epe Lawa profile or group code.");
      }} />
    </View>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  content: { paddingHorizontal: spacing.lg, gap: spacing.md, maxWidth: 560, width: "100%", alignSelf: "center" },
  flex: { flex: 1 },
  center: { textAlign: "center" },
  // The card stays white in dark mode too: scanners need the contrast.
  card: { alignItems: "center", gap: spacing.xs, padding: spacing.xl, borderRadius: radius.xl, backgroundColor: colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  onWhite: { color: colors.midnight },
  onWhiteSoft: { color: "#5A6478" },
  qr: { marginVertical: spacing.md, minHeight: 248, justifyContent: "center" },
  qrLoading: { width: 248 },
  actions: { flexDirection: "row", gap: spacing.sm },
  reset: { flexDirection: "row", alignSelf: "center", alignItems: "center", gap: 6, padding: spacing.sm },
  section: { marginTop: spacing.md, color: colors.inkMuted },
  list: { backgroundColor: colors.surface, borderRadius: radius.lg, overflow: "hidden" },
  pad: { padding: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.md, minHeight: 60 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  pressed: { backgroundColor: colors.mist },
});
