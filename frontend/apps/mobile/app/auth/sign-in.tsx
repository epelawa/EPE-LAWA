import { useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, shadow, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { TextField } from "../../src/components/ui/text-field";
import { goBack } from "../../src/components/ui/detail-header";
import { signIn } from "../../src/features/auth/queries";
import { useAuth } from "../../src/stores/auth";
import { siteLink } from "../../src/lib/config";

const LOGO = require("../../assets/brand-logo.png");

/**
 * Sign in with the same EPE LAWA account used on epelawa.com. A floating card
 * on a soft cloud→mist gradient with a navy welcome band; guests can always
 * back out. After sign-in the person returns to what they were doing.
 */
export default function SignInScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const consumePendingIntent = useAuth((s) => s.consumePendingIntent);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const valid = /\S+@\S+\.\S+/.test(email.trim()) && password.length > 0;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const result = await signIn(email, password);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    const intent = consumePendingIntent();
    if (intent) router.replace(intent);
    else if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  };

  return (
    <LinearGradient colors={[colors.cloud, colors.mist]} style={styles.screen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
          <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Close" style={styles.close}>
            <Ionicons name="close" size={22} color={colors.navy} />
          </Pressable>

          <View style={styles.card}>
            <View style={[styles.band, { backgroundColor: colors.navy }]}>
              <View style={styles.logoChip}>
                <Image source={LOGO} style={styles.logo} contentFit="contain" accessibilityLabel="EPE LAWA" />
              </View>
              <AppText variant="headline" tone="inverse">
                Welcome back
              </AppText>
              <AppText variant="small" tone="inverseMuted">
                Sign in to post in the Village Square, react and get alerts on your account.
              </AppText>
            </View>

            <View style={styles.form}>
              <TextField
                label="Email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                textContentType="emailAddress"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                placeholder="you@example.com"
              />
              <TextField
                ref={passwordRef}
                label="Password"
                value={password}
                onChangeText={setPassword}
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
              <Pressable onPress={() => router.push("/auth/forgot-password")} accessibilityRole="link" style={styles.forgot}>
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
                style={({ pressed }) => [styles.submit, { backgroundColor: colors.ink }, (!valid || busy) && styles.submitOff, pressed && styles.pressed]}
              >
                <AppText variant="subtitle" tone="inverse">
                  {busy ? "Signing in…" : "Sign in"}
                </AppText>
              </Pressable>

              <View style={styles.signupRow}>
                <AppText variant="small" tone="muted">
                  New to EPE LAWA?
                </AppText>
                <Pressable onPress={() => router.push("/auth/sign-up")} accessibilityRole="link" hitSlop={8}>
                  <AppText variant="small" tone="accent" style={styles.bold}>
                    Create an account
                  </AppText>
                </Pressable>
              </View>
            </View>
          </View>

          <Pressable onPress={goBack} accessibilityRole="button" style={styles.guest}>
            <AppText variant="subtitle" tone="accent">
              Continue as a guest
            </AppText>
          </Pressable>

          <AppText variant="caption" style={styles.legal}>
            By continuing you agree to the{" "}
            <AppText variant="caption" tone="accent" onPress={() => void Linking.openURL(siteLink("/terms"))}>
              Terms
            </AppText>{" "}
            and{" "}
            <AppText variant="caption" tone="accent" onPress={() => void Linking.openURL(siteLink("/privacy"))}>
              Privacy Policy
            </AppText>
            . Your account is shared with epelawa.com.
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
  pressed: { opacity: 0.9 },
  content: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  close: { alignSelf: "flex-end", width: 44, height: 44, borderRadius: 22, backgroundColor: colors.white, alignItems: "center", justifyContent: "center", ...shadow.card },
  card: { backgroundColor: colors.white, borderRadius: radius.xl, overflow: "hidden", ...shadow.raised },
  band: { padding: spacing.xl, gap: spacing.sm },
  logoChip: { alignSelf: "flex-start", backgroundColor: colors.white, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: 4, marginBottom: spacing.sm },
  logo: { width: 86, height: 48 },
  form: { padding: spacing.xl, gap: spacing.md },
  forgot: { alignSelf: "flex-end", minHeight: 32, justifyContent: "center" },
  error: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  submit: { height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  submitOff: { opacity: 0.45 },
  signupRow: { flexDirection: "row", justifyContent: "center", gap: spacing.xs, flexWrap: "wrap" },
  guest: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.lg },
  legal: { textAlign: "center", paddingHorizontal: spacing.lg },
});
