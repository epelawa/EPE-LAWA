import { useMemo, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Feather } from "@expo/vector-icons";
import { Link, router } from "expo-router";
import { AppText } from "../../src/components/ui/text";
import { colors, radius, spacing } from "../../src/theme";
import { signIn } from "../../src/features/auth/queries";
import { useAuth } from "../../src/stores/auth";
import { SITE_ORIGIN } from "../../src/features/news/queries";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function Field({
  label,
  value,
  onChangeText,
  secure,
  trailing,
  keyboard,
  textContentType,
  invalid,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  secure?: boolean;
  trailing?: ReactNode;
  keyboard?: "default" | "email-address";
  textContentType?: "emailAddress" | "password";
  invalid?: boolean;
}) {
  return (
    <View style={styles.fieldWrap}>
      <AppText variant="caption" style={styles.fieldLabel}>
        {label}
      </AppText>
      <View style={[styles.field, invalid ? styles.fieldInvalid : null]}>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={secure}
          keyboardType={keyboard}
          autoCapitalize="none"
          autoCorrect={false}
          textContentType={textContentType}
          placeholderTextColor={colors.charcoalMuted}
        />
        {trailing}
      </View>
    </View>
  );
}

export default function SignInScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const emailInvalid = useMemo(() => email.length > 0 && !EMAIL_PATTERN.test(email.trim()), [email]);

  const submit = async () => {
    if (busy) return;
    if (!EMAIL_PATTERN.test(email.trim())) {
      setMessage("Enter a valid email address.");
      return;
    }
    if (!password) {
      setMessage("Enter your password.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await signIn(email, password);
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      const intent = useAuth.getState().consumePendingIntent();
      if (intent) router.replace(intent);
      else router.replace("/(tabs)/home");
    } catch {
      setMessage("We couldn’t sign you in just now. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <LinearGradient colors={[colors.ivory, colors.sand]} style={styles.backdrop}>
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <View style={styles.band}>
              <AppText variant="headline" style={styles.bandTitle}>
                Welcome back
              </AppText>
              <AppText variant="caption" style={styles.bandSubtitle}>
                Sign in to post in the Village Square, save stories and manage your profile.
              </AppText>
            </View>

            <View style={styles.form}>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                keyboard="email-address"
                textContentType="emailAddress"
                invalid={emailInvalid}
              />
              <Field
                label="Password"
                value={password}
                onChangeText={setPassword}
                secure={!showPassword}
                textContentType="password"
                trailing={
                  <Pressable
                    onPress={() => setShowPassword((visible) => !visible)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                  >
                    <Feather name={showPassword ? "eye-off" : "eye"} size={18} color={colors.charcoalMuted} />
                  </Pressable>
                }
              />

              {message ? (
                <AppText variant="caption" style={styles.error} role="alert">
                  {message}
                </AppText>
              ) : null}

              <Pressable onPress={() => router.push("/auth/forgot-password")} hitSlop={8} accessibilityRole="link">
                <AppText variant="caption" style={styles.link}>
                  Forgot your password?
                </AppText>
              </Pressable>

              <Pressable
                onPress={submit}
                disabled={busy}
                accessibilityRole="button"
                style={[styles.submit, busy ? styles.submitBusy : null]}
              >
                <AppText variant="title" style={styles.submitText}>
                  {busy ? "Signing in…" : "Sign in"}
                </AppText>
              </Pressable>

              <Pressable onPress={() => router.push("/auth/sign-up")} hitSlop={8} accessibilityRole="link">
                <AppText variant="caption" style={styles.link}>
                  New to EPE LAWA? Create an account
                </AppText>
              </Pressable>

              <AppText variant="caption" style={styles.legal}>
                By continuing you agree to our{" "}
                <Link href={`${SITE_ORIGIN}/terms`} style={styles.link}>
                  Terms of Service
                </Link>{" "}
                and{" "}
                <Link href={`${SITE_ORIGIN}/privacy`} style={styles.link}>
                  Privacy Policy
                </Link>
                .
              </AppText>

              <View style={styles.switchRow}>
                <AppText variant="caption">New to EPE LAWA? </AppText>
                <Link href={`${SITE_ORIGIN}/login`} style={styles.link}>
                  <AppText variant="caption" style={styles.link}>
                    Create an account
                  </AppText>
                </Link>
              </View>
              <AppText variant="caption" style={styles.switchNote}>
                Accounts are shared with epelawa.com — the same sign-in works here and on the website.
              </AppText>
            </View>
          </View>

          <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.guest}>
            <AppText variant="caption" style={styles.guestText}>
              Continue as a guest
            </AppText>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: "center",
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
    overflow: "hidden",
  },
  band: {
    backgroundColor: colors.forest,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    gap: spacing.xs,
  },
  bandTitle: {
    color: colors.white,
  },
  bandSubtitle: {
    color: colors.sand,
  },
  form: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  fieldWrap: {
    gap: spacing.xs,
  },
  fieldLabel: {
    color: colors.charcoalMuted,
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.ivory,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  fieldInvalid: {
    borderColor: colors.danger,
  },
  input: {
    flex: 1,
    paddingVertical: spacing.md,
    fontSize: 15,
    color: colors.charcoal,
  },
  error: {
    color: colors.danger,
  },
  link: {
    color: colors.forest,
    fontWeight: "700",
  },
  submit: {
    backgroundColor: colors.charcoal,
    borderRadius: radius.md,
    alignItems: "center",
    paddingVertical: spacing.md,
    marginTop: spacing.xs,
  },
  submitBusy: {
    opacity: 0.6,
  },
  submitText: {
    color: colors.white,
  },
  legal: {
    color: colors.charcoalMuted,
    textAlign: "center",
    lineHeight: 18,
  },
  switchRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
  },
  switchNote: {
    color: colors.charcoalMuted,
    textAlign: "center",
  },
  guest: {
    alignSelf: "center",
    padding: spacing.lg,
  },
  guestText: {
    color: colors.charcoalMuted,
    fontWeight: "600",
  },
});
