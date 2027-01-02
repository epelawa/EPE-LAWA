import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ManagedContentKind } from "@epelawa/managed-content";
import { colors, spacing } from "../../theme";
import { ScrollView } from "../../components/ui/scroll";
import { DetailHeader, DETAIL_BAR_HEIGHT } from "../../components/ui/detail-header";
import { Button } from "../../components/ui/button";
import { AppText } from "../../components/ui/text";
import { EmptyState, ErrorState, SkeletonRow } from "../../components/ui/state-views";
import { showToast } from "../../components/ui/dialog";
import { useAuth } from "../../stores/auth";
import { useTour } from "../tour/store";
import { ManagedContentCard, ManagedContentDetail } from "./components";
import { markManagedContentState } from "./api";
import { useManagedContent } from "./hooks";

export function ManagedContentScreen({ kind, title, description, footer }: { kind: ManagedContentKind; title: string; description: string; footer?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = typeof params.slug === "string" ? params.slug : null;
  const result = useManagedContent(kind, { limit: 50 });
  const session = useAuth((state) => state.session);
  const item = slug ? result.data?.items.find((row) => row.slug === slug) : null;
  const back = () => router.push(slug ? `/${kind === "update" ? "whats-new" : kind === "tour" ? "tours" : "announcements"}` : "/");
  const startTour = () => {
    if (!item || item.kind !== "tour") return;
    useTour.getState().startManaged(item, (state) => {
      if (!session) return;
      void markManagedContentState(item.id, state).catch(() => showToast("Tour progress could not be saved. Try again when you’re online.", { icon: "alert-circle" }));
    });
  };

  return (
    <View style={styles.screen}>
      <DetailHeader title={item?.title ?? title} />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.lg, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.md }}>
        {slug ? <Button label="Back" variant="ghost" onPress={back} /> : null}
        {item?.kind === "tour" ? <Button label="Start guided tour" icon="play" variant="secondary" onPress={startTour} /> : null}
        {result.isPending ? <><SkeletonRow height={120} /><SkeletonRow height={120} /></> : result.isError ? (
          <ErrorState error={result.error} onRetry={() => void result.refetch()} />
        ) : item ? <ManagedContentDetail row={item} /> : slug ? (
          <EmptyState icon="document-text-outline" title="Not found" note="This item may be a draft, scheduled, expired, or no longer published." />
        ) : result.data?.items.length ? (
          <>
            <ManagedContentCard row={result.data.items[0]!} />
            <EmptyState icon="information-circle-outline" title={title} note={description} />
            {result.data.items.slice(1).map((row) => <ManagedContentCard key={row.id} row={row} />)}
          </>
        ) : (
          <EmptyState icon="megaphone-outline" title={`No ${title.toLowerCase()} yet`} note={description} />
        )}
        {footer}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: colors.cloud } });
