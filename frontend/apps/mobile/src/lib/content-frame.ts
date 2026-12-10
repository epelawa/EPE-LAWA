/**
 * Screen-size adaptation (T136, iPhone + iPad + Android tablets).
 *
 * Phones use the full width, exactly as before. On anything wider than a
 * reading column (iPad, Android tablets, a phone in wide landscape) the content
 * sits in a centred column of MAX_CONTENT_WIDTH next to the side rail, so text
 * lines, cards and photos keep phone-like proportions instead of stretching
 * edge to edge. Pictures and carousels size themselves from useContentWidth(),
 * never from the raw window width, so they always fit the column.
 */
import { createContext, useContext, useMemo } from "react";
import { useWindowDimensions } from "react-native";

/** Widest the main content gets (points). iPad mini portrait is 744, so a 768–1366 iPad gets side gutters. */
export const MAX_CONTENT_WIDTH = 760;

export type ContentFrame = { width: number; gutter: number };

/** The column for a window width, after the space a side rail takes on the left. */
export function contentFrame(windowWidth: number, leftInset = 0): ContentFrame {
  const available = Math.max(0, windowWidth - Math.max(0, leftInset));
  const width = Math.min(available, MAX_CONTENT_WIDTH);
  return { width: Math.round(width), gutter: Math.max(0, Math.floor((available - width) / 2)) };
}

/** Space already taken on the left (the tab rail). Set by the tabs layout for its sections. */
export const ContentInsetContext = createContext(0);

/** The current content column: `width` to size media by, `gutter` = side padding that centres it. */
export function useContentFrame(): ContentFrame {
  const { width } = useWindowDimensions();
  const inset = useContext(ContentInsetContext);
  return useMemo(() => contentFrame(width, inset), [width, inset]);
}

/** Width of the content column (equals the window width on phones). */
export function useContentWidth(): number {
  return useContentFrame().width;
}
