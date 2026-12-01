import { Pressable, StyleSheet, type ViewProps } from "react-native";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "./text";

type Props = ViewProps & {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: "primary" | "secondary";
};

export function Button({ label, onPress, disabled, variant = "primary" }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.base,
        variant === "primary" ? styles.primary : styles.secondary,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <AppText variant="title" style={variant === "primary" ? styles.primaryLabel : styles.secondaryLabel}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  primary: { backgroundColor: colors.forest },
  secondary: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.forest },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
  primaryLabel: { color: colors.ivory },
  secondaryLabel: { color: colors.forest },
});
