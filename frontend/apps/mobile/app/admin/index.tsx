/**
 * Admin mode home. Sectioned by what an admin does in a day: what is on air, what
 * needs a decision (with live counts), broadcasting, people, and the site itself.
 * Sections the person's role does not cover are not shown at all.
 */
import { useCallback } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { memberName, useAuth } from "../../src/stores/auth";
import { can, roleLabel, useAdminMode } from "../../src/features/admin/mode";
import { ADMIN_KEY, fetchCounts, fetchOnAir } from "../../src/features/admin/queries";
import { AdminGate, AdminScreen, Card, Pill, Section, Tile, ToggleRow, adminStyles, toMemberApp } from "../../src/features/admin/ui";
import { adminToolsFor } from "../../src/features/admin/tools";
import { queueChangeLabel, queueReviewTarget, sendableFor, uncertainFor, useOfflineQueue } from "../../src/features/admin/offline-queue";

export default function AdminHome() {
  return (
    <AdminGate>
      <Dashboard />
    </AdminGate>
  );
}

function Dashboard() {
  const router = useRouter();
  const session = useAuth((s) => s.session);
  const profile = useAuth((s) => s.profile);
  const capabilities = useAdminMode((s) => s.capabilities);
  const startInAdmin = useAdminMode((s) => s.startInAdmin);
  const setStartInAdmin = useAdminMode((s) => s.setStartInAdmin);
  const counts = useQuery({ queryKey: [...ADMIN_KEY, "counts", capabilities], queryFn: () => fetchCounts(capabilities), staleTime: 30_000 });
  const onAir = useQuery({ queryKey: [...ADMIN_KEY, "on-air"], queryFn: fetchOnAir, staleTime: 15_000, enabled: can(capabilities, "admin.access") });
  const refresh = useCallback(async () => {
    await Promise.all([counts.refetch(), onAir.refetch()]);
  }, [counts, onAir]);
  const c = counts.data;
  const waiting = c ? [c.chatReports, c.appeals, c.support, c.corrections, c.mapSuggestions, c.businesses, c.reviews, c.claims].reduce<number>((sum, n) => sum + (n ?? 0), 0) : null;
  const live = onAir.data;
  const go = (path: string) => router.push(path as never);
  const moderation = can(capabilities, "moderation.review");
  const business = can(capabilities, "business.review");
  const owner = can(capabilities, "staff.roles.manage");
  const fullAdmin = can(capabilities, "admin.access");
  // Only this account's own waiting changes (another staff member's stay hidden and unsent).
  const queueItems = useOfflineQueue((q) => q.items);
  const queueFlushing = useOfflineQueue((q) => q.flushing);
  const queueError = useOfflineQueue((q) => q.error);
  const uncertain = uncertainFor(queueItems, session?.user.id ?? null);
  const acknowledge = async (id: string) => {
    if (await confirmDialog({
      title: "Have you checked the affected record?",
      message: "This change may already be saved, or may still finish on the server. This removes only the local reminder. It does not undo or resend the change. Refresh the affected record before deciding whether a new action is needed.",
      confirmLabel: "I checked; remove reminder",
    })) await useOfflineQueue.getState().acknowledge(id);
  };
  const offline = useOfflineQueue((q) => sendableFor(q.items, session?.user.id ?? null).length);

  return (
    <AdminScreen
      home
      title={`Hello, ${memberName(session, profile).split(" ")[0]}`}
      subtitle={`${roleLabel(capabilities)} · ${waiting === null ? "Loading what needs you…" : waiting ? `${waiting} item${waiting === 1 ? "" : "s"} waiting for a decision` : "Nothing is waiting. All caught up."}`}
      onRefresh={refresh}
    >
      {offline ? (
        <Card>
          <AppText variant="subtitle">{offline} change{offline === 1 ? "" : "s"} waiting to send</AppText>
          <AppText variant="small" tone="muted">You made these while offline. Only never-attempted changes send automatically when the phone is back online.</AppText>
          <Button label="Send waiting changes" variant="secondary" loading={queueFlushing} onPress={() => { void useOfflineQueue.getState().flush(); }} />
        </Card>
      ) : null}

      {queueError ? <Card><AppText variant="small">{queueError}</AppText></Card> : null}
      {uncertain.length ? (
        <Card>
          <AppText variant="subtitle">Check {uncertain.length} unconfirmed change{uncertain.length === 1 ? "" : "s"}</AppText>
          <AppText variant="small" tone="muted">These may already be saved. They will not be resent automatically. Open the affected records and refresh before making any change again.</AppText>
          {uncertain.map((item) => <View key={item.id} style={adminStyles.gap}>
            <AppText variant="small">{queueChangeLabel[item.name] ?? "Staff change"} · {new Date(item.at).toLocaleString()}</AppText>
            {queueReviewTarget(item).reference ? <AppText variant="small" selectable>Reference: {queueReviewTarget(item).reference}</AppText> : null}
            <Button label="Check server receipt" variant="secondary" onPress={() => { void useOfflineQueue.getState().checkReceipt(item.id); }} />
            <Button label="Open affected records" variant="secondary" onPress={() => go(queueReviewTarget(item).path)} />
            <Button label="I checked this change" variant="secondary" onPress={() => { void acknowledge(item.id); }} />
          </View>)}
        </Card>
      ) : null}

      {fullAdmin ? (
        <Pressable onPress={() => { haptic.select(); go("/admin/live"); }} accessibilityRole="button" accessibilityLabel={live?.status === "live" ? `On air: ${live.title}. Open the studio` : "Open the live studio"} style={({ pressed }) => [styles.onAir, live?.status === "live" && styles.onAirLive, pressed && styles.pressed]}>
          <View style={[styles.onAirIcon, live?.status === "live" && styles.onAirIconLive]}>
            <Ionicons name="videocam" size={24} color={colors.white} />
          </View>
          <View style={[adminStyles.gap, styles.flex]}>
            <View style={adminStyles.row}>
              <Pill label={live?.status === "live" ? "● ON AIR" : live?.status === "paused" ? "PAUSED" : live?.status === "ready" ? "PREPARED" : "OFF AIR"} tone={live?.status === "live" ? "live" : live?.status === "paused" ? "warning" : "neutral"} />
            </View>
            <AppText variant="title" tone="inverse" numberOfLines={2}>{live ? live.title : "Go live from this phone"}</AppText>
            <AppText variant="caption" tone="inverseMuted">{live ? "Open the studio to manage the broadcast" : "Back camera, one tap, viewers see it in under a second"}</AppText>
          </View>
        </Pressable>
      ) : null}

      {moderation || business || can(capabilities, "article.review") || can(capabilities, "map.review") ? (
        <Section title="Needs a decision" note="Counts refresh when you pull down.">
          <View style={adminStyles.wrap}>
            {moderation ? <Tile icon="chatbubbles-outline" label="Chat moderation" hint="Reports, groups, General Group and limits" count={c?.chatReports} tone="danger" onPress={() => go("/admin/moderation")} /> : null}
            {moderation ? <Tile icon="help-buoy-outline" label="Support" hint="Help requests from readers" count={c?.support} tone="info" onPress={() => go("/admin/support")} /> : null}
            {moderation ? <Tile icon="hand-left-outline" label="Appeals" hint="Members asking to undo a decision" count={c?.appeals} tone="warning" onPress={() => go("/admin/appeals")} /> : null}
            {business ? <Tile icon="storefront-outline" label="Businesses" hint="New listings, claims and reviews" count={(c?.businesses ?? 0) + (c?.claims ?? 0) + (c?.reviews ?? 0)} tone="success" onPress={() => go("/admin/businesses")} /> : null}
            {business || can(capabilities, "order.manage") ? <Tile icon="card-outline" label="Paid listings" hint="Orders, payments, plans, revenue" tone="success" onPress={() => go("/admin/listings")} /> : null}
            {business || can(capabilities, "order.manage") ? <Tile icon="bag-handle-outline" label="Stores" hint="Store fees, payment options, products" tone="success" onPress={() => go("/admin/stores")} /> : null}
            {can(capabilities, "article.review") || can(capabilities, "map.review") ? <Tile icon="create-outline" label="Reader reports" hint="Story corrections and map suggestions" count={(c?.corrections ?? 0) + (c?.mapSuggestions ?? 0)} tone="info" onPress={() => go("/admin/reports")} /> : null}
          </View>
        </Section>
      ) : null}

      {fullAdmin ? (
        <Section title="Broadcast">
          <View style={adminStyles.wrap}>
            {fullAdmin ? <Tile icon="radio-outline" label="Live studio" hint="Go live, pause, end, breaking ticker" tone="live" onPress={() => go("/admin/live")} /> : null}
            {fullAdmin ? <Tile icon="megaphone-outline" label="Alert everyone" hint="Push alert and in-app message" tone="warning" onPress={() => go("/admin/alerts")} /> : null}
          </View>
        </Section>
      ) : null}

      {fullAdmin ? (
        <Section title="People">
          <View style={adminStyles.wrap}>
            <Tile icon="people-outline" label="Members" hint={owner ? "Find, message, make staff or delete" : "Find and message members"} tone="info" onPress={() => go("/admin/members")} wide={!owner} />
            {owner ? <Tile icon="id-card-outline" label="Staff" hint="Roles, turn on or off, make a member again" tone="neutral" onPress={() => go("/admin/staff")} /> : null}
          </View>
        </Section>
      ) : null}

      {can(capabilities, "history.review") ? (
        <Section title="Itan Ilu Mi" note="Only staff publish town stories; members read, listen and share.">
          <View style={adminStyles.wrap}>
            <Tile icon="book-outline" label="Itan Ilu Mi" hint="Stories, drafts, schedule, towns, categories" tone="info" onPress={() => go("/admin/itan")} wide />
          </View>
        </Section>
      ) : null}

      {fullAdmin ? (
        <Section title="App" note="The update popup people see when a newer version is out.">
          <View style={adminStyles.wrap}>
            <Tile icon="cloud-download-outline" label="App updates" hint="Latest version, must-update minimum, what’s new" tone="info" onPress={() => go("/admin/app-update")} wide />
          </View>
        </Section>
      ) : null}

      <Section title="Your admin alerts" note="Which events reach this phone, quiet hours, and the role rules.">
        <View style={adminStyles.wrap}>
          <Tile icon="notifications-outline" label="Alert settings" hint={fullAdmin ? "Your alerts, rules, escalation, test" : "Your alerts and quiet hours"} tone="neutral" onPress={() => go("/admin/alert-rules")} wide />
        </View>
      </Section>

      {owner ? (
        <Section title="Danger zone" note="Owner only. Deletes things for good.">
          <View style={adminStyles.wrap}>
            <Tile icon="warning-outline" label="Danger zone" hint="Delete files, backups, all news or all data" tone="danger" onPress={() => go("/admin/danger")} wide />
          </View>
        </Section>
      ) : null}

      {adminToolsFor(capabilities).length ? (
      <Section title="Content and site" note="Everything the website admin does, on this phone.">
        <Card>
          {adminToolsFor(capabilities).map((tool, index) => (
            <Pressable
              key={tool.href}
              onPress={() => { haptic.select(); go(tool.screen); }}
              accessibilityRole="button"
              accessibilityLabel={`${tool.label}. ${tool.hint}`}
              style={({ pressed }) => [styles.webRow, index > 0 && styles.webRule, pressed && styles.pressed]}
            >
              <Ionicons name={tool.icon} size={18} color={colors.royalSteel} />
              <View style={styles.flex}>
                <AppText variant="body">{tool.label}</AppText>
                <AppText variant="caption" numberOfLines={1}>{tool.hint}</AppText>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.silver} />
            </Pressable>
          ))}
        </Card>
      </Section>
      ) : null}

      <Section title="This phone">
        <Card>
          <ToggleRow
            label="Open in admin mode"
            note={startInAdmin ? "The app opens here, in admin mode." : "Off: the app opens on the member side (recommended)."}
            value={startInAdmin}
            onChange={setStartInAdmin}
          />
          <Button label="Switch to the member app" variant="secondary" icon="swap-horizontal" onPress={toMemberApp} fullWidth />
        </Card>
      </Section>
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  onAir: { flexDirection: "row", gap: spacing.lg, alignItems: "center", padding: spacing.lg, borderRadius: radius.card, backgroundColor: colors.navy },
  onAirLive: { backgroundColor: "#5A1620" },
  onAirIcon: { width: 56, height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.accentFill },
  onAirIconLive: { backgroundColor: colors.live },
  pressed: { opacity: 0.88 },
  webRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 52, paddingVertical: spacing.xs },
  webRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
