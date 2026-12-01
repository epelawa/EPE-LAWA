import { StyleSheet, Text, type TextProps } from "react-native";
import { colors, typeScale } from "../../theme";

type Variant = keyof typeof typeScale;

export function AppText({ variant = "body", style, ...rest }: TextProps & { variant?: Variant }) {
  return <Text style={[styles[variant], style]} {...rest} />;
}

const styles = StyleSheet.create({
  display: { color: colors.charcoal, ...typeScale.display },
  headline: { color: colors.charcoal, ...typeScale.headline },
  title: { color: colors.charcoal, ...typeScale.title },
  body: { color: colors.charcoal, ...typeScale.body },
  caption: { color: colors.charcoalMuted, ...typeScale.caption },
});
