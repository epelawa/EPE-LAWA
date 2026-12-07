import type { ExpoChannel } from "./expo-push-send";

/** Android channel per kind: admin alerts (urgent ones ring louder), listings, support, community. */
export function channelForKind(kind: string): ExpoChannel {
  if (kind === "admin_urgent") return "admin_urgent";
  if (kind === "admin_alert") return "admin";
  if (kind === "listing_status" || kind === "business_status") return "listings";
  if (kind === "support_reply") return "support";
  if (kind === "chat_message" || kind === "chat_mention") return "chat";
  return "community";
}
