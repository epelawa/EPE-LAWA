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
