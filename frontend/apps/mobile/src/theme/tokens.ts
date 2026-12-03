/**
 * EPE LAWA mobile design tokens.
 * Single source of truth; UI kit and screens read only these values.
 * The palette mirrors the website's locked brand hexes (@epelawa/ui tokens,
 * frontend/apps/main/app/globals.css): midnight/navy/royal-steel/cobalt with
 * ice-blue, cloud and silver. No second brand palette is maintained here.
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
  inkMuted: "#40516F",
  hairline: "#D8E0EC",
  danger: "#A73545",
  success: "#26614A",
  warning: "#805D18",
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 10,
  card: 14,
  pill: 999,
} as const;

export const type = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: "700" },
  headline: { fontSize: 22, lineHeight: 28, fontWeight: "700" },
  title: { fontSize: 17, lineHeight: 23, fontWeight: "600" },
  body: { fontSize: 15, lineHeight: 22, fontWeight: "400" },
  caption: { fontSize: 12, lineHeight: 17, fontWeight: "500" },
} as const;

export const zIndex = { miniPlayer: 50, banner: 60 } as const;
