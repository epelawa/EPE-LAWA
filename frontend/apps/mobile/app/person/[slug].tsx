import { Linking, Pressable, StyleSheet, View } from "react-native";
import { ScrollView } from "../../src/components/ui/scroll";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Badge } from "../../src/components/ui/badge";
import { DETAIL_BAR_HEIGHT, DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { safeImageUrl } from "../../src/components/ui/cover-image";
import { fetchPersonBySlug } from "../../src/features/discover/queries";
import { publicMediaUrl } from "../../src/lib/media";
import { siteLink } from "../../src/lib/config";
import { IconButton } from "../../src/components/ui/icon-button";
import { openShare } from "../../src/components/ui/share-sheet";

function years(start: string | null, end: string | null, current: boolean | null): string {
  const s = start ? start.slice(0, 4) : null;
  const e = current ? "present" : end ? end.slice(0, 4) : null;
  return s && e ? `${s} – ${e}` : s ? `From ${s}` : e ? `Until ${e}` : "";
}

export default function PersonScreen() {
  const { slug: rawSlug } = useLocalSearchParams<{ slug: string }>();
  const slug = typeof rawSlug === "string" ? rawSlug : "";
  const insets = useSafeAreaInsets();
  const person = useQuery({ queryKey: ["person", slug], queryFn: () => fetchPersonBySlug(slug), enabled: Boolean(slug) });
  const topPad = insets.top + DETAIL_BAR_HEIGHT;

  if (person.data === null) {
    return (
      <View style={[styles.screen, { paddingTop: topPad }]}>
        <DetailHeader title="Who is who" />
        <EmptyState icon="person-outline" title="Profile not found" note="This profile may have been withdrawn for review." actionLabel="Go back" onAction={goBack} />
      </View>
    );
  }
  if (!person.data) {
    return (
      <View style={[styles.screen, styles.pad, { paddingTop: topPad }]}>
        <DetailHeader title="Who is who" />
        {person.isError ? <ErrorState error={person.error} onRetry={() => void person.refetch()} /> : [0, 1, 2].map((i) => <SkeletonRow key={i} />)}
      </View>
    );
  }

  const p = person.data;
  return (
    <View style={styles.screen}>
      <DetailHeader
        title={p.full_name}
        right={<IconButton icon="share-social-outline" label={`Share ${p.full_name}`} tone="glass" onPress={() => openShare({ title: p.full_name, url: siteLink(`/who-is-who/${encodeURIComponent(slug)}`), text: p.community ? `${p.full_name} · ${p.community} — on EPE LAWA's Who is who` : "On EPE LAWA's Who is who", imageUrl: publicMediaUrl(p.portrait_key) })} />}
      />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }}>
        <LinearGradient colors={[...gradients.hero]} style={[styles.hero, { paddingTop: topPad + spacing.lg }]}>
          <View style={styles.portraitRing}>
            <Avatar name={p.full_name} uri={publicMediaUrl(p.portrait_key)} size={112} />
          </View>
          <AppText variant="headline" tone="inverse" style={styles.centerText} accessibilityRole="header">
            {p.full_name}
          </AppText>
          {p.preferred_name ? (
            <AppText variant="body" tone="inverseMuted" style={styles.centerText}>
              Popularly known as {p.preferred_name}
            </AppText>
          ) : null}
          <View style={styles.badges}>
            {p.community ? <Badge label={p.community} tone="inverse" icon="location" /> : null}
            {p.is_verified ? <Badge label="Verified profile" tone="success" icon="checkmark-circle" /> : null}
            {p.is_deceased ? <Badge label="Late" tone="neutral" /> : null}
          </View>
          {p.portrait_credit ? (
            <AppText variant="caption" tone="inverseMuted">
              Portrait: {p.portrait_credit}
            </AppText>
          ) : null}
        </LinearGradient>

        <View style={styles.body}>
          {p.biography ? (
            <View style={styles.card}>
              <AppText variant="label" tone="accent">
                Biography
              </AppText>
              <AppText variant="body" tone="soft" selectable>
                {p.biography}
              </AppText>
              {p.community_note ? (
                <AppText variant="small" tone="muted">
                  {p.community_note}
                </AppText>
              ) : null}
            </View>
          ) : null}

          {p.offices.length > 0 ? (
            <View style={styles.card}>
              <AppText variant="label" tone="accent">
                Public offices
              </AppText>
              {p.offices.map((office, index) => (
                <View key={office.id} style={styles.timelineRow}>
                  <View style={styles.timelineRail}>
                    <View style={[styles.timelineDot, office.is_current && styles.timelineDotOn]} />
                    {index < p.offices.length - 1 ? <View style={styles.timelineLine} /> : null}
                  </View>
                  <View style={styles.timelineCopy}>
                    <AppText variant="subtitle">{office.title}</AppText>
                    {office.institution ? <AppText variant="small" tone="soft">{office.institution}</AppText> : null}
                    <AppText variant="caption">{years(office.term_start, office.term_end, office.is_current)}</AppText>
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {p.sources.length > 0 ? (
            <View style={styles.card}>
              <AppText variant="label" tone="accent">
                Sources
              </AppText>
              {p.sources.map((source) => {
                const url = safeImageUrl(source.url);
                return (
                  <Pressable
                    key={source.id}
                    disabled={!url}
                    onPress={() => url && void Linking.openURL(url).catch(() => undefined)}
                    accessibilityRole={url ? "link" : "text"}
                    style={styles.source}
                  >
                    <Ionicons name={url ? "link-outline" : "document-text-outline"} size={16} color={colors.royalSteel} />
                    <AppText variant="small" tone={url ? "accent" : "soft"} style={styles.flex}>
                      {source.citation}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <AppText variant="caption" style={styles.centerText}>
            Profiles are researched and verified by the EPE LAWA editorial team. Spotted an error? Contact us on epelawa.com.
          </AppText>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg },
  flex: { flex: 1 },
  centerText: { textAlign: "center" },
  hero: { alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
  portraitRing: { padding: 4, borderRadius: 64, borderWidth: 2, borderColor: colors.iceBlue, marginBottom: spacing.sm },
  badges: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap", justifyContent: "center" },
  body: { padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  timelineRow: { flexDirection: "row", gap: spacing.md },
  timelineRail: { width: 14, alignItems: "center" },
  timelineDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.silver, backgroundColor: colors.surface, marginTop: 4 },
  timelineDotOn: { borderColor: colors.badgeFill, backgroundColor: colors.badgeFill },
  timelineLine: { flex: 1, width: 2, backgroundColor: colors.hairline, marginTop: 2 },
  timelineCopy: { flex: 1, gap: 2, paddingBottom: spacing.md },
  source: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
