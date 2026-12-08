import { useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../ui/text";

/**
 * Six boxes over one real (invisible) input, so paste, SMS/email autofill
 * ("one-time-code") and screen readers all work like a normal field.
 */
export function CodeInput({ value, onChange, onComplete, error, label = "6-digit code" }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; error?: string | null; label?: string }) {
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const digits = value.split("");
  return (
    <View style={styles.wrap}>
      <AppText variant="small" style={styles.label}>
        {label}
      </AppText>
      <Pressable onPress={() => ref.current?.focus()} style={styles.row} accessible={false}>
        {Array.from({ length: 6 }, (_, i) => {
          const active = focused && (i === digits.length || (i === 5 && digits.length === 6));
          return (
            <View key={i} style={[styles.box, digits[i] ? styles.filled : null, active && styles.active, error ? styles.invalid : null]}>
              <AppText variant="headline" style={styles.digit}>
                {digits[i] ?? ""}
              </AppText>
            </View>
          );
        })}
      </Pressable>
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(text) => {
          const next = text.replace(/\D/g, "").slice(0, 6);
          onChange(next);
          if (next.length === 6) onComplete?.(next);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={6}
        accessibilityLabel={label}
        style={styles.hidden}
        caretHidden
      />
      {error ? (
        <AppText variant="caption" tone="danger" role="alert">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { color: colors.inkSoft, fontWeight: "700" },
  row: { flexDirection: "row", justifyContent: "space-between", gap: spacing.xs },
  box: { flex: 1, maxWidth: 52, aspectRatio: 0.86, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.hairline, backgroundColor: colors.cloud, alignItems: "center", justifyContent: "center" },
  filled: { backgroundColor: colors.surface, borderColor: colors.silver },
  active: { borderColor: colors.cobalt, backgroundColor: colors.surface },
  invalid: { borderColor: colors.danger },
  digit: { color: colors.ink },
  hidden: { position: "absolute", opacity: 0, height: 1, width: 1 },
});
