/**
 * The pointing tour: short tips that point at a real part of the screen, one
 * at a time (not page-by-page onboarding). Pure data, testable in Node.
 *
 * Each step lists target ids in order of preference; the first one that is on
 * screen is used, so a section that moved into More is explained at More, and
 * a step whose target is nowhere on screen is skipped.
 */

export type TourId = "app";
export type TourTarget = { id: string; title: string; body: string };
export type TourText = { title: string; body: string };
/** Animated previews: a small picture of a screen with a hand that scrolls, swipes and taps. */
export type PreviewKind = "news" | "swipe" | "radio" | "business" | "chat" | "stores" | "help" | "settings";
export type TourPreview = { kind: PreviewKind; title: string; body: string };
/**
 * A step points at a real part of the screen (`targets`, first one on screen
 * wins) or shows an animated preview in the middle of the screen (`preview`,
 * always shown; its `targets` list is empty).
 */
export type TourStep = { targets: TourTarget[]; preview?: TourPreview; text?: TourText };

/** Bump when the tour changes enough that everyone should see it again. */
export const TOUR_VERSION: Record<TourId, number> = { app: 3 };

/** Each tip is one short sentence (owner brief, turn 114). */
export const TOURS: Record<TourId, TourStep[]> = {
  app: [
    {
      targets: [
        { id: "nav.pill", title: "Your sections", body: "Tap a section to open it." },
        { id: "nav.rail", title: "Your sections", body: "Tap a section in this side bar to open it." },
      ],
    },
    { targets: [], preview: { kind: "swipe", title: "Swipe between sections", body: "Swipe left or right anywhere on a page to move to the next section." } },
    { targets: [{ id: "home.shortcuts", title: "Shortcuts", body: "Jump straight to Live, Map AI, Radio, Square, Discover or Stores." }] },
    { targets: [], preview: { kind: "news", title: "News", body: "Scroll through the latest stories from Epe Division and tap one to read it." } },
    { targets: [{ id: "nav.square", title: "Square", body: "Chats and groups, including the General Group that everyone in EPE LAWA is in." }] },
    { targets: [], preview: { kind: "chat", title: "Chat", body: "Send messages, photos and voice notes, and long-press a message to react." } },
    { targets: [{ id: "nav.itan", title: "Itan Ilu Mi", body: "Stories of Epe’s towns, people and history, to read and share." }] },
    { targets: [], preview: { kind: "radio", title: "Radio", body: "Tap a station to listen, and tap another to switch." } },
    {
      targets: [
        { id: "nav.discover", title: "Discover", body: "Businesses, places to visit and who’s who in Epe Division." },
        { id: "nav.more", title: "More", body: "Sections that don’t fit on your screen live here, and you choose which ones stay in the bar." },
      ],
    },
    { targets: [], preview: { kind: "business", title: "Business pages", body: "On a business page, tap Message to chat with the owner or Directions to get there." } },
    { targets: [], preview: { kind: "stores", title: "Stores", body: "Fill a basket and send your order to the seller on WhatsApp or by email." } },
    { targets: [], preview: { kind: "help", title: "Everyday help", body: "Check Epe’s weather on Home, watch Live, and call 112 or 767 from Emergency help in Me." } },
    { targets: [{ id: "home.mapai", title: "Map AI", body: "Ask how to get anywhere in Epe, with routes, fares and places, in English, Yorùbá or Pidgin." }] },
    { targets: [{ id: "home.bell", title: "Notifications", body: "Your inbox, where you also choose which alerts reach this phone." }] },
    { targets: [{ id: "nav.me", title: "Me", body: "Your account, saved stories, store and settings, and where you can take this tour again." }] },
    { targets: [], preview: { kind: "settings", title: "Make it yours", body: "In Me, turn on dark mode, Data Saver or the app lock whenever you like." } },
  ],
};

export type ManagedTourInput = {
  id: string;
  title: string;
  subtitle?: string;
  body: readonly { type?: string; text?: string }[];
  revision: number;
};

export function managedTourSteps(input: ManagedTourInput): TourStep[] {
  const blocks = (Array.isArray(input.body) ? input.body : []).filter((block) => block && typeof block.text === "string" && block.text.trim());
  if (!blocks.length) return [{ targets: [], text: { title: input.title, body: input.subtitle || "Read this guided tour." } }];
  return blocks.map((block) => ({
    targets: [],
    text: { title: block.type === "heading" ? block.text!.trim() : input.title, body: block.text!.trim() },
  }));
}

/** The step indexes to try, from `from` towards the end (dir 1) or the start (dir -1). */
export function stepOrder(from: number, dir: 1 | -1, length: number): number[] {
  const order: number[] = [];
  for (let index = from; index >= 0 && index < length; index += dir) order.push(index);
  return order;
}

export type Rect = { x: number; y: number; width: number; height: number };
export type Screen = { width: number; height: number };

/** A target counts only when it is measured and its middle is on screen (not scrolled away). */
export function usableRect(rect: Rect | null, screen: Screen): Rect | null {
  if (!rect || !(rect.width > 0 && rect.height > 0)) return null;
  const midX = rect.x + rect.width / 2;
  const midY = rect.y + rect.height / 2;
  if (midX <= 0 || midY <= 0 || midX >= screen.width || midY >= screen.height) return null;
  return rect;
}

/**
 * Where the tip bubble goes: beside a tall target (the side rail on wide
 * screens), otherwise below the target when it fits there, otherwise above.
 */
export function bubblePlacement(rect: Rect, screen: Screen, bubbleHeight: number, gap = 14): { side: "below" | "above" | "right"; top: number } {
  if (rect.height > screen.height * 0.4) {
    return { side: "right", top: Math.min(Math.max(8, rect.y + rect.height / 2 - bubbleHeight / 2), Math.max(8, screen.height - bubbleHeight - 8)) };
  }
  const below = rect.y + rect.height + gap;
  if (below + bubbleHeight <= screen.height - 8) return { side: "below", top: below };
  return { side: "above", top: Math.max(8, rect.y - gap - bubbleHeight) };
}

/** The arrow's horizontal position inside the bubble, kept off the rounded corners. */
export function arrowLeft(rect: Rect, bubbleLeft: number, bubbleWidth: number, arrow = 14, corner = 18): number {
  const centre = rect.x + rect.width / 2 - bubbleLeft - arrow / 2;
  return Math.min(Math.max(centre, corner), bubbleWidth - corner - arrow);
}
