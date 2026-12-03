import { StyleSheet, Text, type TextProps } from "react-native";
import { colors, typeScale } from "../../theme";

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

/** The only text primitive: brand type scale + semantic tone. Scales with system font size. */
export function AppText({
  variant = "body",
  tone,
  style,
  ...rest
}: TextProps & { variant?: Variant; tone?: TextTone }) {
  const color = tone ? toneColor[tone] : variant === "caption" ? colors.inkMuted : colors.ink;
  return <Text maxFontSizeMultiplier={1.6} style={[styles[variant], { color }, style]} {...rest} />;
}

const styles = StyleSheet.create({
  display: { ...typeScale.display },
  headline: { ...typeScale.headline },
  title: { ...typeScale.title },
  subtitle: { ...typeScale.subtitle },
  body: { ...typeScale.body },
  small: { ...typeScale.small },
  caption: { ...typeScale.caption },
  overline: { ...typeScale.overline },
});
