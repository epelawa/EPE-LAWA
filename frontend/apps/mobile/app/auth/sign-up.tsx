import { useState } from "react";
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, shadow, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { goBack } from "../../src/components/ui/detail-header";
import { register, signInAfterVerification, verifyCode } from "../../src/features/auth/register";
import { useAuth } from "../../src/stores/auth";
import { siteLink } from "../../src/lib/config";

type Step = "details" | "verify";

/**
 * Create an EPE LAWA account in the app through the website's signup
 * pipeline: details → 6-digit email code → signed in on this device.
 */
export default function SignUpScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const consumePendingIntent = useAuth((s) => s.consumePendingIntent);
  const [step, setStep] = useState<Step>("details");
  const [displayName, setDisplayName] = useState("");
  const [handle, setHandle] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [notice, setNotice] = useState("");

  // Same rules as the website (lib/member-handle.ts, lib/password-policy.ts); the server re-checks everything.
  const passwordChecks = [
    { label: "10+ characters", ok: password.length >= 10 },
    { label: "A letter", ok: /\p{L}/u.test(password) },
    { label: "A number", ok: /\d/.test(password) },
    { label: "A symbol", ok: /[^\p{L}\p{M}\d\s]/u.test(password) },
  ];
  const detailsValid =
    displayName.trim().length >= 2 && /^[a-z0-9_]{3,24}$/.test(handle) && /\S+@\S+\.\S+/.test(email.trim()) && passwordChecks.every((c) => c.ok);

  const finish = () => {
    const intent = consumePendingIntent();
    router.replace(intent ?? "/(tabs)/home");
  };

  const submitDetails = async () => {
    if (!detailsValid || busy) return;
    setBusy(true);
    setError(null);
    const result = await register({ email, password, handle, displayName });
    setBusy(false);
    if (!result.ok) {
      setError({ field: result.field, message: result.message });
      return;
    }
    if (result.stage === "existing") {
      setNotice(result.message);
      return;
    }
    if (result.stage === "verified") {
      const signedIn = await signInAfterVerification(email, password);
      if (signedIn.ok) finish();
      else setNotice(signedIn.message);
      return;
    }
    setNotice(result.message);
    setStep("verify");
  };

  const submitCode = async () => {
    if (!/^\d{6}$/.test(code.trim()) || busy) return;
    setBusy(true);
    setError(null);
    const result = await verifyCode(email, code);
    if (!result.ok) {
      setBusy(false);
      setError({ message: result.message });
      return;
    }
    const signedIn = await signInAfterVerification(email, password);
    setBusy(false);
    if (signedIn.ok) finish();
    else {
      setNotice(signedIn.message);
      router.replace("/auth/sign-in");
    }
  };

  const fieldError = (field: string) => (error?.field === field ? error.message : null);

  return (
    <LinearGradient colors={[colors.cloud, colors.mist]} style={styles.screen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => (step === "verify" ? setStep("details") : goBack())} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
            <Ionicons name="arrow-back" size={22} color={colors.navy} />
          </Pressable>

          <View style={styles.card}>
            <View style={styles.band}>
              <View style={styles.steps}>
                <View style={[styles.stepDot, styles.stepOn]} />
                <View style={[styles.stepDot, step === "verify" && styles.stepOn]} />
              </View>
              <AppText variant="headline" tone="inverse">
                {step === "details" ? "Join EPE LAWA" : "Check your email"}
              </AppText>
              <AppText variant="small" tone="inverseMuted">
                {step === "details" ? "One free account for the app and epelawa.com — post, react and follow your community." : notice || `We sent a 6-digit code to ${email.trim()}.`}
              </AppText>
            </View>

            <View style={styles.form}>
              {step === "details" ? (
                <>
                  <TextField label="Full name" value={displayName} onChangeText={setDisplayName} autoComplete="name" maxLength={60} error={fieldError("displayName")} placeholder="e.g. Adebayo Ogunleye" />
                  <TextField
                    label="Handle"
                    value={handle}
                    onChangeText={(v) => setHandle(v.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24))}
                    autoCapitalize="none"
                    autoCorrect={false}
                    error={fieldError("handle")}
                    hint="3–24 lowercase letters, numbers or underscores. Shown as @handle."
                    placeholder="adebayo_epe"
                  />
                  <TextField label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" error={fieldError("email")} placeholder="you@example.com" />
                  <TextField
                    label="Password"
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPassword}
                    autoComplete="new-password"
                    error={fieldError("password")}
                    trailing={
                      <Pressable onPress={() => setShowPassword((v) => !v)} accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} hitSlop={10}>
                        <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={20} color={colors.inkMuted} />
                      </Pressable>
                    }
                  />
                  <View style={styles.checks}>
                    {passwordChecks.map((check) => (
                      <View key={check.label} style={styles.check}>
                        <Ionicons name={check.ok ? "checkmark-circle" : "ellipse-outline"} size={14} color={check.ok ? colors.success : colors.silver} />
                        <AppText variant="caption" tone={check.ok ? "success" : "muted"}>
                          {check.label}
                        </AppText>
                      </View>
                    ))}
                  </View>
                </>
              ) : (
                <TextField
                  label="Verification code"
                  value={code}
                  onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  placeholder="123456"
                  style={styles.code}
                  hint="The code expires after a short while. Check your spam folder if it hasn’t arrived."
                />
              )}

              {notice && step === "details" ? (
                <View style={styles.notice}>
                  <Ionicons name="information-circle-outline" size={18} color={colors.royalSteel} />
                  <AppText variant="small" tone="soft" style={styles.flex}>
                    {notice}
                  </AppText>
                </View>
              ) : null}
              {error && !error.field ? (
                <View style={styles.error} accessibilityLiveRegion="polite">
                  <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                  <AppText variant="small" tone="danger" style={styles.flex}>
                    {error.message}
                  </AppText>
                </View>
              ) : null}

              {step === "details" ? (
                <Button label="Create account" onPress={() => void submitDetails()} disabled={!detailsValid} loading={busy} fullWidth />
              ) : (
                <>
                  <Button label="Verify and sign in" onPress={() => void submitCode()} disabled={code.length !== 6} loading={busy} fullWidth />
                  <Button label="Send a new code" variant="ghost" onPress={() => void submitDetails()} disabled={busy} fullWidth />
                </>
              )}

              <View style={styles.row}>
                <AppText variant="small" tone="muted">
                  Already a member?
                </AppText>
                <Pressable onPress={() => router.replace("/auth/sign-in")} accessibilityRole="link" hitSlop={8}>
                  <AppText variant="small" tone="accent" style={styles.bold}>
                    Sign in
                  </AppText>
                </Pressable>
              </View>
            </View>
          </View>

          <AppText variant="caption" style={styles.legal}>
            By creating an account you agree to the{" "}
            <AppText variant="caption" tone="accent" onPress={() => void Linking.openURL(siteLink("/terms"))}>
              Terms
            </AppText>{" "}
            and{" "}
            <AppText variant="caption" tone="accent" onPress={() => void Linking.openURL(siteLink("/privacy"))}>
              Privacy Policy
            </AppText>
            .
          </AppText>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  content: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.white, alignItems: "center", justifyContent: "center", ...shadow.card },
  card: { backgroundColor: colors.white, borderRadius: radius.xl, overflow: "hidden", ...shadow.raised },
  band: { backgroundColor: colors.navy, padding: spacing.xl, gap: spacing.sm },
  steps: { flexDirection: "row", gap: 6, marginBottom: spacing.sm },
  stepDot: { width: 28, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.25)" },
  stepOn: { backgroundColor: colors.iceBlue },
  form: { padding: spacing.xl, gap: spacing.md },
  code: { fontSize: 26, letterSpacing: 8, textAlign: "center", fontWeight: "700" },
  notice: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.mist, borderRadius: radius.md, padding: spacing.md },
  error: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  row: { flexDirection: "row", justifyContent: "center", gap: spacing.xs },
  checks: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md, marginTop: -spacing.xs },
  check: { flexDirection: "row", alignItems: "center", gap: 4 },
  legal: { textAlign: "center", paddingHorizontal: spacing.lg },
});
