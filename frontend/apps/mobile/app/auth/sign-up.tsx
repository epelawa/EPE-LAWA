import { useMemo, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import { AppText } from "../../src/components/ui/text";
import { colors, radius, spacing } from "../../src/theme";
import { register, signInAfterVerification, verifyCode } from "../../src/features/auth/register";
import { useAuth } from "../../src/stores/auth";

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
  hint,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  secure?: boolean;
  trailing?: ReactNode;
  keyboard?: "default" | "email-address";
  textContentType?: "emailAddress" | "password" | "username" | "nickname" | "newPassword" | "oneTimeCode";
  invalid?: boolean;
  hint?: string;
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
      {hint ? <AppText variant="caption" style={styles.hint}>{hint}</AppText> : null}
    </View>
  );
}

export default function SignUpScreen() {
  const [step, setStep] = useState<"details" | "code">("details");
  const [displayName, setDisplayName] = useState("");
  const [handle, setHandle] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const emailInvalid = useMemo(() => email.length > 0 && !EMAIL_PATTERN.test(email.trim()), [email]);

  const submitDetails = async () => {
    if (busy) return;
    setMessage(null);
    setFieldErrors({});
    if (!displayName.trim()) return setMessage("Enter a display name.");
    if (!handle.trim()) return setMessage("Choose a handle.");
    if (!EMAIL_PATTERN.test(email.trim())) return setMessage("Enter a valid email address.");
    if (password.length < 8) return setMessage("Choose a password of at least 8 characters.");
    setBusy(true);
    try {
      const result = await register({ email, password, handle, displayName });
      if (!result.ok) {
        if (result.field) setFieldErrors({ [result.field]: result.message });
        setMessage(result.message);
        return;
      }
      if (result.stage === "existing") {
        setMessage(result.message);
        return;
      }
      setStep("code");
      setMessage(result.message);
    } catch {
      setMessage("We couldn't reach account setup. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async () => {
    if (busy) return;
    setMessage(null);
    if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) return setMessage("Enter the 6-digit code from your email.");
    setBusy(true);
    try {
      const result = await verifyCode(email, code);
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      // Device-side session with the password the member just chose.
      const signedIn = await signInAfterVerification(email, password);
      if (!signedIn.ok) {
        setMessage(signedIn.message);
        return;
      }
      const intent = useAuth.getState().consumePendingIntent();
      if (intent) router.replace(intent);
      else router.replace("/(tabs)/home");
    } catch {
      setMessage("We couldn't complete that request. Check your connection and try again.");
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
                {step === "details" ? "Join EPE LAWA" : "Check your email"}
              </AppText>
              <AppText variant="caption" style={styles.bandSubtitle}>
                {step === "details"
                  ? "Create your account to post in the Village Square, save stories and manage your profile."
                  : `Enter the 6-digit code we emailed to ${email.trim()}.`}
              </AppText>
            </View>

            {step === "details" ? (
              <View style={styles.form}>
                <Field
                  label="Display name"
                  value={displayName}
                  onChangeText={setDisplayName}
                  textContentType="nickname"
                  invalid={!!fieldErrors.displayName}
                  hint="Shown on your posts."
                />
                <Field
                  label="Handle"
                  value={handle}
                  onChangeText={setHandle}
                  textContentType="username"
                  invalid={!!fieldErrors.handle}
                  hint="3–24 letters, numbers or underscores."
                />
                <Field
                  label="Email"
                  value={email}
                  onChangeText={setEmail}
                  keyboard="email-address"
                  textContentType="emailAddress"
                  invalid={emailInvalid || !!fieldErrors.email}
                />
                <Field
                  label="Password"
                  value={password}
                  onChangeText={setPassword}
                  secure={!showPassword}
                  textContentType="newPassword"
                  invalid={!!fieldErrors.password}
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
                <Pressable
                  onPress={() => void submitDetails()}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Create account"
                  style={({ pressed }) => [styles.primary, (pressed || busy) && styles.pressed]}
                >
                  <AppText variant="title" style={styles.primaryText}>
                    {busy ? "Creating your account…" : "Create account"}
                  </AppText>
                </Pressable>
                <Pressable onPress={() => router.back()} accessibilityRole="link" hitSlop={8}>
                  <AppText variant="caption" style={styles.link}>
                    I already have an account — sign in
                  </AppText>
                </Pressable>
              </View>
            ) : (
              <View style={styles.form}>
                <Field
                  label="6-digit code"
                  value={code}
                  onChangeText={setCode}
                  keyboard="default"
                  textContentType="oneTimeCode"
                />
                {message ? (
                  <AppText variant="caption" style={styles.error} role="alert">
                    {message}
                  </AppText>
                ) : null}
                <Pressable
                  onPress={() => void submitCode()}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Verify code"
                  style={({ pressed }) => [styles.primary, (pressed || busy) && styles.pressed]}
                >
                  <AppText variant="title" style={styles.primaryText}>
                    {busy ? "Verifying…" : "Verify and finish"}
                  </AppText>
                </Pressable>
                <Pressable onPress={() => setStep("details")} accessibilityRole="link" hitSlop={8}>
                  <AppText variant="caption" style={styles.link}>
                    Change my details
                  </AppText>
                </Pressable>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: "center", padding: spacing.lg },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
    overflow: "hidden",
  },
  band: { backgroundColor: colors.forest, padding: spacing.lg, gap: spacing.xs },
  bandTitle: { color: colors.ivory },
  bandSubtitle: { color: colors.sand },
  form: { padding: spacing.lg, gap: spacing.md },
  fieldWrap: { gap: 4 },
  fieldLabel: { fontWeight: "600" },
  field: {
    flexDirection: "row",
    alignItems: "center",
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
  },
  fieldInvalid: { borderColor: colors.danger },
  input: { flex: 1, height: 44, color: colors.charcoal },
  hint: { color: colors.charcoalMuted },
  error: { color: colors.danger },
  primary: { backgroundColor: colors.forest, borderRadius: radius.sm, alignItems: "center", paddingVertical: spacing.md },
  primaryText: { color: colors.ivory },
  pressed: { opacity: 0.85 },
  link: { color: colors.forest, fontWeight: "600", textAlign: "center" },
});
