import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "../src/components/ui/button";
import { AppText } from "../src/components/ui/text";
import { colors, spacing } from "../src/theme";

/**
 * Fallback for any deep link or route that does not match the app's
 * allowlisted screens. Never renders internal details beyond the safe
 * pathname so unexpected `epelawa://` links degrade gracefully.
 */
export default function NotFoundScreen() {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.body}>
        <AppText variant="display">Page not found</AppText>
        <AppText variant="body">
          That link does not point to a screen in EPE LAWA. Everything else is a
          tap away on Home.
        </AppText>
        <Button label="Go to Home" onPress={() => router.replace("/(tabs)/home")} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.ivory },
  body: {
    flex: 1,
    alignItems: "flex-start",
    justifyContent: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
});
