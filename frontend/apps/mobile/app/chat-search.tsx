import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { SearchBar } from "../src/components/ui/search-bar";
import { Highlight } from "../src/components/ui/highlight";
import { Chip } from "../src/components/ui/chip";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../src/components/ui/state-views";
import { useAuth } from "../src/stores/auth";
import { previewOf, searchServer, starred, type ChatContent } from "../src/features/chat/api";
import { resolveMessages, searchLocal } from "../src/features/chat/engine";
import { searchSnapshots } from "../src/features/chat/snapshot";
import { useInbox } from "../src/features/chat/hooks";
import { inboxTime } from "../src/features/chat/format";
import { ChatAvatar } from "../src/features/chat/components/chat-avatar";

type Hit = { key: string; conversationId: string; messageId: string; title: string; kind: Parameters<typeof ChatAvatar>[0]["kind"]; photoKey: string | null; sender: string | null; text: string; at: string | null };

/**
 * Search across every chat. Plain chats (General Group, channels) are searched on
 * the server; end-to-end encrypted chats can only be searched on this phone, in
 * messages it has already opened, because the server can't read them.
 */
export default function ChatSearchScreen() {
  const { starred: starredParam, q } = useLocalSearchParams<{ starred?: string; q?: string }>();
  const [mode, setMode] = useState<"all" | "starred">(starredParam === "1" ? "starred" : "all");
  // Square's "Search messages for …" opens this page with the words already typed.
  const [term, setTerm] = useState(typeof q === "string" ? q.slice(0, 100) : "");
  const [query, setQuery] = useState(typeof q === "string" ? q.trim().slice(0, 100) : "");
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const inbox = useInbox();
  useEffect(() => { const t = setTimeout(() => setQuery(term.trim()), 300); return () => clearTimeout(t); }, [term]);
  const rows = inbox.data ?? [];
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);

  const results = useQuery({
    queryKey: ["chat", "search", mode, query, userId, rows.length],
    enabled: Boolean(userId) && (mode === "starred" || query.length >= 2),
    queryFn: async (): Promise<Hit[]> => {
      const meta = (id: string, fallback?: string) => {
        const row = byId.get(id);
        return { title: row?.title ?? fallback ?? "Chat", kind: row?.kind ?? "group", photoKey: row?.photo_key ?? null };
      };
      if (mode === "starred") {
        const server = await starred();
        const groups = new Map<string, typeof server>();
        for (const m of server) groups.set(m.conversation_id, [...(groups.get(m.conversation_id) ?? []), m]);
        const hits: Hit[] = [];
        for (const [conv, list] of groups) {
          const resolved = await resolveMessages(userId!, { id: conv, e2ee: list.some((m) => m.kind === "e2ee") }, list);
          for (const m of resolved) hits.push({ key: m.id, conversationId: conv, messageId: m.id, ...meta(conv, m.conversation_title), sender: m.sender?.display_name ?? null, text: previewOf(m.content, m.kind), at: m.created_at });
        }
        return hits.filter((h) => !query || h.text.toLowerCase().includes(query.toLowerCase()));
      }
      let offline = false;
      const [server, local] = await Promise.all([
        searchServer(query).catch(() => { offline = true; return []; }),
        searchLocal(rows.filter((r) => r.e2ee).map((r) => r.id), query),
      ]);
      // No connection: plain chats are searched in what this phone already has.
      if (offline) {
        const cached = await searchSnapshots(rows.filter((r) => !r.e2ee).map((r) => r.id), query);
        const extra: Hit[] = cached.map(({ conversationId, message: m }) => ({ key: `s-${m.id}`, conversationId, messageId: m.id, ...meta(conversationId), sender: m.sender?.display_name ?? null, text: previewOf(m.content, m.kind), at: m.created_at }));
        for (const h of local) extra.push({ key: `l-${h.messageId}`, conversationId: h.conversationId, messageId: h.messageId, ...meta(h.conversationId), sender: null, text: previewOf(h.content as ChatContent), at: null });
        return extra;
      }
      const hits: Hit[] = server.map((m) => ({ key: m.id, conversationId: m.conversation_id, messageId: m.id, ...meta(m.conversation_id, m.conversation_title), sender: m.sender?.display_name ?? null, text: m.body ?? previewOf(null, m.kind), at: m.created_at }));
      for (const h of local) hits.push({ key: `l-${h.messageId}`, conversationId: h.conversationId, messageId: h.messageId, ...meta(h.conversationId), sender: null, text: previewOf(h.content as ChatContent), at: null });
      return hits;
    },
  });

  const chatsMatching = mode === "all" && query.length >= 2 ? rows.filter((r) => (r.title ?? "").toLowerCase().includes(query.toLowerCase())).slice(0, 5) : [];

  return (
    <View style={[styles.screen, { paddingTop: insets.top + DETAIL_BAR_HEIGHT }]}>
      <DetailHeader title={mode === "starred" ? "Starred messages" : "Search chats"} />
      <View style={styles.top}>
        <SearchBar value={term} onChangeText={setTerm} placeholder={mode === "starred" ? "Filter starred" : "Search messages and chats"} autoFocus={mode === "all"} />
        <View style={styles.chips} accessibilityRole="tablist">
          <Chip role="tab" label="All chats" icon="chatbubbles-outline" selected={mode === "all"} onPress={() => setMode("all")} />
          <Chip role="tab" label="Starred" icon="star-outline" selected={mode === "starred"} onPress={() => setMode("starred")} />
        </View>
      </View>
      <FlatList
        data={results.data ?? []}
        keyExtractor={(h) => h.key}
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={chatsMatching.length ? (
          <View>
            <AppText variant="label" style={styles.subhead}>Chats</AppText>
            {chatsMatching.map((r) => (
              <Pressable key={r.id} onPress={() => router.push(`/chats/${r.id}` as Href)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button">
                <ChatAvatar kind={r.kind} title={r.title ?? "Chat"} photoKey={r.photo_key} size={44} />
                <AppText variant="subtitle" numberOfLines={1} style={styles.flex}>{r.title}</AppText>
              </Pressable>
            ))}
            <AppText variant="label" style={styles.subhead}>Messages</AppText>
          </View>
        ) : undefined}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push({ pathname: "/chats/[id]", params: { id: item.conversationId, message: item.messageId } } as unknown as Href)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${item.title}: ${item.text}`}>
            <ChatAvatar kind={item.kind} title={item.title} photoKey={item.photoKey} size={44} />
            <View style={styles.flex}>
              <View style={styles.line}>
                <AppText variant="subtitle" numberOfLines={1} style={styles.flex}>{item.title}</AppText>
                {item.at ? <AppText variant="caption">{inboxTime(item.at)}</AppText> : null}
              </View>
              <AppText variant="small" tone="soft" numberOfLines={2}>{item.sender ? `${item.sender}: ` : ""}<Highlight text={item.text} query={query} /></AppText>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          results.isError ? <ErrorState error={results.error} onRetry={() => void results.refetch()} />
          : results.isFetching ? <View style={styles.top}><SkeletonRow /><SkeletonRow /></View>
          : mode === "starred" ? <EmptyState icon="star-outline" title="No starred messages" note="Long-press a message and tap Star to keep it here." />
          : query.length >= 2 ? <EmptyState icon="search-outline" title={`Nothing found for “${query}”`} note="Encrypted chats are searched on this phone only, in messages you've already opened." />
          : <EmptyState icon="search-outline" title="Search your chats" note="Type at least 2 letters." />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1 },
  top: { paddingHorizontal: spacing.lg, gap: spacing.sm, paddingVertical: spacing.sm },
  subhead: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, color: colors.inkMuted },
  row: { flexDirection: "row", gap: spacing.md, alignItems: "center", paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  chips: { flexDirection: "row", gap: spacing.sm },
  pressed: { backgroundColor: colors.mist },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
