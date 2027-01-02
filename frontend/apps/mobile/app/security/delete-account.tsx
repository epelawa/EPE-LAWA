import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { ScrollView } from "../../src/components/ui/scroll";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { accountHasPassword, deleteAccount } from "../../src/features/auth/account";
import { disablePushDevice } from "../../src/features/notifications/service";
import { useNotificationStore } from "../../src/features/notifications/store";
import { memberEmail, useAuth } from "../../src/stores/auth";
import { haptic } from "../../src/lib/haptics";
import { forgetSavedLogin } from "../../src/features/auth/remember";

const GONE = [
  "Your sign-in, profile, handle and photo",
  "Your Village Square posts and replies are anonymised",
  "Alerts tied to your account on every phone",
  "Saved stories and reading history on this phone",
  "Your name, contact and delivery details on purchase records are anonymised",
];

/**
 * Delete the account from inside the app (Google Play requires an in-app
 * path). Confirmed twice — the account password plus typing DELETE — and
 * carried out by the website. Staff accounts require an administrator; required
 * purchase records keep only anonymised financial evidence.
 */
export default function DeleteAccountScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const session = useAuth((s) => s.session);
  const signOut = useAuth((s) => s.signOut);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [deleted, setDeleted] = useState(false);

  // Google sign-in accounts have no password: they confirm with DELETE after a recent sign-in (checked on the server).
  const needsPassword = accountHasPassword(session);
  const valid = (!needsPassword || password.length > 0) && confirm.trim() === "DELETE";

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    // Stop account alerts first, while the session is still valid.
    await disablePushDevice(session).catch(() => undefined);
    const result = await deleteAccount(password, confirm.trim());
    setBusy(false);
    if (!result.ok) {
      haptic.error();
      setError({ field: result.field, message: result.message });
      return;
    }
    haptic.warning();
    await forgetSavedLogin();
    await useNotificationStore.getState().save({ enabled: false });
    await signOut();
    setDeleted(true);
  };

  if (deleted) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.xxxl, paddingHorizontal: spacing.lg }]}>
        <View style={styles.card}>
          <View style={styles.doneIcon}>
            <Ionicons name="checkmark-done" size={34} color={colors.royalSteel} />
          </View>
          <AppText variant="title" style={styles.center}>
            Your account has been deleted
          </AppText>
          <AppText variant="small" tone="muted" style={styles.center}>
            Thank you for being part of EPE LAWA. You can keep reading the news and listening to the radio as a guest any time.
          </AppText>
          <Button label="Back to EPE LAWA" onPress={() => router.replace("/(tabs)/home")} fullWidth />
        </View>
      </View>
    );
  }

  if (!session) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.lg, paddingHorizontal: spacing.lg }]}>
        <DetailHeader title="Delete account" />
        <View style={styles.card}>
          <AppText variant="title">Sign in first</AppText>
          <AppText variant="small" tone="muted">
            Sign in to the account you want to delete.
          </AppText>
          <Button label="Sign in" onPress={() => router.replace("/auth/sign-in")} fullWidth />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <DetailHeader title="Delete account" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.lg, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.md }} keyboardShouldPersistTaps="handled">
          <View style={styles.warning}>
            <Ionicons name="warning-outline" size={22} color={colors.danger} />
            <View style={styles.flex}>
              <AppText variant="subtitle" tone="danger">
                This can’t be undone
              </AppText>
              <AppText variant="small" tone="soft">
                Deleting {memberEmail(session) ?? "your account"} removes it from the app and epelawa.com.
              </AppText>
            </View>
          </View>

          <View style={styles.card}>
            <AppText variant="subtitle">What will be removed</AppText>
            {GONE.map((item) => (
              <View key={item} style={styles.bullet}>
                <Ionicons name="close-circle" size={16} color={colors.danger} />
                <AppText variant="small" style={styles.flex}>
                  {item}
                </AppText>
              </View>
            ))}
            <AppText variant="caption">Changed your mind about just the password? You can change it instead from Account → Security.</AppText>
          </View>

          <View style={styles.card}>
            {needsPassword ? null : (
              <AppText variant="small" tone="soft">You signed in with Google, so there is no password to enter. If you signed in more than 15 minutes ago, sign out and sign in with Google again first.</AppText>
            )}
            {needsPassword ? <TextField
              label="Your password"
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                if (error?.field === "password") setError(null);
              }}
              secureTextEntry={!shown}
              autoComplete="current-password"
              textContentType="password"
              error={error?.field === "password" ? error.message : null}
              trailing={
                <Pressable onPress={() => setShown((v) => !v)} accessibilityRole="button" accessibilityLabel={shown ? "Hide password" : "Show password"} hitSlop={10}>
                  <Ionicons name={shown ? "eye-off-outline" : "eye-outline"} size={20} color={colors.inkMuted} />
                </Pressable>
              }
            /> : null}
            <TextField
              label="Type DELETE to confirm"
              value={confirm}
              onChangeText={(v) => setConfirm(v.toUpperCase())}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="DELETE"
              error={error?.field === "confirm" ? error.message : null}
            />
            {error && error.field !== "password" && error.field !== "confirm" ? (
              <View style={styles.error} accessibilityLiveRegion="polite">
                <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                <AppText variant="small" tone="danger" style={styles.flex}>
                  {error.message}
                </AppText>
              </View>
            ) : null}
            <Button label="Delete my account permanently" icon="trash-outline" variant="danger" onPress={() => void submit()} disabled={!valid} loading={busy} fullWidth />
            <Button label="Keep my account" variant="ghost" onPress={() => router.back()} fullWidth />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  center: { textAlign: "center" },
  warning: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start", backgroundColor: colors.dangerSoft, borderRadius: radius.lg, padding: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  bullet: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  error: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  doneIcon: { alignSelf: "center", width: 68, height: 68, borderRadius: 34, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
