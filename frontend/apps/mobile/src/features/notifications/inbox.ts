/**
 * The member's notification inbox and delivery switches: the same rows and
 * preferences as the website's Notifications tab. Reads and the read mark use
 * the member's own session (row-level security limits both to their rows;
 * the column grant limits the update to read_at).
 */
import { AppError } from "../../lib/errors";
import { rows, run, supabase } from "../../lib/supabase";

export type InboxItem = { id: string; kind: string; title: string; body: string; url: string | null; image_key?: string | null; image_alt?: string | null; read_at: string | null; created_at: string };
export const INBOX_PAGE = 30;

export const KIND_LABELS: Record<string, string> = {
  comment_reply: "Reply to your comment",
  forum_reply: "Square reply",
  forum_mention: "Mention",
  chat_message: "Chat",
  chat_mention: "Mentioned you",
  chat_moderation: "Chat safety",
  support_reply: "Support",
  listing_status: "Your listing",
  order_status: "Your order",
  member_follow: "New follower",
  direct_message: "Message",
  news_published: "Newsroom",
  radio_live: "Radio",
  moderation: "Moderation",
  admin_message: "EPE LAWA",
  business_status: "Your listing",
  event_status: "Your event",
  admin_alert: "Admin alert",
  admin_urgent: "Urgent admin alert",
};

export const KIND_ICONS: Record<string, string> = {
  comment_reply: "chatbubble-ellipses-outline",
  forum_reply: "chatbubbles-outline",
  forum_mention: "at-outline",
  chat_message: "chatbubbles-outline",
  chat_mention: "at-outline",
  chat_moderation: "shield-outline",
  support_reply: "help-buoy-outline",
  listing_status: "storefront-outline",
  order_status: "receipt-outline",
  member_follow: "person-add-outline",
  direct_message: "mail-outline",
  news_published: "newspaper-outline",
  radio_live: "radio-outline",
  moderation: "shield-checkmark-outline",
  admin_message: "megaphone-outline",
  business_status: "storefront-outline",
  event_status: "calendar-outline",
  admin_alert: "shield-outline",
  admin_urgent: "alert-circle-outline",
};

export async function fetchInbox(page: number): Promise<InboxItem[]> {
  const from = Math.max(0, page) * INBOX_PAGE;
  return rows<InboxItem>(
    "notifications",
    supabase().from("notifications").select("id,kind,title,body,url,image_key,image_alt,read_at,created_at").order("created_at", { ascending: false }).range(from, from + INBOX_PAGE - 1),
  );
}

export async function fetchUnreadCount(): Promise<number> {
  const { count, error } = await supabase().from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
  if (error) throw new AppError("server", "notifications_unread");
  return count ?? 0;
}

/** Unread admin alerts (only staff ever have these; the database sends them to no one else). */
export async function fetchUnreadAdminCount(): Promise<number> {
  const { count, error } = await supabase().from("notifications").select("id", { count: "exact", head: true }).is("read_at", null).in("kind", ["admin_alert", "admin_urgent"]);
  if (error) throw new AppError("server", "notifications_unread_admin");
  return count ?? 0;
}

/** Mark one notification, or all unread ones, as read. */
export async function markRead(userId: string, id?: string): Promise<void> {
  let query = supabase().from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", userId).is("read_at", null);
  if (id) query = query.eq("id", id);
  await run("notifications_read", query);
}

// ---------------------------------------------------------------------------
// Delivery switches (notification_preferences). Defaults match the database.
// ---------------------------------------------------------------------------
export const PREFERENCE_KEYS = [
  "in_app_news", "in_app_comments", "push_comments", "in_app_forum", "push_forum", "in_app_social", "push_social",
  "in_app_messages", "push_messages", "in_app_submissions", "push_submissions", "in_app_support", "push_support",
] as const;
export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];
export type Preferences = Record<PreferenceKey, boolean>;
export const PREFERENCE_DEFAULTS: Preferences = {
  in_app_news: true, in_app_comments: true, push_comments: false, in_app_forum: true, push_forum: false,
  in_app_social: true, push_social: false, in_app_messages: true, push_messages: true, in_app_submissions: true, push_submissions: true,
  in_app_support: true, push_support: true,
};

/** One row per kind of update: its in-app switch and (where one exists) its phone-alert switch. */
export const PREFERENCE_GROUPS: { title: string; note: string; inApp: PreferenceKey; push?: PreferenceKey }[] = [
  { title: "Chats", note: "New messages and @mentions in your Square chats and groups. Mute single chats from the chat itself.", inApp: "in_app_messages", push: "push_messages" },
  { title: "Village Square posts", note: "Replies and mentions in your Square discussions.", inApp: "in_app_forum", push: "push_forum" },
  { title: "Replies to your comments", note: "When someone replies to a comment you left on a story.", inApp: "in_app_comments", push: "push_comments" },
  { title: "New followers", note: "When a member starts following you.", inApp: "in_app_social", push: "push_social" },
  { title: "Listing updates", note: "When your business listing or event is approved, goes live, is about to end or needs changes.", inApp: "in_app_submissions", push: "push_submissions" },
  { title: "Ticket replies", note: "When our team replies to your support ticket or changes its status.", inApp: "in_app_support", push: "push_support" },
  { title: "Newsroom updates", note: "New stories from writers and topics you follow.", inApp: "in_app_news" },
];

export async function fetchPreferences(userId: string): Promise<Preferences> {
  const row = await run<Partial<Preferences>>(
    "notification_preferences",
    supabase().from("notification_preferences").select(PREFERENCE_KEYS.join(",")).eq("user_id", userId).maybeSingle(),
  );
  const out = { ...PREFERENCE_DEFAULTS };
  for (const key of PREFERENCE_KEYS) if (typeof row?.[key] === "boolean") out[key] = row[key] as boolean;
  return out;
}

export async function savePreference(userId: string, key: PreferenceKey, value: boolean): Promise<void> {
  if (!(PREFERENCE_KEYS as readonly string[]).includes(key)) throw new AppError("invalid", "notification_preferences");
  await run("notification_preferences_save", supabase().from("notification_preferences").upsert({ user_id: userId, [key]: value }, { onConflict: "user_id" }));
}
