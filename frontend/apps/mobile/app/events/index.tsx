import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RefreshControl, StyleSheet, View } from "react-native";
import { ScrollView } from "../../src/components/ui/scroll";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { DetailHeader, DETAIL_BAR_HEIGHT } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { rows, supabase } from "../../src/lib/supabase";

const PAGE_SIZE = 50;
type EventItem = { id: string; slug: string; title: string; description: string | null; venue: string | null; category: string | null; starts_at: string; ends_at: string | null };

async function fetchEvents(): Promise<EventItem[]> {
  const now = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
  return rows<EventItem>(
    "events",
    supabase().from("events").select("id,slug,title,description,venue,category,starts_at,ends_at")
      .eq("status", "published").gte("starts_at", now).order("starts_at", { ascending: true }).limit(PAGE_SIZE),
  );
}

function eventDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date to be confirmed";
  return date.toLocaleString("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" });
}

export default function EventsScreen() {
  const insets = useSafeAreaInsets();
  const query = useQuery({ queryKey: ["events", "upcoming"], queryFn: fetchEvents, staleTime: 5 * 60_000 });
  return (
    <View style={styles.screen}>
      <DetailHeader title="Community events" />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.lg, paddingBottom: insets.bottom + spacing.xxxl }]}
        refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={colors.royalSteel} />}
      >
        <AppText variant="display">What is happening in Epe.</AppText>
        <AppText variant="body" tone="soft">Community events appear here after the EPE LAWA desk reviews and publishes them. Times are shown in West Africa Time.</AppText>
        {query.isPending ? <View style={styles.list}><SkeletonRow height={118} /><SkeletonRow height={118} /></View>
          : query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          : !query.data?.length ? <EmptyState icon="calendar-outline" title="No events listed yet" note="Approved upcoming community events will appear here." />
          : <View style={styles.list}>
              {query.data.map((event) => (
                <View key={event.id} nativeID={`event-${event.slug}`} style={styles.card}>
                  <AppText variant="label" tone="accent">{event.category?.replace(/[-_]/g, " ") || "Community"}</AppText>
                  <AppText variant="title">{event.title}</AppText>
                  <AppText variant="small" tone="soft">{eventDate(event.starts_at)}{event.ends_at ? ` · until ${eventDate(event.ends_at)}` : ""}</AppText>
                  {event.venue ? <AppText variant="small" tone="soft">{event.venue}</AppText> : null}
                  {event.description ? <AppText variant="body" tone="soft">{event.description}</AppText> : null}
                </View>
              ))}
            </View>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: colors.cloud }, content: { paddingHorizontal: spacing.lg, gap: spacing.lg }, list: { gap: spacing.md }, card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, padding: spacing.lg, gap: spacing.sm } });

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
