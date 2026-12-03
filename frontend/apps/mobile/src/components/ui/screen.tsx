import { StyleSheet, View, type ViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "../../theme";

type Props = ViewProps & {
  /** Pad for the status bar. Tab screens (no native header) need it; stack screens with a header do not. */
  topInset?: boolean;
  /** Pad for the gesture/navigation bar (screens without a tab bar, e.g. composers). */
  bottomInset?: boolean;
  /** Horizontal page gutter (default on). Lists usually pad their own content instead. */
  padded?: boolean;
};

/** Cloud screen surface; the base of every screen. */
export function Screen({ children, style, topInset = false, bottomInset = false, padded = true, ...rest }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.screen,
        padded && styles.padded,
        { paddingTop: topInset ? insets.top : 0, paddingBottom: bottomInset ? insets.bottom : 0 },
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  padded: { paddingHorizontal: spacing.lg },
});
