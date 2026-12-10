/**
 * Chat notification actions: "Reply" (typed in the notification) and
 * "Mark as read". They run without opening the app; failures fall back to a
 * local notification so a reply is never silently lost.
 */
import * as Notifications from "expo-notifications";
import { supabase } from "../../lib/supabase";
import { fetchInfo, markRead } from "./api";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function conversationFromUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const match = /\/chats\/([0-9a-f-]{36})/i.exec(url);
  return match && UUID.test(match[1]) ? match[1].toLowerCase() : null;
}

export async function handleChatAction(response: Notifications.NotificationResponse, replyAction: string): Promise<boolean> {
  const content = response.notification.request.content;
  const conversationId = conversationFromUrl(content.data?.url);
  if (!conversationId) return false;
  const action = response.actionIdentifier;
  if (action !== replyAction && action !== "chat_mark_read") return false;
  const { data } = await supabase().auth.getSession();
  const userId = data.session?.user.id;
  try {
    if (!userId) throw new Error("signed out");
    if (action === "chat_mark_read") {
      await markRead(conversationId);
    } else {
      const text = (response.userText ?? "").trim().slice(0, 4000);
      if (!text) return true;
      const info = await fetchInfo(conversationId);
      if (!info || !info.member) throw new Error("not a member");
      // The chat engine (encryption library) loads only when a reply is actually sent.
      const { sendContent } = await import("./engine");
      await sendContent(userId, info, { t: "text", body: text });
    }
    await Notifications.dismissNotificationAsync(response.notification.request.identifier).catch(() => undefined);
  } catch {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Reply not sent", body: "Open the chat to try again.", data: { url: `/chats/${conversationId}` },
      },
      trigger: null,
    }).catch(() => undefined);
  }
  return true;
}
