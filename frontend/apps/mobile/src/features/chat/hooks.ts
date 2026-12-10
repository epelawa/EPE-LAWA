import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../stores/auth";
import { fetchInbox, fetchUnread, INBOX_KEY, presencePing, previewOf, UNREAD_KEY, type InboxRow } from "./api";
// The chat engine (encryption library, media) loads on first use, not at app start:
// the tab bar and Home use these hooks for unread counts.
const engine = () => import("./engine");
import { useChatTopic } from "./live";
import { warmSnapshots } from "./snapshot";
import { sortInbox } from "./format";

async function fillPreviews(userId: string, rows: InboxRow[]): Promise<number> {
  let filled = 0;
  for (const row of rows) {
    if (!row.last) continue;
    const content = await engine().then((e) => e.previewByFetch(userId, row.id, row.last!.id)).catch(() => null);
    if (content) filled += 1;
  }
  return filled;
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null;
function refreshSoon(client: ReturnType<typeof useQueryClient>): void {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void client.invalidateQueries({ queryKey: INBOX_KEY });
  }, 300);
}

/** Inbox with live nudges on "chat-user:<me>" and readable previews for encrypted chats. */
export function useInbox() {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...INBOX_KEY, userId],
    queryFn: async () => {
      const rows = await fetchInbox();
      const misses: InboxRow[] = [];
      const out = await Promise.all(sortInbox(rows).map(async (row) => {
        if (!row.e2ee || !row.last || row.last.deleted || row.last.kind === "system") return row;
        const content = await engine().then((e) => e.cachedPreview(row.id, row.last!.id));
        if (!content && userId) misses.push(row);
        return { ...row, last: { ...row.last, body: content ? previewOf(content) : null } };
      }));
      // Not on this phone yet: open the newest few in the background, then show them.
      if (misses.length && userId) void fillPreviews(userId, misses.slice(0, 6)).then((filled) => { if (filled) refreshSoon(client); });
      // Offline reading: the newest messages of the top chats are kept on the phone (throttled).
      if (userId) {
        const forPrefetch = out;
        setTimeout(() => void import("./prefetch").then((m) => m.prefetchChats(userId, forPrefetch)).catch(() => undefined), 8_000);
      }
      return out;
    },
    enabled: Boolean(userId),
    staleTime: 15_000,
  });
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: INBOX_KEY });
    void client.invalidateQueries({ queryKey: UNREAD_KEY });
  }, [client]);
  useChatTopic(userId ? `chat-user:${userId}` : null, ["inbox"], refresh, 60_000);
  // The inbox is restored from the phone at launch: read the top chats' saved messages into
  // memory now, so tapping one shows its messages on the first frame (no blank, no skeleton).
  const warmKey = (query.data ?? []).slice(0, 20).map((row) => row.id).join(",");
  useEffect(() => {
    if (!warmKey) return;
    const timer = setTimeout(() => void warmSnapshots(warmKey.split(",")), 600);
    return () => clearTimeout(timer);
  }, [warmKey]);
  return { ...query, rows: (query.data ?? []) as InboxRow[], refresh };
}

export function useUnreadChats(): number {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const query = useQuery({ queryKey: [...UNREAD_KEY, userId], queryFn: fetchUnread, enabled: Boolean(userId), staleTime: 30_000, refetchInterval: 120_000 });
  return query.data ?? 0;
}

/** "Online" for others: a ping every 60 s while a chat screen is open (respects the privacy toggle server-side). */
export function usePresence(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    void presencePing();
    const timer = setInterval(() => void presencePing(), 60_000);
    return () => clearInterval(timer);
  }, [active]);
}

/** A ticking clock for relative labels ("online", "last seen 3 min ago"). */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
