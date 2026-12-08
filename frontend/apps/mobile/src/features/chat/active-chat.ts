/**
 * The chat on screen right now. A push for that chat is not shown while you are
 * reading it (the message is already appearing in front of you); every other
 * chat, and every other kind of alert, shows as usual.
 *
 * Alerts are also grouped by chat: a new message replaces that chat's earlier
 * alert in the notification shade instead of stacking another one, and opening
 * a chat clears its alerts.
 */
import * as Notifications from "expo-notifications";

let active: string | null = null;

export function setActiveChat(conversationId: string | null): void {
  active = conversationId;
  if (conversationId) void dismissChatAlerts(conversationId);
}

export function activeChat(): string | null {
  return active;
}

/** The chat a push belongs to (`data.thread`, or a `/chats/<id>` link), else null. */
export function chatOfPush(data: Record<string, unknown> | null | undefined): string | null {
  if (!data) return null;
  if (typeof data.thread === "string" && data.thread) return data.thread;
  const url = typeof data.url === "string" ? data.url : "";
  const match = /\/chats\/([0-9a-f-]{36})(?:[/?#]|$)/i.exec(url);
  return match ? match[1] : null;
}

/** True for a chat push whose chat is open in front of the member. */
export function isForOpenChat(data: Record<string, unknown> | null | undefined): boolean {
  if (!active || !data) return false;
  return chatOfPush(data) === active;
}

/** Removes this chat's alerts from the notification shade (all, or all but `keep`). */
export async function dismissChatAlerts(conversationId: string, keep?: string): Promise<void> {
  try {
    const shown = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(shown
      .filter((n) => n.request.identifier !== keep && chatOfPush(n.request.content.data as Record<string, unknown> | undefined) === conversationId)
      .map((n) => Notifications.dismissNotificationAsync(n.request.identifier).catch(() => undefined)));
  } catch {
    // The shade can't be read on this phone: alerts simply stack.
  }
}
