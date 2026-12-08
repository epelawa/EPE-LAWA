import { useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { ScrollView } from "../../src/components/ui/scroll";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { PasswordMeter } from "../../src/components/auth/password-meter";
import { changePassword } from "../../src/features/auth/account";
import { useAuth } from "../../src/stores/auth";
import { haptic } from "../../src/lib/haptics";
import { updateSavedPassword } from "../../src/features/auth/remember";

function Eye({ shown, toggle }: { shown: boolean; toggle: () => void }) {
  return (
    <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={shown ? "Hide password" : "Show password"} hitSlop={10}>
      <Ionicons name={shown ? "eye-off-outline" : "eye-outline"} size={20} color={colors.inkMuted} />
    </Pressable>
  );
}

/**
 * Change password in the app. The website checks the current password,
 * applies the shared password policy, signs out every other device and sends
 * the "password changed" security email; this phone stays signed in.
 */
export default function ChangePasswordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const session = useAuth((s) => s.session);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const nextRef = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmRef = useRef<ComponentRef<typeof TextInput>>(null);

  const mismatch = confirm.length > 0 && confirm !== next;
  const valid = current.length > 0 && next.length >= 10 && confirm === next && next !== current;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const result = await changePassword(current, next);
    setBusy(false);
    if (!result.ok) {
      haptic.error();
      setError({ field: result.field, message: result.message });
      return;
    }
    haptic.success();
    void updateSavedPassword(next);
    setDone(result.message || "Your password has been changed. Your other devices have been signed out.");
  };

  if (!session && !done) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.lg }]}>
        <DetailHeader title="Change password" />
        <View style={styles.card}>
          <AppText variant="title">Sign in first</AppText>
          <AppText variant="small" tone="muted">
            You need to be signed in to change your password.
          </AppText>
          <Button label="Sign in" onPress={() => router.replace("/auth/sign-in")} fullWidth />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <DetailHeader title="Change password" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.lg, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg }} keyboardShouldPersistTaps="handled">
          {done ? (
            <View style={styles.card}>
              <View style={styles.doneIcon}>
                <Ionicons name="shield-checkmark" size={34} color={colors.success} />
              </View>
              <AppText variant="title" style={styles.center}>
                Password changed
              </AppText>
              <AppText variant="small" tone="muted" style={styles.center}>
                {done}
              </AppText>
              <Button label="Done" onPress={() => (session ? router.back() : router.replace("/auth/sign-in"))} fullWidth />
            </View>
          ) : (
            <View style={styles.card}>
              <View style={styles.intro}>
                <Ionicons name="key-outline" size={22} color={colors.royalSteel} />
                <AppText variant="small" tone="muted" style={styles.flex}>
                  For your security, other phones and browsers will be signed out. We’ll email you to confirm the change.
                </AppText>
              </View>
              <TextField
                label="Current password"
                value={current}
                onChangeText={(v) => {
                  setCurrent(v);
                  if (error?.field === "currentPassword") setError(null);
                }}
                secureTextEntry={!shown}
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="next"
                onSubmitEditing={() => nextRef.current?.focus()}
                error={error?.field === "currentPassword" ? error.message : null}
                trailing={<Eye shown={shown} toggle={() => setShown((v) => !v)} />}
              />
              <TextField
                ref={nextRef}
                label="New password"
                value={next}
                onChangeText={(v) => {
                  setNext(v);
                  if (error?.field === "newPassword") setError(null);
                }}
                secureTextEntry={!shown}
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="next"
                onSubmitEditing={() => confirmRef.current?.focus()}
                error={error?.field === "newPassword" ? error.message : next && next === current ? "Choose a password you haven’t used for this account." : null}
                trailing={<Eye shown={shown} toggle={() => setShown((v) => !v)} />}
              />
              <PasswordMeter password={next} />
              <TextField
                ref={confirmRef}
                label="Confirm new password"
                value={confirm}
                onChangeText={setConfirm}
                secureTextEntry={!shown}
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="done"
                onSubmitEditing={() => void submit()}
                error={mismatch ? "The two passwords don’t match yet." : null}
                trailing={confirm && !mismatch ? <Ionicons name="checkmark-circle" size={18} color={colors.success} accessibilityLabel="Passwords match" /> : null}
              />
              {error && error.field !== "currentPassword" && error.field !== "newPassword" ? (
                <View style={styles.error} accessibilityLiveRegion="polite">
                  <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                  <AppText variant="small" tone="danger" style={styles.flex}>
                    {error.message}
                  </AppText>
                </View>
              ) : null}
              <Button label="Change password" icon="lock-closed-outline" onPress={() => void submit()} disabled={!valid} loading={busy} fullWidth />
              <Button label="Forgot your current password?" variant="ghost" onPress={() => router.push({ pathname: "/auth/forgot-password", params: session?.user.email ? { email: session.user.email } : {} })} fullWidth />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  center: { textAlign: "center" },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, marginHorizontal: 0 },
  intro: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", backgroundColor: colors.mist, borderRadius: radius.md, padding: spacing.md },
  error: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  doneIcon: { alignSelf: "center", width: 68, height: 68, borderRadius: 34, backgroundColor: colors.successSoft, alignItems: "center", justifyContent: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
