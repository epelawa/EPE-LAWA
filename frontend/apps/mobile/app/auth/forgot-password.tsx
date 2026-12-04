import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Linking, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { goBack } from "../../src/components/ui/detail-header";
import { AuthShell } from "../../src/components/auth/auth-shell";
import { CodeInput } from "../../src/components/auth/code-input";
import { PasswordMeter } from "../../src/components/auth/password-meter";
import { completePasswordReset, requestPasswordReset } from "../../src/features/auth/account";
import { useAuth } from "../../src/stores/auth";
import { siteLink } from "../../src/lib/config";
import { haptic } from "../../src/lib/haptics";

const RESEND_SECONDS = 60;

/**
 * Reset a forgotten password without leaving the app. It runs on the
 * website's own reset pipeline (POST /api/auth/mobile "reset_request" /
 * "reset_complete"): the same email, the same single-use token, rate limits
 * and lockout rules as epelawa.com/forgot-password — the app never talks to
 * Supabase's reset endpoints itself. The emailed message carries both a
 * 6-digit code (typed here) and a link (for a browser), and the website
 * remains one tap away as a fallback.
 */
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const consumePendingIntent = useAuth((s) => s.consumePendingIntent);
  const [step, setStep] = useState<"email" | "reset" | "done">("email");
  const [email, setEmail] = useState(typeof params.email === "string" ? params.email : "");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [signedIn, setSignedIn] = useState(false);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const emailOk = /\S+@\S+\.\S+/.test(email.trim());
  const openWebsite = () => void Linking.openURL(siteLink("/forgot-password")).catch(() => undefined);

  const sendCode = async () => {
    if (!emailOk || busy || cooldown > 0) return;
    setBusy(true);
    setError(null);
    const result = await requestPasswordReset(email);
    setBusy(false);
    if (!result.ok) {
      haptic.error();
      setError({ field: result.field ?? "email", message: result.message });
      return;
    }
    haptic.success();
    setNotice(result.message || `If ${email.trim()} has an EPE LAWA account, a 6-digit code is on its way.`);
    setCooldown(RESEND_SECONDS);
    setStep("reset");
  };

  const finish = async () => {
    if (code.length !== 6 || !password || busy) return;
    setBusy(true);
    setError(null);
    const result = await completePasswordReset(email, code, password);
    setBusy(false);
    if (!result.ok) {
      haptic.error();
      setError({ field: result.field, message: result.message });
      return;
    }
    haptic.success();
    setSignedIn(Boolean(result.signedIn));
    setStep("done");
  };

  const leave = () => {
    if (!signedIn) {
      router.replace({ pathname: "/auth/sign-in" });
      return;
    }
    const intent = consumePendingIntent();
    if (intent) router.replace(intent);
    else router.replace("/(tabs)/home");
  };

  const title = step === "email" ? "Forgot your password?" : step === "reset" ? "Check your email" : "Password updated";
  const subtitle =
    step === "email"
      ? "Enter the email on your account and we’ll send you a 6-digit reset code."
      : step === "reset"
        ? notice
        : signedIn
          ? "You’re signed in with your new password. Other phones and browsers have been signed out."
          : "Your new password is saved. Sign in with it now.";

  return (
    <AuthShell eyebrow="Reset password" title={title} subtitle={subtitle} onClose={step === "reset" ? () => setStep("email") : goBack} closeIcon="chevron-back">
      {step === "email" ? (
        <>
          <TextField
            label="Email"
            value={email}
            onChangeText={(v) => {
              setEmail(v);
              setError(null);
            }}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={() => void sendCode()}
            placeholder="you@example.com"
            error={error?.message}
            autoFocus={!email}
          />
          <Button label={cooldown > 0 ? `Send again in ${cooldown}s` : "Send reset code"} icon="mail-outline" onPress={() => void sendCode()} disabled={!emailOk || cooldown > 0} loading={busy} fullWidth />
          {cooldown > 0 ? <Button label="I already have a code" variant="ghost" onPress={() => setStep("reset")} fullWidth /> : null}
        </>
      ) : step === "reset" ? (
        <>
          <View style={styles.sentTo}>
            <Ionicons name="mail-open-outline" size={18} color={colors.royalSteel} />
            <AppText variant="small" style={styles.flex} numberOfLines={1}>
              {email.trim()}
            </AppText>
            <Pressable onPress={() => setStep("email")} accessibilityRole="button" hitSlop={8}>
              <AppText variant="small" tone="accent" style={styles.bold}>
                Change
              </AppText>
            </Pressable>
          </View>
          <CodeInput
            value={code}
            onChange={(v) => {
              setCode(v);
              if (error?.field === "code") setError(null);
            }}
            onComplete={() => passwordRef.current?.focus()}
            error={error?.field === "code" ? error.message : null}
          />
          <TextField
            ref={passwordRef}
            label="New password"
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              if (error?.field === "password") setError(null);
            }}
            secureTextEntry={!showPassword}
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={() => void finish()}
            placeholder="At least 10 characters"
            error={error?.field === "password" ? error.message : null}
            trailing={
              <Pressable onPress={() => setShowPassword((v) => !v)} accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} hitSlop={10}>
                <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={20} color={colors.inkMuted} />
              </Pressable>
            }
          />
          <PasswordMeter password={password} />
          {error && error.field !== "code" && error.field !== "password" ? (
            <View style={styles.error} accessibilityLiveRegion="polite">
              <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
              <AppText variant="small" tone="danger" style={styles.flex}>
                {error.message}
              </AppText>
            </View>
          ) : null}
          <Button label="Save new password" icon="lock-closed-outline" onPress={() => void finish()} disabled={code.length !== 6 || !password} loading={busy} fullWidth />
          <Button label={cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"} variant="ghost" onPress={() => void sendCode()} disabled={cooldown > 0 || busy} fullWidth />
          <AppText variant="caption" style={styles.center}>
            The code works once and expires after 10 minutes. Check your spam folder if it hasn’t arrived.
          </AppText>
        </>
      ) : (
        <>
          <View style={styles.doneIcon}>
            <Ionicons name="shield-checkmark" size={36} color={colors.success} />
          </View>
          <Button label={signedIn ? "Continue" : "Sign in"} icon="arrow-forward" onPress={leave} fullWidth />
        </>
      )}

      {step !== "done" ? (
        <Pressable onPress={openWebsite} accessibilityRole="link" style={styles.web}>
          <Ionicons name="open-outline" size={14} color={colors.inkMuted} />
          <AppText variant="caption">Prefer the website? Reset on epelawa.com</AppText>
        </Pressable>
      ) : null}
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  center: { textAlign: "center" },
  sentTo: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.mist, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  error: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  doneIcon: { alignSelf: "center", width: 72, height: 72, borderRadius: 36, backgroundColor: colors.successSoft, alignItems: "center", justifyContent: "center" },
  web: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 36 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
