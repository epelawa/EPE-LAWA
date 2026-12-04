import { useEffect, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Chip } from "../src/components/ui/chip";
import { EmptyState } from "../src/components/ui/state-views";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { StoryRow, StoryTile } from "../src/components/content/story-cards";
import { useLibrary, type LibraryStory } from "../src/features/library/store";
import { relativeTime } from "../src/lib/dates";
import { haptic } from "../src/lib/haptics";
import { confirmDialog } from "../src/components/ui/dialog";
import { SearchBar } from "../src/components/ui/search-bar";
import { filterLibrary } from "../src/features/library/habits";

type Tab = "saved" | "recent";

/**
 * Saved stories and reading history — kept on this phone only, available
 * to guests and members alike.
 */
export default function SavedScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === "recent" ? "recent" : "saved");
  const library = useLibrary();

  useEffect(() => {
    void library.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [find, setFind] = useState("");
  const all = tab === "saved" ? library.saved : library.recent;
  const items = filterLibrary(all, find);
  const searchable = all.length >= 4;

  const remove = (story: LibraryStory) => {
    haptic.warning();
    void confirmDialog({ title: "Remove from saved?", message: story.title, confirmLabel: "Remove", destructive: true, icon: "bookmark-outline" }).then((ok) => {
      if (ok) library.removeSaved(story.slug);
    });
  };

  const clearHistory = () =>
    void confirmDialog({ title: "Clear reading history?", message: "This only clears the list on this phone.", confirmLabel: "Clear", destructive: true, icon: "time-outline" }).then((ok) => {
      if (ok) library.clearRecent();
    });

  return (
    <View style={styles.screen}>
      <DetailHeader
        title="Your library"
        right={
          tab === "recent" && library.recent.length ? (
            <Pressable onPress={clearHistory} accessibilityRole="button" hitSlop={8} style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
              <AppText variant="small" tone="accent" style={styles.bold}>
                Clear
              </AppText>
            </Pressable>
          ) : undefined
        }
      />
      <FlatList
        data={items}
        keyExtractor={(item) => item.slug}
        contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.sm }}
        ListHeaderComponent={
          <View>
            <View style={styles.tabs} accessibilityRole="tablist">
              <Chip label={`Saved${library.saved.length ? ` · ${library.saved.length}` : ""}`} icon="bookmark" selected={tab === "saved"} onPress={() => setTab("saved")} role="tab" />
              <Chip label="History" icon="time" selected={tab === "recent"} onPress={() => setTab("recent")} role="tab" />
            </View>
            {searchable ? <SearchBar value={find} onChangeText={setFind} placeholder={tab === "saved" ? "Search your saved stories" : "Search your reading history"} /> : null}
          </View>
        }
        renderItem={({ item }) => (
          <View>
            <StoryRow story={item} />
            <View style={styles.meta}>
              <AppText variant="caption" style={styles.when}>
                {tab === "saved" ? "Saved" : "Read"} {relativeTime(new Date(item.at).toISOString())}
              </AppText>
              {tab === "saved" ? (
                <Pressable onPress={() => remove(item)} accessibilityRole="button" accessibilityLabel={`Remove ${item.title} from saved`} hitSlop={8} style={({ pressed }) => [styles.remove, pressed && styles.pressed]}>
                  <Ionicons name="bookmark" size={14} color={colors.royalSteel} />
                  <AppText variant="caption" tone="accent" style={styles.bold}>
                    Remove
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          </View>
        )}
        ListFooterComponent={
          // Continue reading lives here, at the bottom of the library — never on the home page.
          tab === "saved" && library.recent.length > 0 && !find.trim() ? (
            <View style={styles.continue}>
              <View style={styles.continueHead}>
                <View>
                  <AppText variant="overline" tone="accent">
                    Pick up where you left off
                  </AppText>
                  <AppText variant="title">Continue reading</AppText>
                </View>
                <Pressable onPress={() => setTab("recent")} accessibilityRole="button" hitSlop={8}>
                  <AppText variant="small" tone="accent" style={styles.bold}>
                    History
                  </AppText>
                </Pressable>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail} style={styles.bleed}>
                {library.recent.slice(0, 8).map((story) => (
                  <StoryTile key={story.slug} story={story} />
                ))}
              </ScrollView>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          find.trim() && all.length ? (
            <EmptyState icon="search-outline" title={`Nothing matches “${find.trim()}”`} note={tab === "saved" ? "None of your saved stories mention that. Try another word." : "No story in your history mentions that. Try another word."} actionLabel="Clear search" onAction={() => setFind("")} />
          ) : tab === "saved" ? (
            <EmptyState icon="bookmark-outline" title="No saved stories yet" note="Tap the bookmark at the top of any story to keep it here for later." actionLabel="Browse the news" onAction={() => router.navigate("/(tabs)/news")} />
          ) : (
            <EmptyState icon="time-outline" title="Nothing read yet" note="Stories you open will appear here so you can pick up where you left off." actionLabel="Browse the news" onAction={() => router.navigate("/(tabs)/news")} />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  bold: { fontWeight: "700" },
  tabs: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.sm },
  clear: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.sm, borderRadius: radius.pill },
  meta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4, paddingHorizontal: spacing.xs },
  when: {},
  continue: { marginTop: spacing.xl, gap: spacing.md },
  continueHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  rail: { gap: spacing.md, paddingHorizontal: spacing.lg },
  bleed: { marginHorizontal: -spacing.lg },
  remove: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 },
  pressed: { opacity: 0.6 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
