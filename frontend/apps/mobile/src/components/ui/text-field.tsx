import { forwardRef, useState, type ComponentRef, type ReactNode } from "react";
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { colors, radius, spacing } from "../../theme";
import { AppText, useTextScale } from "./text";

type Props = TextInputProps & {
  label: string;
  hint?: string;
  error?: string | null;
  trailing?: ReactNode;
};

/** Labelled input with focus ring, hint and inline error. */
export const TextField = forwardRef<ComponentRef<typeof TextInput>, Props>(function TextField({ label, hint, error, trailing, style, multiline, ...rest }, ref) {
  const [focused, setFocused] = useState(false);
  const scale = useTextScale();
  // Password fields (hidden or shown with the eye button): the keyboard must never
  // capitalise or "correct" what is typed, or the password saved and the one typed
  // at sign-in stop matching. Callers can still override these explicitly.
  const passwordField = rest.secureTextEntry !== undefined || /password/i.test(`${rest.autoComplete ?? ""} ${rest.textContentType ?? ""}`);
  const passwordDefaults: Partial<TextInputProps> = passwordField ? { autoCapitalize: "none", autoCorrect: false, spellCheck: false } : {};
  return (
    <View style={styles.wrap}>
      <AppText variant="small" style={styles.label}>
        {label}
      </AppText>
      <View style={[styles.field, multiline && styles.multiline, focused && styles.focused, error ? styles.invalid : null]}>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          placeholderTextColor={colors.silver}
          style={[styles.input, { fontSize: Math.round(16 * scale) }, multiline && styles.inputMultiline, style]}
          maxFontSizeMultiplier={Math.max(1, 2 / scale)}
          multiline={multiline}
          {...passwordDefaults}
          onFocus={(event) => {
            setFocused(true);
            rest.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            rest.onBlur?.(event);
          }}
          {...rest}
        />
        {trailing}
      </View>
      {error ? (
        <AppText variant="caption" tone="danger" role="alert">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption">{hint}</AppText>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { color: colors.inkSoft, fontWeight: "700" },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 50,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  multiline: { alignItems: "flex-start", paddingVertical: spacing.sm },
  focused: { borderColor: colors.cobalt },
  invalid: { borderColor: colors.danger },
  input: { flex: 1, color: colors.ink, fontSize: 16, paddingVertical: spacing.sm },
  inputMultiline: { minHeight: 120, textAlignVertical: "top" },
});
