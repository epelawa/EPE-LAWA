/**
 * Favourite businesses (hearted on a business page), kept on this phone and
 * available offline. Tap to open; the heart removes one.
 */
import { useEffect } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Avatar } from "../src/components/ui/avatar";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { EmptyState } from "../src/components/ui/state-views";
import { useFavourites } from "../src/features/library/favourites";
import { publicMediaUrl } from "../src/lib/media";
import { haptic } from "../src/lib/haptics";

export default function FavouritesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const items = useFavourites((s) => s.items);
  const loaded = useFavourites((s) => s.loaded);
  useEffect(() => { void useFavourites.getState().load(); }, []);

  return (
    <View style={styles.screen}>
      <DetailHeader title="Favourite businesses" />
      <FlatList
        data={items}
        keyExtractor={(item) => item.slug}
        contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.sm, flexGrow: 1 }}
        ListEmptyComponent={loaded ? <EmptyState icon="heart-outline" title="No favourites yet" note="Tap the heart on any business to keep it here — it works offline too." actionLabel="Browse businesses" onAction={() => router.navigate("/(tabs)/discover" as Href)} /> : undefined}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push(`/business/${encodeURIComponent(item.slug)}` as Href)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={[item.name, item.category, item.area].filter(Boolean).join(", ")}
          >
            <Avatar name={item.name} uri={publicMediaUrl(item.logoKey)} size={48} />
            <View style={styles.flex}>
              <AppText variant="body" numberOfLines={1} style={styles.bold}>{item.name}</AppText>
              {item.category || item.area ? <AppText variant="caption" numberOfLines={1}>{[item.category, item.area].filter(Boolean).join(" · ")}</AppText> : null}
            </View>
            <Pressable
              onPress={() => { haptic.select(); useFavourites.getState().remove(item.slug); }}
              hitSlop={8}
              style={styles.heart}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${item.name} from favourites`}
            >
              <Ionicons name="heart" size={22} color={colors.danger} />
            </Pressable>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  pressed: { opacity: 0.85 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, minHeight: 64 },
  heart: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
