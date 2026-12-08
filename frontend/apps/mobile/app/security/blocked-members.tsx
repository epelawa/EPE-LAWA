/**
 * Account → Blocked members. Lists the members this person blocked in the
 * Village Square and lets them unblock. Blocks are private (the other member is
 * never told) and live in public.member_blocks (owner-only under RLS).
 */
import { FlatList, StyleSheet, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Button } from "../../src/components/ui/button";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { errorMessage } from "../../src/lib/errors";
import { haptic } from "../../src/lib/haptics";
import { useAuth } from "../../src/stores/auth";
import { BLOCKS_QUERY_KEY, fetchBlockedMembers, forgetBlock, unblockMember, type BlockedMember } from "../../src/features/community/blocks";

export default function BlockedMembersScreen() {
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const list = useQuery({ queryKey: [...BLOCKS_QUERY_KEY, "members", userId], queryFn: fetchBlockedMembers, enabled: Boolean(userId) });

  const unblock = useMutation({
    mutationFn: (member: BlockedMember) => unblockMember(member.id),
    onSuccess: (_data, member) => {
      if (userId) forgetBlock(client, userId, member.id);
      haptic.success();
      showToast(`${member.name} is unblocked`, { icon: "checkmark-circle" });
      void client.invalidateQueries({ queryKey: BLOCKS_QUERY_KEY });
    },
    onError: (error) => showToast(errorMessage(error), { icon: "alert-circle-outline" }),
  });

  const confirmUnblock = async (member: BlockedMember) => {
    const ok = await confirmDialog({
      title: `Unblock ${member.name}?`,
      message: "Their discussions and messages will show in the Village Square again. They aren't told.",
      confirmLabel: "Unblock",
      icon: "checkmark-circle-outline",
    });
    if (ok) unblock.mutate(member);
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
      <DetailHeader title="Blocked members" />
      {!userId ? (
        <EmptyState icon="person-circle-outline" title="Sign in to manage blocks" note="Blocks belong to your account, so they follow you to every phone." />
      ) : list.isError ? (
        <View style={styles.pad}>
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        </View>
      ) : !list.data ? (
        <View style={styles.pad}>{[0, 1, 2].map((i) => <SkeletonRow key={i} height={64} />)}</View>
      ) : (
        <FlatList
          data={list.data}
          keyExtractor={(member) => member.id}
          contentContainerStyle={[styles.pad, { paddingBottom: insets.bottom + spacing.xl }]}
          ListHeaderComponent={
            <AppText variant="small" tone="muted" style={styles.intro}>
              You don't see discussions or messages from these members in the Village Square. They aren't told that you blocked them.
            </AppText>
          }
          ListEmptyComponent={<EmptyState icon="ban-outline" title="No one is blocked" note="To block someone, long-press their message in a discussion and choose Block." />}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Avatar name={item.name} size={40} />
              <View style={styles.flex}>
                <AppText variant="body" style={styles.bold} numberOfLines={1}>
                  {item.name}
                </AppText>
                {item.handle ? <AppText variant="caption">@{item.handle}</AppText> : null}
              </View>
              <Button label="Unblock" variant="secondary" onPress={() => void confirmUnblock(item)} loading={unblock.isPending && unblock.variables?.id === item.id} />
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  intro: { marginBottom: spacing.md },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
