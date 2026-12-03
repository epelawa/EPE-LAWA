import { Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Avatar } from "../src/components/ui/avatar";
import { Badge } from "../src/components/ui/badge";
import { Button } from "../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { memberEmail, memberName, useAuth } from "../src/stores/auth";
import { useNotificationStore } from "../src/features/notifications/store";
import { disablePushDevice, registerIfPermitted } from "../src/features/notifications/service";
import { publicMediaUrl } from "../src/lib/media";
import { APP_VERSION, siteLink } from "../src/lib/config";

function Row({ icon, label, note, onPress, right }: { icon: keyof typeof Ionicons.glyphMap; label: string; note?: string; onPress?: () => void; right?: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined} style={({ pressed }) => [styles.row, pressed && onPress && styles.pressed]}>
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={18} color={colors.royalSteel} />
      </View>
      <View style={styles.flex}>
        <AppText variant="body">{label}</AppText>
        {note ? <AppText variant="caption">{note}</AppText> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.silver} /> : null)}
    </Pressable>
  );
}

/** Profile, notification preferences and app info. Guests see a sign-in prompt instead of a profile. */
export default function AccountScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const session = useAuth((s) => s.session);
  const profile = useAuth((s) => s.profile);
  const signOut = useAuth((s) => s.signOut);
  const notifications = useNotificationStore();

  const setTopic = async (topic: "news" | "radio", value: boolean) => {
    const topics = { ...notifications.topics, [topic]: value };
    await notifications.save({ topics });
    if (notifications.enabled) {
      if (!topics.news && !topics.radio) {
        await disablePushDevice(session);
        await notifications.save({ enabled: false });
      } else {
        await registerIfPermitted(session, topics);
      }
    }
  };

  const toggleAll = async (value: boolean) => {
    if (value) {
      notifications.openModal();
      return;
    }
    await disablePushDevice(session);
    await notifications.save({ enabled: false });
  };

  const confirmSignOut = () =>
    Alert.alert("Sign out?", "You can keep reading as a guest.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: () => {
          void signOut().then(() => router.replace("/(tabs)/home"));
        },
      },
    ]);

  const open = (path: string) => void Linking.openURL(siteLink(path)).catch(() => undefined);

  return (
    <View style={styles.screen}>
      <DetailHeader title="Account" />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT, paddingBottom: insets.bottom + spacing.xxl }}>
        <View style={styles.pad}>
          {session ? (
            <LinearGradient colors={[...gradients.hero]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.profile}>
              <Avatar name={memberName(session, profile)} uri={publicMediaUrl(profile?.avatar_key)} size={64} />
              <View style={styles.flex}>
                <AppText variant="title" tone="inverse" numberOfLines={1}>
                  {memberName(session, profile)}
                </AppText>
                {profile?.handle ? (
                  <AppText variant="small" tone="inverseMuted">
                    @{profile.handle}
                  </AppText>
                ) : null}
                <AppText variant="caption" tone="inverseMuted" numberOfLines={1}>
                  {memberEmail(session)}
                </AppText>
              </View>
              {profile?.is_verified ? <Badge label="Verified" tone="success" icon="checkmark-circle" /> : null}
            </LinearGradient>
          ) : (
            <View style={styles.guestCard}>
              <AppText variant="title">You’re browsing as a guest</AppText>
              <AppText variant="small" tone="muted">
                Sign in to post in the Village Square and react to discussions. News, radio and the directory stay open to everyone.
              </AppText>
              <View style={styles.guestButtons}>
                <Button label="Sign in" onPress={() => router.push("/auth/sign-in")} style={styles.flex} />
                <Button label="Join" variant="secondary" onPress={() => router.push("/auth/sign-up")} style={styles.flex} />
              </View>
            </View>
          )}
        </View>

        <AppText variant="overline" tone="accent" style={styles.groupLabel}>
          Notifications
        </AppText>
        <View style={styles.group}>
          <Row
            icon="notifications-outline"
            label="Push notifications"
            note={notifications.enabled ? "On for this phone" : "Off"}
            right={<Switch value={notifications.enabled} onValueChange={(v) => void toggleAll(v)} trackColor={{ true: colors.cobalt, false: colors.hairline }} thumbColor={colors.white} />}
          />
          <Row
            icon="newspaper-outline"
            label="News alerts"
            note="Breaking and important stories"
            right={<Switch value={notifications.topics.news} onValueChange={(v) => void setTopic("news", v)} trackColor={{ true: colors.cobalt, false: colors.hairline }} thumbColor={colors.white} />}
          />
          <Row
            icon="radio-outline"
            label="Radio reminders"
            note="When programmes go on air"
            right={<Switch value={notifications.topics.radio} onValueChange={(v) => void setTopic("radio", v)} trackColor={{ true: colors.cobalt, false: colors.hairline }} thumbColor={colors.white} />}
          />
          <Row icon="settings-outline" label="Phone notification settings" onPress={() => void Linking.openSettings()} />
        </View>

        <AppText variant="overline" tone="accent" style={styles.groupLabel}>
          EPE LAWA
        </AppText>
        <View style={styles.group}>
          <Row icon="globe-outline" label="Visit epelawa.com" onPress={() => open("/")} />
          <Row icon="mail-outline" label="Contact the newsroom" onPress={() => open("/contact")} />
          <Row icon="document-text-outline" label="Terms of use" onPress={() => open("/terms")} />
          <Row icon="shield-checkmark-outline" label="Privacy policy" onPress={() => open("/privacy")} />
        </View>

        {session ? (
          <View style={styles.pad}>
            <Button label="Sign out" icon="log-out-outline" variant="secondary" onPress={confirmSignOut} fullWidth />
          </View>
        ) : null}

        <AppText variant="caption" style={styles.version}>
          EPE LAWA for Android · version {APP_VERSION}
        </AppText>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  pad: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  profile: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.xl },
  guestCard: { backgroundColor: colors.white, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  guestButtons: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  groupLabel: { paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.sm },
  group: { marginHorizontal: spacing.lg, backgroundColor: colors.white, borderRadius: radius.lg, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  rowIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  version: { textAlign: "center", marginTop: spacing.xl },
});
