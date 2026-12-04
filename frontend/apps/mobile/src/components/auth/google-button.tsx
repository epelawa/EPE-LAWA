import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow, spacing } from "../../theme";
import { AppText } from "../ui/text";
import { showToast } from "../ui/dialog";
import { signInWithGoogle } from "../../features/auth/google";
import { useAuth } from "../../stores/auth";
import { errorMessage } from "../../lib/errors";
import { haptic } from "../../lib/haptics";

/** "Continue with Google" + an "or use email" divider. New members get an automatic username. */
export function GoogleButton({ label = "Continue with Google" }: { label?: string }) {
  const [busy, setBusy] = useState(false);
  const consumePendingIntent = useAuth((s) => s.consumePendingIntent);

  const onPress = async () => {
    if (busy) return;
    haptic.select();
    setBusy(true);
    try {
      const outcome = await signInWithGoogle();
      if (outcome !== "signed_in") return;
      haptic.success();
      showToast("Signed in with Google", { icon: "checkmark-circle" });
      const intent = consumePendingIntent();
      if (intent) router.replace(intent as never);
      else if (router.canGoBack()) router.back();
      else router.replace("/(tabs)/home");
    } catch (cause) {
      haptic.error();
      showToast(errorMessage(cause), { icon: "alert-circle-outline" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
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
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
    ...shadow.card,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.985 }] },
  label: { color: colors.ink },
  divider: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  line: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline },
});
