/** Home: an Itan Ilu Mi strip between "Latest stories" and "Trending now". Hidden until there is a story. */
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ScrollView } from "../../components/ui/scroll";
import { SectionHeader } from "../../components/ui/section-header";
import { spacing } from "../../theme";
import { fetchItanFeed } from "./api";
import { ItanCard, useRailCardWidth } from "./cards";

export function ItanStrip() {
  const router = useRouter();
  const width = useRailCardWidth();
  const feed = useQuery({ queryKey: ["itan", "home"], queryFn: () => fetchItanFeed({ limit: 8 }), staleTime: 10 * 60_000 });
  const stories = feed.data ?? [];
  if (!stories.length) return null;
  return (
    <View style={styles.section}>
      <SectionHeader title="Itan Ilu Mi" actionLabel="All stories" onAction={() => router.navigate("/(tabs)/itan")} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail} style={styles.bleed}>
        {stories.map((story) => <ItanCard key={story.id} story={story} width={width} />)}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  rail: { gap: spacing.md, paddingHorizontal: spacing.lg },
  bleed: { marginHorizontal: -spacing.lg },
});
