import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Screen } from "../src/components/ui/screen";
import { Button } from "../src/components/ui/button";
import { AppText } from "../src/components/ui/text";
import { colors, spacing } from "../src/theme";

/** Any unknown link or route lands here — branded, with a way home. Never shows internals. */
export default function NotFound() {
  const router = useRouter();
  return (
    <Screen topInset bottomInset style={styles.center}>
      <View style={styles.icon}>
        <Ionicons name="compass-outline" size={40} color={colors.royalSteel} />
      </View>
      <AppText variant="headline" style={styles.text}>
        Page not found
      </AppText>
      <AppText variant="body" tone="muted" style={styles.text}>
        This link doesn’t lead anywhere in the app. It may have moved or been removed.
      </AppText>
      <Button label="Go to Home" icon="home-outline" onPress={() => router.replace("/(tabs)/home")} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md },
  icon: { width: 88, height: 88, borderRadius: 44, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center", marginBottom: spacing.sm },
  text: { textAlign: "center", maxWidth: 320 },
});
