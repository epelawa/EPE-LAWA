import { Linking, Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { AppText } from "../../src/components/ui/text";
import { colors, radius, spacing } from "../../src/theme";
import { SITE_ORIGIN } from "../../src/features/news/queries";

/**
 * Password reset reuses the website's verified email flow (custom token links,
 * branded messages). The app never builds a parallel reset path — it hands off
 * to the same flow every existing account already trusts.
 */
export default function ForgotPasswordScreen() {
  const openReset = () => {
    void Linking.openURL(`${SITE_ORIGIN}/forgot-password`);
  };

  return (
    <LinearGradient colors={[colors.ivory, colors.sand]} style={styles.backdrop}>
      <View style={styles.card}>
        <View style={styles.band}>
          <AppText variant="headline" style={styles.bandTitle}>
            Reset your password
          </AppText>
        </View>
        <View style={styles.body}>
          <AppText variant="body">
            Password resets happen on the EPE LAWA website so the same verified email checks protect your
            account everywhere.
          </AppText>
          <Pressable onPress={openReset} accessibilityRole="button" style={styles.submit}>
            <AppText variant="title" style={styles.submitText}>
              Continue on epelawa.com
            </AppText>
          </Pressable>
          <Pressable onPress={() => router.back()} accessibilityRole="button">
            <AppText variant="caption" style={styles.link}>
              Back to sign in
            </AppText>
          </Pressable>
        </View>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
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
  },
  bandTitle: {
    color: colors.white,
  },
  body: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  submit: {
    backgroundColor: colors.charcoal,
    borderRadius: radius.md,
    alignItems: "center",
    paddingVertical: spacing.md,
  },
  submitText: {
    color: colors.white,
  },
  link: {
    color: colors.forest,
    fontWeight: "700",
    textAlign: "center",
  },
});
