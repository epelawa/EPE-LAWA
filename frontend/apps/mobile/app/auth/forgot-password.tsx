import { Linking, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, shadow, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { siteLink } from "../../src/lib/config";

/**
 * forgot-password: the reset hands off to the website's verified flow (/forgot-password)
 * so there is exactly one reset pipeline, with its own rate limits and emails.
 */
export default function ForgotPasswordScreen() {
  const insets = useSafeAreaInsets();
  const open = () => void Linking.openURL(siteLink("/forgot-password")).catch(() => undefined);
  return (
    <LinearGradient colors={[colors.cloud, colors.mist]} style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.lg }]}>
      <DetailHeader title="Reset password" />
      <View style={styles.card}>
        <View style={styles.icon}>
          <Ionicons name="key-outline" size={30} color={colors.royalSteel} />
        </View>
        <AppText variant="headline" style={styles.center}>
          Reset your password
        </AppText>
        <AppText variant="body" tone="muted" style={styles.center}>
          For your security, password resets happen on epelawa.com. We’ll email you a link, then you can sign in here with your new password.
        </AppText>
        <Button label="Reset on epelawa.com" icon="open-outline" onPress={open} fullWidth />
        <Button label="Back to sign in" variant="ghost" onPress={goBack} fullWidth />
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: spacing.lg },
  card: { backgroundColor: colors.white, borderRadius: radius.xl, padding: spacing.xl, gap: spacing.md, alignItems: "center", ...shadow.raised },
  icon: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  center: { textAlign: "center" },
});
