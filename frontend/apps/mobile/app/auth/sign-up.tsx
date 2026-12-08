import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { useRouter } from "expo-router";
import { GoogleButton } from "../../src/components/auth/google-button";
import { suggestHandle } from "../../src/features/profile/handle";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { goBack } from "../../src/components/ui/detail-header";
import { register, signInAfterVerification, verifyCode } from "../../src/features/auth/register";
import { useAuth } from "../../src/stores/auth";
import { siteLink } from "../../src/lib/config";
import { openInApp } from "../../src/lib/browser";
import { haptic } from "../../src/lib/haptics";
import { AuthShell } from "../../src/components/auth/auth-shell";
import { CodeInput } from "../../src/components/auth/code-input";
import { PasswordMeter } from "../../src/components/auth/password-meter";
import { passwordChecks as checksFor } from "../../src/features/auth/account";
import { normalisePhone } from "../../src/features/chat/contacts";
import { applyPendingPhone, forgetPendingPhone, rememberSignupPhone } from "../../src/features/chat/phone-link";

type Step = "details" | "verify";

/**
 * Create an EPE LAWA account in the app through the website's signup
 * pipeline: details → 6-digit email code → signed in on this device.
 */
export default function SignUpScreen() {
  const router = useRouter();
  const consumePendingIntent = useAuth((s) => s.consumePendingIntent);
  const [step, setStep] = useState<Step>("details");
  const [displayName, setDisplayName] = useState("");
  const [handle, setHandle] = useState("");
  const [handleEdited, setHandleEdited] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Optional: lets friends who have this number find you in chats (only a hash is stored).
  const [phone, setPhone] = useState("");
  const [findable, setFindable] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  // Same rules as the website (lib/member-handle.ts, lib/password-policy.ts); the server re-checks everything.
  const passwordChecks = checksFor(password);
  const phoneOk = !phone.trim() || normalisePhone(phone) !== null;
  const detailsValid =
    displayName.trim().length >= 2 && /^[a-z0-9_]{3,24}$/.test(handle) && /\S+@\S+\.\S+/.test(email.trim()) && passwordChecks.every((c) => c.ok) && phoneOk;

  const finish = () => {
    haptic.success();
    void applyPendingPhone();
    const intent = consumePendingIntent();
    router.replace(intent ?? "/(tabs)/home");
  };

  const submitDetails = async () => {
    if (!detailsValid || busy) return;
    setBusy(true);
    setError(null);
    if (phone.trim() && findable) await rememberSignupPhone(phone);
    else forgetPendingPhone();
    const result = await register({ email, password, handle, displayName });
    setBusy(false);
    if (!result.ok) {
      haptic.error();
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
    setCode("");
    setCooldown(60);
    setStep("verify");
  };

  const submitCode = async (value = code) => {
    if (!/^\d{6}$/.test(value.trim()) || busy) return;
    setBusy(true);
    setError(null);
    const result = await verifyCode(email, value);
    if (!result.ok) {
      setBusy(false);
      haptic.error();
      setError({ field: "code", message: result.message });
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
    <AuthShell
      step={step === "details" ? "Step 1 of 2" : "Step 2 of 2"}
      title={step === "details" ? "Join EPE LAWA" : "Check your email"}
      subtitle={step === "details" ? "One free account for the app and epelawa.com — post, react and follow your community." : notice || `We sent a 6-digit code to ${email.trim()}.`}
      onClose={() => (step === "verify" ? setStep("details") : goBack())}
      closeIcon="chevron-back"
      footer={
        <AppText variant="caption" style={styles.legal}>
          By creating an account you agree to the{" "}
          <AppText variant="caption" tone="accent" onPress={() => router.push("/legal/terms")}>
            Terms
          </AppText>{" "}
          and{" "}
          <AppText variant="caption" tone="accent" onPress={() => router.push("/legal/privacy")}>
            Privacy Policy
          </AppText>
          .
        </AppText>
      }
    >
      <View style={styles.steps} accessibilityLabel={step === "details" ? "Step 1 of 2" : "Step 2 of 2"}>
        <View style={[styles.stepBar, styles.stepOn]} />
        <View style={[styles.stepBar, step === "verify" && styles.stepOn]} />
      </View>
      {step === "details" ? (
        <>
          <GoogleButton label="Sign up with Google" />
          <TextField
            label="Full name"
            value={displayName}
            onChangeText={(v) => {
              setDisplayName(v);
              // Auto-give a username from the name until the member edits it themselves.
              if (!handleEdited) setHandle(suggestHandle(v));
            }} autoComplete="name" textContentType="name" maxLength={60} error={fieldError("displayName")} placeholder="e.g. Adebayo Ogunleye" />
          <TextField
            label="Handle"
            value={handle}
            onChangeText={(v) => {
              setHandleEdited(true);
              setHandle(v.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24));
            }}
            autoCapitalize="none"
            autoCorrect={false}
            error={fieldError("handle")}
            hint={handle ? `You’ll appear as @${handle}${handleEdited ? "" : " · suggested from your name, change it any time"}` : "3–24 lowercase letters, numbers or underscores. We’ll suggest one from your name."}
            placeholder="adebayo_epe"
            trailing={<AppText variant="subtitle" tone="muted">@</AppText>}
          />
          <TextField
            label="Phone number (optional)"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            maxLength={20}
            placeholder="0803 123 4567"
            error={phoneOk ? null : "Enter a valid number, like 0803 123 4567 or +234 803 123 4567."}
            hint="So friends who have your number can find you in chats. It's never shown to anyone."
          />
          {phone.trim() ? (
            <View style={styles.toggle}>
              <AppText variant="small" style={styles.flex}>Let people who have my number find me</AppText>
              <Switch value={findable} onValueChange={setFindable} accessibilityLabel="Let people who have my number find me" />
            </View>
          ) : null}
          <TextField label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" textContentType="emailAddress" keyboardType="email-address" error={fieldError("email")} placeholder="you@example.com" />
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoComplete="new-password"
            textContentType="newPassword"
            error={fieldError("password")}
            trailing={
              <Pressable onPress={() => setShowPassword((v) => !v)} accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} hitSlop={10}>
                <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={20} color={colors.inkMuted} />
              </Pressable>
            }
          />
          <PasswordMeter password={password} />
        </>
      ) : (
        <>
          <CodeInput
            label="Verification code"
            value={code}
            onChange={(v) => {
              setCode(v);
              if (error) setError(null);
            }}
            onComplete={(v) => void submitCode(v)}
            error={error?.field === "code" ? error.message : null}
          />
          <AppText variant="caption">The code expires after a short while. Check your spam folder if it hasn’t arrived.</AppText>
        </>
      )}

      {notice && step === "details" ? (
        <View style={styles.notice}>
          <Ionicons name="information-circle-outline" size={18} color={colors.royalSteel} />
          <AppText variant="small" tone="soft" style={styles.flex}>
            {notice}
          </AppText>
        </View>
      ) : null}
      {error && (!error.field || (step === "verify" && error.field !== "code")) ? (
        <View style={styles.error} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
          <AppText variant="small" tone="danger" style={styles.flex}>
            {error.message}
          </AppText>
        </View>
      ) : null}

      {step === "details" ? (
        <Button label="Create account" icon="person-add-outline" onPress={() => void submitDetails()} disabled={!detailsValid} loading={busy} fullWidth />
      ) : (
        <>
          <Button label="Verify and sign in" icon="checkmark-circle-outline" onPress={() => void submitCode()} disabled={code.length !== 6} loading={busy} fullWidth />
          <Button label={cooldown > 0 ? `Send a new code in ${cooldown}s` : "Send a new code"} variant="ghost" onPress={() => void submitDetails()} disabled={busy || cooldown > 0} fullWidth />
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
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  steps: { flexDirection: "row", gap: 6 },
  stepBar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.hairline },
  stepOn: { backgroundColor: colors.badgeFill },
  notice: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.mist, borderRadius: radius.md, padding: spacing.md },
  error: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  row: { flexDirection: "row", justifyContent: "center", gap: spacing.xs },
  toggle: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  legal: { textAlign: "center", paddingHorizontal: spacing.lg },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
