/** Bundled first-delivery history. Publication date/version are supplied only
 * by an approved native release; drafting a change does not announce it. */
export type ReleaseItem = { icon: string; title: string; note: string; android?: true };
export const LEGACY_NOTES: { icon: string; title: string; note: string; android?: true }[] = [
  { icon: "navigate", title: "Your arrow leads the way", note: "On the map, you are now an arrow that points the way you are moving — not just a dot. Ask about any place and the Start Journey button is already on the card; one tap and you're on your way." },
  { icon: "cloud-offline", title: "Read your chats with no data", note: "Up to 300 of the latest messages in each chat stay on your phone, sealed with your phone's own key. Turn your data off and your chats still open at once — scroll back through weeks of history, like on WhatsApp." },
  { icon: "newspaper", title: "News works with no data", note: "The news you've read before stays on your phone. Open the News page with data off and your stories are there straight away — no waiting — and anything new arrives when you're back online." },
  { icon: "map", title: "Map AI remembers places offline", note: "Places you've asked about before answer instantly, even with data off — saved on your phone the first time you asked. Only brand-new questions need the network." },
  { icon: "hand-left", title: "Hold a message for the full menu", note: "Press and hold any message for quick reactions plus Reply, Copy text, Share, Reply privately, Message info, Forward, Select, Star, Pin, Edit, Delete for me and Delete for everyone — the same set you know from Telegram." },
  { icon: "checkmark-done", title: "See when they read your last message", note: "In your chat list, your own last message now shows a tick — and a double tick once the other person has read it, without opening the chat." },
  { icon: "save", title: "Save branded screenshots to your phone", note: "The branded screenshot maker now has a Save button that puts the picture straight into your photos, plus 15 fresh looks to choose from — gradients, frames and a phone cutout that crops itself." },
  { icon: "link", title: "Read the original story", note: "When a story first appeared somewhere else, a button at the bottom of the article takes you straight to the original report." },
  { icon: "radio", title: "The radio tells you what's next", note: "The player now shows the programme coming up, and the Radio page has a Thursday 1:30 pm alert — get a notification the moment the show goes on air, even with the app closed." },
];

export const NEXT_RELEASE_NOTES: ReleaseItem[] = [
  { icon: "apps", title: "A smoother bottom bar", note: "Every tab keeps its label. Scroll the rounded bar to reveal more, or move sections into More from Customize. Fewer tabs make a smaller bar." },
  { icon: "partly-sunny", title: "A cleaner Weather page", note: "Less technical text, with location controls and saved-forecast warnings still available." },
  { icon: "pulse", title: "Check this phone without a reset", note: "Open Diagnostics & recovery in settings to check connectivity, refresh failed reads or clear temporary pictures without removing drafts and saved documents." },
];
export function approvedRelease(id: string | undefined, date: string | undefined, version: string, now = Date.now()) {
  if (id !== 'urgent-first-delivery' || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d+\.\d+\.\d+$/.test(version)) return null;
  const parsed = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0,10) !== date || parsed > now) return null;
  return { id: `${id}:${version}:${date}`, date, version, items: NEXT_RELEASE_NOTES };
}
