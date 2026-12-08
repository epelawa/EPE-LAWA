import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Animated, Pressable, StyleSheet, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { GoogleButton } from "../../src/components/auth/google-button";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { TextField } from "../../src/components/ui/text-field";
import { goBack } from "../../src/components/ui/detail-header";
import { AuthShell } from "../../src/components/auth/auth-shell";
import { signIn } from "../../src/features/auth/queries";
import { useAuth } from "../../src/stores/auth";
import { siteLink } from "../../src/lib/config";
import { openInApp } from "../../src/lib/browser";
import { haptic } from "../../src/lib/haptics";

import { forgetSavedLogin, lastEmail, loadSavedLogin, saveLogin } from "../../src/features/auth/remember";

/** A quick side-to-side nudge when sign-in fails. */
function useShake() {
  const x = useRef(new Animated.Value(0)).current;
  const shake = () => {
    x.setValue(0);
    Animated.sequence(
      [10, -10, 7, -7, 3, 0].map((toValue) => Animated.timing(x, { toValue, duration: 45, useNativeDriver: true })),
    ).start();
  };
  return { style: { transform: [{ translateX: x }] }, shake };
}

/**
 * Sign in with the same EPE LAWA account used on epelawa.com. Centred card on
 * a soft cloud→mist gradient, framed by the animated navy hero above and the
 * Epe motif strip below (AuthShell). Guests can always back out; after
 * sign-in the person returns to exactly what they were doing.
 */
export default function SignInScreen() {
  const router = useRouter();
  const consumePendingIntent = useAuth((s) => s.consumePendingIntent);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);
  const [auto, setAuto] = useState(false);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const autoTried = useRef(false);
  const { style: shakeStyle, shake } = useShake();

  const emailOk = /\S+@\S+\.\S+/.test(email.trim());
  const valid = emailOk && password.length > 0;

  const submit = async (override?: { email: string; password: string }) => {
    const useEmail = override?.email ?? email;
    const usePassword = override?.password ?? password;
    if (busy || !/\S+@\S+\.\S+/.test(useEmail.trim()) || !usePassword) return;
    setBusy(true);
    setError(null);
    const result = await signIn(useEmail, usePassword);
    setBusy(false);
    setAuto(false);
    if (!result.ok) {
      haptic.error();
      shake();
      // A saved password that no longer works is removed, so it is never retried.
      if (override) await forgetSavedLogin();
      setError(override ? `${result.message} Type your password to sign in again.` : result.message);
      if (override) setPassword("");
      return;
    }
    haptic.success();
    if (remember) void saveLogin(useEmail, usePassword);
    else void forgetSavedLogin();
    const intent = consumePendingIntent();
    if (intent) router.replace(intent);
    else if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  };

  // Remember me: fill in the saved email and password and sign in on our own.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const saved = await loadSavedLogin();
      if (!alive) return;
      if (!saved) {
        const known = await lastEmail();
        if (alive && known) setEmail((current) => current || known);
        return;
      }
      setEmail(saved.email);
      setPassword(saved.password);
      if (autoTried.current) return;
      autoTried.current = true;
      setAuto(true);
      await submit(saved);
    })();
    return () => {
      alive = false;
    };
    // Runs once when the screen opens.
  }, []);

  const useAnotherAccount = () => {
    void forgetSavedLogin();
    setAuto(false);
    setEmail("");
    setPassword("");
    setError(null);
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to post in the Village Square, react to stories and get alerts on your account."
      onClose={goBack}
      backdrop={[colors.cloud, colors.mist]}
      footer={
        <>
          <Pressable onPress={goBack} accessibilityRole="button" style={styles.guest}>
            <Ionicons name="walk-outline" size={18} color={colors.royalSteel} />
            <AppText variant="subtitle" tone="accent">
              Continue as a guest
            </AppText>
          </Pressable>
          <AppText variant="caption" style={styles.legal}>
            By continuing you agree to the{" "}
            <AppText variant="caption" tone="accent" onPress={() => router.push("/legal/terms")}>
              Terms
            </AppText>{" "}
            and{" "}
            <AppText variant="caption" tone="accent" onPress={() => router.push("/legal/privacy")}>
              Privacy Policy
            </AppText>
            . One account works here and on epelawa.com.
          </AppText>
        </>
      }
    >
      <Animated.View style={[styles.form, shakeStyle]}>
        <GoogleButton label="Continue with Google" />
        <TextField
          label="Email"
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            if (error) setError(null);
          }}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          placeholder="you@example.com"
          trailing={emailOk ? <Ionicons name="checkmark-circle" size={18} color={colors.success} accessibilityLabel="Email looks right" /> : null}
        />
        <TextField
          ref={passwordRef}
          label="Password"
          value={password}
          onChangeText={(v) => {
            setPassword(v);
            if (error) setError(null);
          }}
          secureTextEntry={!showPassword}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
          placeholder="Your password"
          trailing={
            <Pressable onPress={() => setShowPassword((v) => !v)} accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} hitSlop={10}>
              <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={20} color={colors.inkMuted} />
            </Pressable>
          }
        />
        <Pressable
          onPress={() => setRemember((v) => !v)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: remember }}
          accessibilityLabel="Remember me on this phone"
          style={styles.remember}
        >
          <Ionicons name={remember ? "checkbox" : "square-outline"} size={20} color={remember ? colors.royalSteel : colors.inkMuted} />
          <AppText variant="small" style={styles.flex}>Remember me on this phone</AppText>
        </Pressable>
        {auto ? (
          <View style={styles.autoNote} accessibilityLiveRegion="polite">
            <Ionicons name="finger-print-outline" size={18} color={colors.royalSteel} />
            <AppText variant="small" style={styles.flex}>Signing you in as {email}…</AppText>
          </View>
        ) : null}
        <Pressable onPress={() => router.push({ pathname: "/auth/forgot-password", params: emailOk ? { email: email.trim() } : {} })} accessibilityRole="link" style={styles.forgot}>
          <AppText variant="small" tone="accent" style={styles.bold}>
            Forgot password?
          </AppText>
        </Pressable>

        {error ? (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            <AppText variant="small" tone="danger" style={styles.flex}>
              {error}
            </AppText>
          </View>
        ) : null}

        <Pressable
          onPress={() => void submit()}
          disabled={!valid || busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: !valid || busy, busy }}
          style={({ pressed }) => [styles.submitWrap, (!valid || busy) && styles.submitOff, pressed && styles.pressed]}
        >
          <LinearGradient colors={[colors.ink, colors.navy]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.submit}>
            <AppText variant="subtitle" tone="inverse">
              {busy ? "Signing in…" : "Sign in"}
            </AppText>
            {busy ? null : <Ionicons name="arrow-forward" size={18} color={colors.white} />}
          </LinearGradient>
        </Pressable>

        <View style={styles.divider}>
          <View style={styles.rule} />
          <AppText variant="caption">New here?</AppText>
          <View style={styles.rule} />
        </View>

        <Pressable onPress={() => router.push("/auth/sign-up")} accessibilityRole="link" style={({ pressed }) => [styles.create, pressed && styles.pressed]}>
          <Ionicons name="person-add-outline" size={18} color={colors.heading} />
          <AppText variant="subtitle" style={{ color: colors.heading }}>
            Create a free account
          </AppText>
        </Pressable>

        {email || password ? (
          <Pressable onPress={useAnotherAccount} accessibilityRole="button" style={styles.forgot}>
            <AppText variant="small" tone="accent" style={styles.bold}>
              Use another account
            </AppText>
          </Pressable>
        ) : null}
      </Animated.View>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  pressed: { opacity: 0.9 },
  form: { gap: spacing.md },
  remember: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 40 },
  autoNote: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.mist },
  forgot: { alignSelf: "flex-end", minHeight: 32, justifyContent: "center" },
  error: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  submitWrap: { borderRadius: 26, overflow: "hidden" },
  submit: { height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: spacing.sm },
  submitOff: { opacity: 0.45 },
  divider: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.xs },
  rule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline },
  create: { height: 50, borderRadius: 25, borderWidth: 1.5, borderColor: colors.hairline, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, backgroundColor: colors.cloud },
  guest: { alignSelf: "center", minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.lg },
  legal: { textAlign: "center", paddingHorizontal: spacing.lg },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
