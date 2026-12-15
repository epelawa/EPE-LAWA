/**
 * Branded bottom sheet: a frosted-glass backdrop (expo-blur) with a soft navy
 * tint, a sheet that fades and slides up from the bottom with One UI / iOS style
 * 28 dp corners, a grab handle, and a swipe-down / tap-outside to dismiss.
 * Every picker in the app (search filters, share targets, map areas, reports)
 * uses it, so they all look and move the same way. The status bar stays
 * visible above it, and it lifts above the keyboard when a field is focused.
 *
 * Long content never pushes the actions off screen (T143): the body shrinks and
 * scrolls inside the sheet's height cap (pass `scroll` for plain content; lists
 * that bring their own ScrollView/FlatList just shrink), and `footer` holds the
 * buttons, pinned under the body where they are always visible — also on a
 * phone turned sideways. Forms with many fields use StepSheet (step-sheet.tsx).
 */
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Keyboard, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { BlurView } from "expo-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "./text";
import { animateIn, animateOut, EXIT_MS } from "../../lib/motion";
import { useCloseWithOverlays } from "../../lib/overlays";

export function Sheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  scroll = false,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  /** Actions pinned to the bottom of the sheet, always visible however long the body is. */
  footer?: ReactNode;
  /** Wrap the body in a ScrollView (for forms and text; lists with their own scroller leave this off). */
  scroll?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);
  const [keyboard, setKeyboard] = useState(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Closed together with every other popup (for example when sign-in finishes).
  useCloseWithOverlays(visible, onClose);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      drag.setValue(0);
      // Smooth, eased slide with a fade: no bounce or overshoot.
      animateIn(progress).start();
    } else if (mounted) {
      animateOut(progress).start(() => setMounted(false));
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lift the sheet above the keyboard when a field inside it is focused.
  useEffect(() => {
    if (!mounted) return;
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const show = Keyboard.addListener(showEvent, (event) => setKeyboard(event.endCoordinates.height));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboard(0));
    return () => {
      show.remove();
      hide.remove();
      setKeyboard(0);
    };
  }, [mounted]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderMove: (_, gesture) => drag.setValue(Math.max(0, gesture.dy)),
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dy > 90 || gesture.vy > 1.1) closeRef.current();
        else Animated.timing(drag, { toValue: 0, duration: EXIT_MS, useNativeDriver: true }).start();
      },
    }),
  ).current;

  if (!mounted) return null;
  const translateY = Animated.add(progress.interpolate({ inputRange: [0, 1], outputRange: [520, 0] }), drag);

  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={onClose}>
      {/* Android gives a Modal its own window: keep the status bar visible and light there too. */}
      <StatusBar style="light" hidden={false} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
        <BlurView intensity={28} tint="dark" blurMethod="dimezisBlurViewSdk31Plus" style={StyleSheet.absoluteFill} />
        <Pressable style={[StyleSheet.absoluteFill, styles.tint]} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      </Animated.View>
      {/* The status bar stays readable above the frosted backdrop. */}
      {insets.top > 0 ? <View pointerEvents="none" style={[styles.band, { height: insets.top }]} /> : null}
      <Animated.View
        style={[
          styles.sheet,
          { bottom: keyboard, paddingBottom: (keyboard ? spacing.md : Math.max(insets.bottom, spacing.lg)) + spacing.sm, transform: [{ translateY }] },
          // Keyboard up: the sheet fits in the space above it, so the field being typed in
          // (search boxes at the top of a list) never slides off the top of the screen.
          keyboard ? { maxHeight: Math.max(200, windowHeight - keyboard - insets.top - spacing.md) } : null,
        ]}
      >
        <View {...pan.panHandlers} style={styles.handleArea}>
          <View style={styles.handle} />
          {title ? (
            <View style={styles.head}>
              <AppText variant="title">{title}</AppText>
              {subtitle ? <AppText variant="caption">{subtitle}</AppText> : null}
            </View>
          ) : null}
        </View>
        {scroll ? (
          <ScrollView style={styles.body} contentContainerStyle={styles.scrollBody} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
            {children}
          </ScrollView>
        ) : (
          <View style={styles.body}>{children}</View>
        )}
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  tint: { backgroundColor: "rgba(10, 16, 35, 0.32)" },
  band: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: colors.midnight },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    maxHeight: "86%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: spacing.lg,
    shadowColor: colors.midnight,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
    elevation: 24,
  },
  handleArea: { paddingTop: spacing.sm, paddingBottom: spacing.md },
  handle: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: colors.hairline, marginBottom: spacing.md },
  head: { gap: 2, paddingHorizontal: spacing.xs },
  // The body gives way first, so the handle, title and footer always fit in the sheet.
  body: { flexShrink: 1, minHeight: 0 },
  scrollBody: { paddingBottom: spacing.sm },
  footer: { gap: spacing.sm, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline, backgroundColor: colors.surface },
});
