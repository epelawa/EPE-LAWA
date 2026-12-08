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
export type TourStep = { targets: TourTarget[] };

/** Bump when the tour changes enough that everyone should see it again. */
export const TOUR_VERSION: Record<TourId, number> = { app: 1 };

export const TOURS: Record<TourId, TourStep[]> = {
  app: [
    {
      targets: [
        { id: "nav.pill", title: "Your sections", body: "Tap a section to open it, or swipe left and right on the screen to move between them." },
        { id: "nav.rail", title: "Your sections", body: "Tap a section to open it. Everything in EPE LAWA starts from this side bar." },
      ],
    },
    { targets: [{ id: "nav.square", title: "Square", body: "Chats and groups. Everyone in EPE LAWA is in the General Group." }] },
    { targets: [{ id: "nav.itan", title: "Itan Ilu Mi", body: "Stories of Epe’s towns, people and history, to read and share." }] },
    {
      targets: [
        { id: "nav.discover", title: "Discover", body: "Businesses, places to visit and who’s who in Epe Division." },
        { id: "nav.more", title: "More", body: "Sections that don’t fit on your screen live here. You can choose which ones stay in the bar." },
      ],
    },
    { targets: [{ id: "home.mapai", title: "Map AI", body: "Ask how to get anywhere in Epe: routes, fares and places, in English, Yorùbá or Pidgin." }] },
    { targets: [{ id: "home.bell", title: "Notifications", body: "Your inbox. Choose here which alerts reach this phone." }] },
    { targets: [{ id: "nav.me", title: "Me", body: "Your account, settings and badges. You can take this tour again from Me at any time." }] },
  ],
};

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
