import { StyleSheet, Text, type TextProps } from "react-native";
import { colors, typeScale } from "../../theme";

type Variant = keyof typeof typeScale;

export function AppText({ variant = "body", style, ...rest }: TextProps & { variant?: Variant }) {
  return <Text style={[styles[variant], style]} {...rest} />;
}

const styles = StyleSheet.create({
  display: { color: colors.ink, ...typeScale.display },
  headline: { color: colors.ink, ...typeScale.headline },
  title: { color: colors.ink, ...typeScale.title },
  body: { color: colors.ink, ...typeScale.body },
  caption: { color: colors.inkMuted, ...typeScale.caption },
});
