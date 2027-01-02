/**
 * The adaptive bottom bar (§18): which sections sit in the floating pill and
 * which move to "More", measured from the real screen width, the text size and
 * the orientation at runtime, plus the person's own choice (Me > Settings >
 * Navigation, saved on this phone).
 *
 * - ≥ 400 dp: all six sections; 360–399 dp: all six, a little smaller.
 * - < 360 dp, large text or a short landscape screen: the four highest-priority
 *   sections plus More.
 * - Overflow takes Radio first, then Discover (then Itan Ilu Mi, Square, News);
 *   if only one section does not fit, only that one moves.
 * - Every target stays ≥ 44 dp; nothing is clipped, overlapped or scrolled.
 * - Tablets and tight landscape get a side rail instead of the bottom bar.
 * Home and Me are fixed (Home always in the bar, Me is its own round button).
 */
// Pure sizing rules (no React / native imports) so they can be tested on real sizes.

export const SECTION_ORDER = ["home", "news", "square", "itan", "discover", "radio"] as const;
export type SectionKey = (typeof SECTION_ORDER)[number];
/** First to leave the bar when space runs out. Home never leaves. */
export const OVERFLOW_PRIORITY: readonly SectionKey[] = ["radio", "discover", "itan", "square", "news"];

export const SECTION_LABELS: Record<SectionKey | "me", string> = {
  home: "Home",
  news: "News",
  square: "Square",
  itan: "Itan Ilu Mi",
  discover: "Discover",
  radio: "Radio",
  me: "Me",
};

/** Bar geometry (dp). */
export const NAV = {
  height: 60,
  /** Every tab target is at least this wide and tall. */
  minTarget: 44,
  maxSlot: 56,
  railWidth: 80,
  activeMax: 150,
} as const;

/** Sizes for one screen width: roomy (≥ 400 dp) or scaled down (narrower, or larger text). */
export type NavGeometry = { sideMargin: number; meSize: number; meGap: number; pillPadding: number; iconSize: number; fontSize: number; stacked: boolean };

/** Wide phones: label beside the icon. */
const ROOMY: NavGeometry = { sideMargin: 12, meSize: 54, meGap: 8, pillPadding: 5, iconSize: 21, fontSize: 12, stacked: false };
/** 400 dp and up when six side-by-side labels would not fit: the label sits under the icon. */
const ROOMY_STACKED: NavGeometry = { sideMargin: 12, meSize: 54, meGap: 8, pillPadding: 5, iconSize: 20, fontSize: 10.5, stacked: true };
/** 360–399 dp (or larger text): everything a little smaller. */
const SCALED: NavGeometry = { sideMargin: 6, meSize: 46, meGap: 6, pillPadding: 3, iconSize: 19, fontSize: 9.5, stacked: true };

export type NavLayout = {
  mode: "bar" | "rail";
  /** Sections shown in the pill, in bar order. */
  pill: SectionKey[];
  /** Sections reached from More, in bar order. */
  more: SectionKey[];
  /** Pager order: pill sections, then More sections, then Me (swipes follow what you see). */
  order: (SectionKey | "me")[];
  /** Most sections the pill can hold on this screen right now (Customize uses it). */
  fitLimit: number;
  compact: boolean;
  geometry: NavGeometry;
  textScale: number;
  pillWidth: number;
};

/** Label font size after the person's text size (capped so the bar never breaks). */
export function labelFont(geometry: NavGeometry, textScale: number): number {
  return geometry.fontSize * Math.min(textScale, geometry.stacked ? 1.3 : 1.2);
}

/** Bold label width estimate (em per character, with a safety margin). */
export function textWidth(label: string, fontSize: number): number {
  let em = 0;
  for (const char of label) em += /[iIl1t.,' ]/.test(char) ? 0.32 : /[mwMW]/.test(char) ? 0.88 : /[A-Z]/.test(char) ? 0.68 : 0.57;
  return em * fontSize * 1.1;
}

/**
 * Width the active tab needs so its label is never cut: icon and label side by
 * side (roomy), or the label under the icon (scaled down). Text widths are
 * estimated generously; the label can also shrink a little as a last resort.
 */
export function activeWidth(label: string, textScale: number, geometry: NavGeometry): number {
  const text = textWidth(label, labelFont(geometry, textScale));
  const width = geometry.stacked ? text + 14 : 10 + geometry.iconSize + 6 + text + 12;
  return Math.min(NAV.activeMax, Math.max(NAV.minTarget, Math.ceil(width)));
}

export function computeNavLayout(input: { width: number; height: number; textScale: number; userMore: SectionKey[] | null; insetsLeft?: number; insetsRight?: number }): NavLayout {
  const { width, height, textScale } = input;
  const landscape = width > height;
  const shortest = Math.min(width, height);
  const rail = shortest >= 600 || (landscape && height < 480);
  if (rail) {
    // A side rail holds every section comfortably.
    const more: SectionKey[] = (input.userMore ?? []).filter((key) => key !== "home");
    const pill = SECTION_ORDER.filter((key) => !more.includes(key));
    const moreOrdered = SECTION_ORDER.filter((key) => more.includes(key));
    return { mode: "rail", pill, more: moreOrdered, order: [...pill, ...moreOrdered, "me"], fitLimit: SECTION_ORDER.length, compact: false, geometry: ROOMY, textScale, pillWidth: 0 };
  }
  const usable = width - (input.insetsLeft ?? 0) - (input.insetsRight ?? 0);
  const largeText = textScale >= 1.3;
  const compact = usable < 400 || textScale > 1.15;
  const allLabels = SECTION_ORDER.map((key) => SECTION_LABELS[key]);
  const innerFor = (g: NavGeometry) => Math.max(0, usable - g.sideMargin * 2 - g.meSize - g.meGap) - g.pillPadding * 2;
  // How many slots fit: one active tab (with its label) and the rest as 44 dp icons.
  const fitsWith = (g: NavGeometry, slots: number, labels: string[]) => Math.max(...labels.map((label) => activeWidth(label, textScale, g))) + (slots - 1) * NAV.minTarget <= innerFor(g);
  const geometry = compact ? SCALED : fitsWith(ROOMY, SECTION_ORDER.length, allLabels) ? ROOMY : ROOMY_STACKED;
  const pillWidth = Math.max(0, usable - geometry.sideMargin * 2 - geometry.meSize - geometry.meGap);
  const fits = (slots: number, labels: string[]) => fitsWith(geometry, slots, labels);
  let slots: number = SECTION_ORDER.length;
  while (slots > 2 && !fits(slots, [...allLabels, "More"])) slots -= 1;
  // From the brief: small phones, large text and short landscape screens get 4 + More.
  if (usable < 360 || largeText || (landscape && height < 500)) slots = Math.min(slots, 5);
  // With an overflow, More takes one slot: if six do not fit, five sections + More.
  const fitLimit = slots >= SECTION_ORDER.length ? SECTION_ORDER.length : Math.max(1, slots - 1);
  const wanted = new Set<SectionKey>((input.userMore ?? []).filter((key) => key !== "home"));
  let inPill = SECTION_ORDER.filter((key) => !wanted.has(key));
  for (const key of OVERFLOW_PRIORITY) {
    if (inPill.length <= fitLimit) break;
    inPill = inPill.filter((k) => k !== key);
  }
  let pill = SECTION_ORDER.filter((key) => inPill.includes(key));
  let more = SECTION_ORDER.filter((key) => !inPill.includes(key));
  const referenceGeometry = { ...geometry, stacked: true, fontSize: 11, iconSize: 22 };
  const naturalWidthFor = (pillSections: readonly SectionKey[], moreSections: readonly SectionKey[]) =>
    pillSections.reduce((sum, key) => sum + referenceSlotWidth(SECTION_LABELS[key], textScale), 0) +
    (moreSections.length ? moreSlotWidth(moreSections, textScale) : 0) + geometry.pillPadding * 2;
  const initialNaturalWidth = naturalWidthFor(pill, more);
  if (initialNaturalWidth > pillWidth && more.length === 0) {
    const overflow = OVERFLOW_PRIORITY.find((key) => pill.includes(key));
    if (overflow) {
      inPill = inPill.filter((key) => key !== overflow);
      pill = SECTION_ORDER.filter((key) => inPill.includes(key));
      more = SECTION_ORDER.filter((key) => !inPill.includes(key));
    }
  }
  const naturalWidth = naturalWidthFor(pill, more);
  return { mode: "bar", pill, more, order: [...pill, ...more, "me"], fitLimit, compact, geometry: referenceGeometry, textScale, pillWidth: Math.min(pillWidth, naturalWidth) };
}

/** Stable icon-over-label targets: selection never pulls neighbouring tabs. */
export function referenceSlotWidth(label: string, textScale = 1): number {
  return Math.max(64, Math.ceil(textWidth(label, 11 * Math.min(Math.max(textScale, 1), 1.3)) + 20));
}

/** More keeps one width whether it is idle or showing the active overflow section. */
export function moreSlotWidth(sections: readonly SectionKey[], textScale = 1): number {
  return sections.reduce(
    (width, key) => Math.max(width, referenceSlotWidth(SECTION_LABELS[key], textScale)),
    referenceSlotWidth("More", textScale),
  );
}

export const TAB_ACTIVE_COLORS: Record<SectionKey | "more", string> = {
  home: "#A7C5F5", news: "#B6D8FA", square: "#C1C8EF", itan: "#D6CCF0",
  discover: "#AFD9DD", radio: "#C8D4F4", more: "#C9D2E3",
};
