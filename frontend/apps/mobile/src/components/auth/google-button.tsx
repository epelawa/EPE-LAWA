import { useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow, spacing } from "../../theme";
import { AppText } from "../ui/text";
import { showToast } from "../ui/dialog";
import { signInWithGoogle } from "../../features/auth/google";
import { appleSignInAvailable, signInWithApple } from "../../features/auth/apple";
import { useAuth } from "../../stores/auth";
import { errorMessage } from "../../lib/errors";
import { haptic } from "../../lib/haptics";

/**
 * iPhone: Apple's official "Sign in with Apple" button, shown first (App Store
 * guideline 4.8 asks for it whenever Google sign-in is offered).
 */
function AppleButton({ mode, onDone }: { mode: "sign-in" | "sign-up"; onDone: () => void }) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void appleSignInAvailable().then((ok) => { if (live) setAvailable(ok); });
    return () => { live = false; };
  }, []);
  if (Platform.OS !== "ios" || !available) return null;
  // Loaded only on iPhone, where the native module exists.
  const Apple = require("expo-apple-authentication") as typeof import("expo-apple-authentication");
  const onPress = async () => {
    if (busy) return;
    haptic.select();
    setBusy(true);
    try {
      if ((await signInWithApple()) !== "signed_in") return;
      haptic.success();
      showToast("Signed in with Apple", { icon: "checkmark-circle" });
      onDone();
    } catch (cause) {
      haptic.error();
      showToast(errorMessage(cause), { icon: "alert-circle-outline" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View pointerEvents={busy ? "none" : "auto"} style={busy && styles.busy}>
      <Apple.AppleAuthenticationButton
        buttonType={mode === "sign-up" ? Apple.AppleAuthenticationButtonType.SIGN_UP : Apple.AppleAuthenticationButtonType.CONTINUE}
        buttonStyle={Apple.AppleAuthenticationButtonStyle.BLACK}
        cornerRadius={26}
        style={styles.apple}
        onPress={() => void onPress()}
      />
    </View>
  );
}

/** Sign in with Apple (iPhone) + "Continue with Google" + an "or use email" divider. New members get an automatic username. */
export function GoogleButton({ label = "Continue with Google" }: { label?: string }) {
  const [busy, setBusy] = useState(false);
  const consumePendingIntent = useAuth((s) => s.consumePendingIntent);
  const leave = () => {
    const intent = consumePendingIntent();
    if (intent) router.replace(intent as never);
    else if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  };

  const onPress = async () => {
    if (busy) return;
    haptic.select();
    setBusy(true);
    try {
      const outcome = await signInWithGoogle();
      if (outcome !== "signed_in") return;
      haptic.success();
      showToast("Signed in with Google", { icon: "checkmark-circle" });
      leave();
    } catch (cause) {
      haptic.error();
      showToast(errorMessage(cause), { icon: "alert-circle-outline" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <AppleButton mode={label.startsWith("Sign up") ? "sign-up" : "sign-in"} onDone={leave} />
      <Pressable onPress={() => void onPress()} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy }} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
        {busy ? <ActivityIndicator color={colors.ink} /> : <Ionicons name="logo-google" size={20} color="#4285F4" />}
        <AppText variant="subtitle" style={styles.label}>
          {busy ? "Opening Google…" : label}
        </AppText>
      </Pressable>
      <View style={styles.divider} accessible={false}>
        <View style={styles.line} />
        <AppText variant="caption" tone="muted">
          or use email
        </AppText>
        <View style={styles.line} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  button: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
    ...shadow.card,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.985 }] },
  label: { color: colors.ink },
  divider: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  apple: { height: 52, width: "100%" },
  busy: { opacity: 0.6 },
  line: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline },
});
