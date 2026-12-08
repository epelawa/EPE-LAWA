/**
 * Branded dialogs and toasts — the app never shows the plain system Alert.
 *
 *   await showDialog({ title, message, actions })  → id of the pressed action (or null)
 *   await confirmDialog({ title, confirmLabel })   → true / false
 *   showToast("Saved")                             → small glass pill, auto-hides
 *
 * <DialogHost /> is mounted once in the root layout; calls made before it
 * mounts are queued. Dialogs fade + scale in over a frosted backdrop with the
 * same rounded corners as the sheets, and buttons give haptic feedback.
 */
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { Animated, Modal, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { BlurView } from "expo-blur";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, shadow, spacing } from "../../theme";
import { animateIn, animateOut, slideFrom } from "../../lib/motion";
import { onCloseAllOverlays } from "../../lib/overlays";
import { haptic } from "../../lib/haptics";
import { NARROW_PHONE } from "./button";
import { AppText } from "./text";

type IconName = keyof typeof Ionicons.glyphMap;
type Tone = "default" | "danger" | "success";

export type DialogAction = { id: string; label: string; style?: "default" | "cancel" | "destructive" };

type DialogRequest = {
  key: number;
  title: string;
  message?: string;
  icon?: IconName;
  tone: Tone;
  actions: DialogAction[];
  resolve: (id: string | null) => void;
};

type Toast = { key: number; message: string; icon?: IconName; durationMs: number };

type Listener = () => void;
const queue: DialogRequest[] = [];
let toast: Toast | null = null;
let counter = 0;
const listeners = new Set<Listener>();
const notify = () => listeners.forEach((listener) => listener());

// Sign-in finished (or anything else that closes every popup): open and queued dialogs answer "cancel".
onCloseAllOverlays(() => {
  if (!queue.length) return;
  for (const request of queue.splice(0)) request.resolve(null);
  notify();
});

export function showDialog(options: { title: string; message?: string; icon?: IconName; tone?: Tone; actions?: DialogAction[] }): Promise<string | null> {
  return new Promise((resolve) => {
    queue.push({
      key: ++counter,
      title: options.title,
      message: options.message,
      icon: options.icon,
      tone: options.tone ?? "default",
      actions: options.actions?.length ? options.actions : [{ id: "ok", label: "OK" }],
      resolve,
    });
    notify();
  });
}

export async function confirmDialog(options: { title: string; message?: string; confirmLabel: string; cancelLabel?: string; destructive?: boolean; icon?: IconName }): Promise<boolean> {
  const id = await showDialog({
    title: options.title,
    message: options.message,
    icon: options.icon ?? (options.destructive ? "alert-circle" : "help-circle"),
    tone: options.destructive ? "danger" : "default",
    actions: [
      { id: "cancel", label: options.cancelLabel ?? "Cancel", style: "cancel" },
      { id: "confirm", label: options.confirmLabel, style: options.destructive ? "destructive" : "default" },
    ],
  });
  return id === "confirm";
}

export function showToast(message: string, options: { icon?: IconName; durationMs?: number } = {}): void {
  toast = { key: ++counter, message, icon: options.icon, durationMs: options.durationMs ?? 2200 };
  notify();
}

function useStore() {
  const [, force] = useState(0);
  useEffect(() => {
    const listener = () => force((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return { current: queue[0] ?? null, toast };
}

const toneColor: Record<Tone, { fg: string; bg: string }> = {
  default: { fg: colors.royalSteel, bg: colors.mist },
  danger: { fg: colors.danger, bg: colors.dangerSoft },
  success: { fg: colors.success, bg: colors.successSoft },
};

function DialogCard({ request }: { request: DialogRequest }) {
  const { width } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    animateIn(progress).start();
  }, [progress]);

  // A second tap while closing must not close the next dialog in the queue as well.
  const closing = useRef(false);
  const finish = (id: string | null) => {
    if (closing.current) return;
    closing.current = true;
    animateOut(progress).start(() => {
      queue.shift();
      request.resolve(id);
      notify();
    });
  };
  const cancelId = request.actions.find((action) => action.style === "cancel")?.id ?? null;
  const palette = toneColor[request.tone];
  // Narrow phones: long labels never squeeze into two half-width pills; they stack instead.
  const narrow = width < NARROW_PHONE;
  const stacked = request.actions.length > 2 || (narrow && request.actions.some((action) => action.label.length > 9));

  return (
    <Modal visible transparent statusBarTranslucent animationType="none" onRequestClose={() => finish(cancelId)}>
      {/* Android gives a Modal its own window: keep the status bar visible and light there too. */}
      <StatusBar style="light" hidden={false} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
        <BlurView intensity={24} tint="dark" blurMethod="dimezisBlurViewSdk31Plus" style={StyleSheet.absoluteFill} />
        <Pressable style={[StyleSheet.absoluteFill, styles.tint]} onPress={() => finish(cancelId)} accessibilityLabel="Close" />
      </Animated.View>
      <View style={[styles.center, narrow && styles.centerNarrow]} pointerEvents="box-none">
        <Animated.View
          accessibilityViewIsModal
          accessibilityRole="alert"
          style={[styles.card, narrow && styles.cardNarrow, { opacity: progress, transform: [{ translateY: slideFrom(progress) }] }]}
        >
          {request.icon ? (
            <View style={[styles.iconWrap, { backgroundColor: palette.bg }]}>
              <Ionicons name={request.icon} size={26} color={palette.fg} />
            </View>
          ) : null}
          <AppText variant="title" style={styles.center_text}>
            {request.title}
          </AppText>
          {request.message ? (
            <AppText variant="body" tone="soft" style={styles.center_text}>
              {request.message}
            </AppText>
          ) : null}
          <View style={[styles.actions, stacked && styles.actionsStacked]}>
            {request.actions.map((action) => {
              const primary = action.style !== "cancel";
              const destructive = action.style === "destructive";
              return (
                <Pressable
                  key={action.id}
                  onPress={() => {
                    if (destructive) haptic.warning();
                    else haptic.tap();
                    finish(action.id);
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.action,
                    !stacked && styles.actionFlex,
                    primary ? { backgroundColor: destructive ? colors.dangerFill : colors.navy } : styles.actionCancel,
                    pressed && styles.pressed,
                  ]}
                >
                  <AppText variant="subtitle" style={{ color: primary ? colors.white : colors.navy }}>
                    {action.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function ToastPill({ item }: { item: Toast }) {
  const insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    animateIn(progress).start();
    const timer = setTimeout(() => {
      animateOut(progress).start(() => {
        if (toast?.key === item.key) {
          toast = null;
          notify();
        }
      });
    }, item.durationMs);
    return () => clearTimeout(timer);
  }, [item, progress]);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[
        styles.toast,
        { bottom: insets.bottom + 92, opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] },
      ]}
    >
      <BlurView intensity={40} tint="dark" blurMethod="dimezisBlurViewSdk31Plus" style={StyleSheet.absoluteFill} />
      {item.icon ? <Ionicons name={item.icon} size={18} color={colors.white} /> : null}
      <AppText variant="small" tone="inverse">
        {item.message}
      </AppText>
    </Animated.View>
  );
}

export function DialogHost() {
  const { current, toast: activeToast } = useStore();
  return (
    <>
      {current ? <DialogCard key={current.key} request={current} /> : null}
      {activeToast ? <ToastPill key={activeToast.key} item={activeToast} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  tint: { backgroundColor: "rgba(10, 16, 35, 0.36)" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },
  card: {
    width: "100%",
    maxWidth: 380,
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.sheet,
    padding: spacing.xl,
    ...shadow.raised,
  },
  centerNarrow: { padding: spacing.lg },
  cardNarrow: { padding: spacing.lg },
  center_text: { textAlign: "center" },
  iconWrap: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", marginBottom: spacing.xs },
  actions: { flexDirection: "row", gap: spacing.sm, alignSelf: "stretch", marginTop: spacing.md },
  actionsStacked: { flexDirection: "column-reverse" },
  action: { minHeight: 48, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg },
  actionFlex: { flex: 1 },
  actionCancel: { backgroundColor: colors.mist },
  pressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  toast: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    overflow: "hidden",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: "rgba(10, 16, 35, 0.72)",
    maxWidth: "88%",
  },
});
