import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../stores/auth";
import { fetchInbox, fetchUnread, INBOX_KEY, presencePing, previewOf, UNREAD_KEY, type InboxRow } from "./api";
import { cachedPreview } from "./engine";
import { useChatTopic } from "./live";
import { sortInbox } from "./format";

/** Inbox with live nudges on "chat-user:<me>" and readable previews for encrypted chats. */
export function useInbox() {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...INBOX_KEY, userId],
    queryFn: async () => {
      const rows = await fetchInbox();
      return Promise.all(sortInbox(rows).map(async (row) => {
        if (!row.e2ee || !row.last || row.last.deleted || row.last.kind === "system") return row;
        const content = await cachedPreview(row.id, row.last.id);
        return { ...row, last: { ...row.last, body: content ? previewOf(content) : null } };
      }));
    },
    enabled: Boolean(userId),
    staleTime: 15_000,
  });
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: INBOX_KEY });
    void client.invalidateQueries({ queryKey: UNREAD_KEY });
  }, [client]);
  useChatTopic(userId ? `chat-user:${userId}` : null, ["inbox"], refresh, 60_000);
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
