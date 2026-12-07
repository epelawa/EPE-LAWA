import { PixelRatio, StyleSheet, Text, type TextProps, type TextStyle } from "react-native";
import { colors, typeScale } from "../../theme";
import { useLibrary } from "../../features/library/store";

type Variant = keyof typeof typeScale;
export type TextTone = "default" | "soft" | "muted" | "inverse" | "inverseMuted" | "accent" | "danger" | "success";

const toneColor: Record<TextTone, string> = {
  default: colors.ink,
  soft: colors.inkSoft,
  muted: colors.inkMuted,
  inverse: colors.white,
  inverseMuted: colors.iceBlue,
  accent: colors.royalSteel,
  danger: colors.danger,
  success: colors.success,
};

/**
 * Most the phone's own font-size setting may enlarge text, on top of the app's
 * text size. Together they are capped so the largest choice still fits.
 */
const MAX_COMBINED = 2;

/** The app-wide text size chosen in Settings (Small 0.9 · Default 1 · Large 1.15 · Extra large 1.3). */
export function useTextScale(): number {
  return useLibrary((s) => s.textScale);
}

/** App size × the phone's font size, capped — for layouts that must adapt (e.g. the tab bar). */
export function useEffectiveTextScale(): number {
  const scale = useTextScale();
  return Math.min(MAX_COMBINED, scale * PixelRatio.getFontScale());
}

/** Scales a style's font size and line height by the app-wide text size. */
export function scaleTextStyle(style: TextStyle, scale: number): TextStyle {
  if (scale === 1) return style;
  return {
    ...style,
    ...(typeof style.fontSize === "number" ? { fontSize: Math.round(style.fontSize * scale * 10) / 10 } : null),
    ...(typeof style.lineHeight === "number" ? { lineHeight: Math.round(style.lineHeight * scale) } : null),
  };
}

/**
 * The only text primitive: brand type scale + semantic tone. Follows the
 * app-wide text size (Settings → Text size) everywhere, and the phone's
 * system font size on top of it (capped so layouts never break).
 * `fixedSize` opts out of the app size for chrome that already adapts itself.
 */
export function AppText({
  variant = "body",
  tone,
  style,
  fixedSize,
  ...rest
}: TextProps & { variant?: Variant; tone?: TextTone; fixedSize?: boolean }) {
  const scale = useTextScale();
  const color = tone ? toneColor[tone] : variant === "caption" ? colors.inkMuted : colors.ink;
  const appScale = fixedSize ? 1 : scale;
  const flat = StyleSheet.flatten([styles[variant], { color }, style]) as TextStyle;
  return <Text maxFontSizeMultiplier={Math.max(1, MAX_COMBINED / appScale)} style={scaleTextStyle(flat, appScale)} {...rest} />;
}

const styles = StyleSheet.create({
  display: { ...typeScale.display },
  headline: { ...typeScale.headline },
  title: { ...typeScale.title },
  subtitle: { ...typeScale.subtitle },
  body: { ...typeScale.body },
  small: { ...typeScale.small },
  caption: { ...typeScale.caption },
  label: { ...typeScale.label },
});
