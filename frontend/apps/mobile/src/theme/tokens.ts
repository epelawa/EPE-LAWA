/**
 * EPE LAWA mobile design tokens (master prompt Part 17).
 * Single source of truth; UI kit and screens read only these values.
 */
export const colors = {
  forest: "#123B2B",
  forestDeep: "#0C2A1F",
  sand: "#E8E3D7",
  ivory: "#FAF9F5",
  white: "#FFFFFF",
  charcoal: "#262B28",
  charcoalMuted: "#5A615C",
  hairline: "#D9D3C6",
  danger: "#8C2F22",
  success: "#1E5C3F",
  warning: "#8A5B16",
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
