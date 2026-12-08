/**
 * EPE LAWA mobile design tokens.
 * Single source of truth; UI kit and screens read only these values.
 * The palette mirrors the website's locked brand hexes (@epelawa/ui tokens,
 * frontend/apps/main/app/globals.css): midnight/navy/royal-steel/cobalt with
 * ice-blue, cloud and silver. No second brand palette is maintained here; the
 * shortcut-tile gradients are the same ones the website's homepage tiles use.
 */
export const colors = {
  midnight: "#0A1023",
  navy: "#17264A",
  royalSteel: "#294B91",
  cobalt: "#477FE0",
  iceBlue: "#A7C5F5",
  cloud: "#F1F4FA",
  mist: "#E7EDF8",
  silver: "#A6B2C5",
  white: "#FFFFFF",
  /**
   * Solid fills that carry white text or icons (send button, own bubbles, chips,
   * badges). Kept apart from royalSteel/cobalt, which are also used as text
   * colours: in dark mode text needs a lighter blue and a white label needs a
   * darker one, and one colour can't do both.
   */
  accentFill: "#294B91",
  badgeFill: "#477FE0",
  dangerFill: "#A73545",
  successFill: "#26614A",
  warningFill: "#805D18",
  /** The filled part of a poll bar, under normal text. */
  pollFill: "#A7C5F5",
  /** Cards, sheets and stack headers (white in light mode). */
  surface: "#FFFFFF",
  /** Headings and strong text that is navy in light mode. */
  heading: "#17264A",
  ink: "#0A1023",
  inkSoft: "#22314F",
  inkMuted: "#5A6A86",
  hairline: "#DCE3EE",
  danger: "#A73545",
  dangerSoft: "#FBEAEC",
  success: "#26614A",
  successSoft: "#E4F3EC",
  warning: "#805D18",
  warningSoft: "#FBF1DC",
  live: "#D63B3B",
  focus: "#FFDB29",
  scrim: "rgba(10, 16, 35, 0.55)",
} as const;

/** The light palette, kept as it was at launch: the splash screen always uses it, even in dark mode. */
export const lightColors = Object.freeze({ ...colors });

/**
 * Dark mode (Settings → Appearance). Applied once at launch, before any screen
 * builds its styles (see theme/boot.ts); the brand navy, midnight and the tile
 * gradients stay the same, so headers and heroes look identical in both modes.
 */
export const darkColors: Partial<Record<keyof typeof colors, string>> = {
  // Text and icon blues: at least 5:1 on every dark surface (cloud, surface, mist).
  royalSteel: "#7099EA",
  cobalt: "#6F9BEA",
  // Fills under white text: at least 5:1 against white.
  accentFill: "#2C56A8",
  badgeFill: "#2C56A8",
  dangerFill: "#B83F52",
  successFill: "#2A7A58",
  warningFill: "#9A6F1C",
  pollFill: "#2A3D66",
  // Muted text on blue (own-bubble times, header subtitles): 5:1 on accentFill and navy.
  iceBlue: "#D5E2FA",
  cloud: "#0E1526",
  mist: "#1B2640",
  silver: "#8B97AE",
  surface: "#152038",
  heading: "#E3EAF7",
  ink: "#EEF2FA",
  inkSoft: "#CDD6E8",
  inkMuted: "#94A3BF",
  hairline: "#26334F",
  danger: "#E26D7C",
  dangerSoft: "#3A1D25",
  success: "#52B88C",
  successSoft: "#163327",
  warning: "#E1B357",
  warningSoft: "#382C14",
  scrim: "rgba(0, 0, 0, 0.62)",
};

/** Website homepage shortcut-tile gradients (home-client-refresh.css). */
export const tileGradients = {
  blue: ["#2458B1", "#071D49"],
  green: ["#258052", "#075235"],
  purple: ["#7956AD", "#493274"],
  orange: ["#B9582B", "#82371E"],
  teal: ["#167C93", "#085469"],
  indigo: ["#415CAB", "#24396E"],
} as const;

export const gradients = {
  hero: [colors.midnight, colors.navy, colors.royalSteel],
  heroSoft: [colors.navy, colors.royalSteel],
  scrimBottom: ["rgba(10,16,35,0)", "rgba(10,16,35,0.88)"],
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  // One UI / iOS style continuous corners: a little rounder everywhere.
  sm: 10,
  md: 14,
  lg: 20,
  card: 22,
  xl: 26,
  sheet: 28,
  pill: 999,
} as const;

export const type = {
  display: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.4 },
  headline: { fontSize: 22, lineHeight: 28, fontWeight: "800", letterSpacing: -0.2 },
  title: { fontSize: 17, lineHeight: 23, fontWeight: "700" },
  subtitle: { fontSize: 15, lineHeight: 21, fontWeight: "600" },
  body: { fontSize: 15, lineHeight: 22, fontWeight: "400" },
  small: { fontSize: 13, lineHeight: 19, fontWeight: "500" },
  caption: { fontSize: 12, lineHeight: 17, fontWeight: "500" },
  /** Small bold label in normal sentence case (badges, short section names). */
  label: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
} as const;

export const shadow = {
  card: {
    shadowColor: colors.midnight,
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  raised: {
    shadowColor: colors.midnight,
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
} as const;

/** Minimum touch target (Android accessibility guidance). */
export const touch = { min: 44 } as const;

export const zIndex = { miniPlayer: 50, banner: 60 } as const;
