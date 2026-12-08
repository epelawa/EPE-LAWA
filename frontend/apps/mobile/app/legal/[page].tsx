/**
 * Native Terms / Privacy / Guidelines / About pages. The text comes from the
 * live website (see src/features/legal/queries.ts), so edits made on
 * epelawa.com show here too; it is cached for 12 hours and kept offline.
 */
import { Linking, RefreshControl, StyleSheet, View } from "react-native";
import { ScrollView } from "../../src/components/ui/scroll";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { DETAIL_BAR_HEIGHT, DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, Skeleton } from "../../src/components/ui/state-views";
import { openInApp, openSite } from "../../src/lib/browser";
import { bundledLegal, fetchLegalNote, fetchLegalPage, isLegalPage, LEGAL_PAGES, LEGAL_STALE_MS } from "../../src/features/legal/queries";
import type { LegalBlock, LegalInline } from "../../src/features/legal/html";

function openLink(href: string) {
  if (href.startsWith("mailto:")) {
    void Linking.openURL(href).catch(() => undefined);
    return;
  }
  const path = href.replace(/^https:\/\/(www\.)?epelawa\.com/i, "");
  const page = path.replace(/^\//, "").split(/[?#]/)[0];
  if (isLegalPage(page)) {
    router.push({ pathname: "/legal/[page]", params: { page } });
    return;
  }
  const tabs: Record<string, string> = { news: "/news", radio: "/radio", forum: "/square", "business-directory": "/discover", "who-is-who": "/discover?tab=people", map: "/map-ai" };
  if (page && tabs[page]) {
    router.push(tabs[page] as never);
    return;
  }
  if (path.startsWith("/")) openSite(path);
  else void openInApp(href);
}

function Inline({ parts }: { parts: LegalInline[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.href ? (
          <AppText key={index} variant="body" style={styles.link} onPress={() => openLink(part.href!)} accessibilityRole="link">
            {part.text}
          </AppText>
        ) : (
          <AppText key={index} variant="body" style={part.strong ? styles.strong : undefined}>
            {part.text}
          </AppText>
        ),
      )}
    </>
  );
}

function Block({ block }: { block: LegalBlock }) {
  if (block.kind === "h2" || block.kind === "h3") {
    return (
      <AppText variant={block.kind === "h2" ? "headline" : "title"} style={block.kind === "h2" ? styles.h2 : styles.h3} accessibilityRole="header">
        {block.parts.map((part) => part.text).join("")}
      </AppText>
    );
  }
  if (block.kind === "li") {
    return (
      <View style={styles.li}>
        <View style={styles.bullet} />
        <AppText variant="body" tone="soft" style={styles.flex}>
          <Inline parts={block.parts} />
        </AppText>
      </View>
    );
  }
  return (
    <AppText variant="body" tone="soft" style={styles.p}>
      <Inline parts={block.parts} />
    </AppText>
  );
}

export default function LegalPage() {
  const insets = useSafeAreaInsets();
  const { page: raw } = useLocalSearchParams<{ page: string }>();
  const page = isLegalPage(raw) ? raw : null;
  const query = useQuery({
    queryKey: ["legal", page],
    queryFn: () => fetchLegalPage(page!),
    enabled: Boolean(page),
    staleTime: LEGAL_STALE_MS,
    gcTime: 7 * 24 * 60 * 60 * 1000,
    // The built-in copy shows instantly (offline too); the live page refreshes it quietly in the background.
    initialData: page ? bundledLegal(page).blocks : undefined,
    initialDataUpdatedAt: 0,
    retry: 1,
  });
  const note = useQuery({ queryKey: ["legal", "note", page], queryFn: () => fetchLegalNote(page!), enabled: Boolean(page), staleTime: LEGAL_STALE_MS, retry: 1 });
  const updated = page ? bundledLegal(page).updated : null;

  if (!page) {
    return (
      <View style={styles.screen}>
        <DetailHeader />
        <EmptyState icon="document-text-outline" title="Page not found" note="This page isn’t available in the app." actionLabel="Go back" onAction={goBack} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <DetailHeader title={LEGAL_PAGES[page].title} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.lg, paddingBottom: insets.bottom + spacing.xxxl }]}
        refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={colors.royalSteel} />}
      >
        <AppText variant="display" accessibilityRole="header">
          {LEGAL_PAGES[page].title}
        </AppText>
        {updated ? (
          <AppText variant="caption" tone="muted">
            Last updated {updated}
          </AppText>
        ) : null}
        {note.data ? (
          <View style={[styles.card, styles.note]}>
            <AppText variant="label" tone="accent">
              A note from EPE LAWA
            </AppText>
            {note.data
              .split(/\n\s*\n/)
              .map((text) => text.trim())
              .filter(Boolean)
              .slice(0, 20)
              .map((text, index) => (
                <AppText key={index} variant="body" tone="soft">
                  {text}
                </AppText>
              ))}
          </View>
        ) : null}
        {query.isPending && !query.data ? (
          <View style={styles.card}>
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <Skeleton key={index} height={14} width={index % 3 === 2 ? "60%" : "100%"} />
            ))}
          </View>
        ) : query.data ? (
          <View style={styles.card}>
            {query.data.map((block, index) => (
              <Block key={index} block={block} />
            ))}
            <AppText variant="caption" tone="muted" style={styles.sourceNote}>
              The same text is published at epelawa.com{LEGAL_PAGES[page].path}. This copy is kept on your phone and refreshes automatically.
            </AppText>
          </View>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  content: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: spacing.md },
  h2: { marginTop: spacing.sm },
  h3: { marginTop: spacing.xs },
  p: {},
  li: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  bullet: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.royalSteel, marginTop: 9 },
  flex: { flex: 1 },
  link: { color: colors.royalSteel, textDecorationLine: "underline" },
  strong: { fontWeight: "700", color: colors.ink },
  sourceNote: { marginTop: spacing.sm },
  note: { borderLeftWidth: 3, borderLeftColor: colors.royalSteel },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
