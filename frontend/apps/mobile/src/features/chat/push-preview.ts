/**
 * Encrypted chats reach the phone as "New message": the server can't read them,
 * so it can't put the words in the alert. While the app is open, the phone can:
 * it opens the newest message itself and shows that text instead (only when
 * the chat isn't locked and "Show message preview" is on for it).
 *
 * When the app is closed the alert stays "New message" — the words would need
 * the keys, and those never leave the app (see the T133 report).
 */
import { useAuth } from "../../stores/auth";
import { withDeadline } from "../../lib/with-timeout";
import { fetchInfo, fetchLatest, previewOf } from "./api";
import { cachedDeviceId } from "./crypto/e2ee";
import { resolveMessages } from "./engine";

/** The words for a foreground alert in an encrypted chat, or null to keep it as it is. */
export async function readablePushText(conversationId: string): Promise<string | null> {
  const userId = useAuth.getState().session?.user.id;
  if (!userId) return null;
  const device = await cachedDeviceId();
  if (device == null) return null;
  const info = await fetchInfo(conversationId).catch(() => null);
  if (!info?.e2ee || !info.me || info.me.locked || info.me.notify_preview === false) return null;
  const row = await fetchLatest(conversationId, device).catch(() => null);
  if (!row || row.deleted || row.sender_id === userId || row.kind === "system") return null;
  const [message] = await resolveMessages(userId, info, [row]).catch(() => []);
  if (!message || message.state !== "sent" || !message.content) return null;
  const text = previewOf(message.content).trim();
  return text ? text.slice(0, 300) : null;
}

export function readablePushTextSoon(conversationId: string, ms = 3_000): Promise<string | null> {
  return withDeadline(readablePushText(conversationId), ms, "push_preview").catch(() => null);
}
