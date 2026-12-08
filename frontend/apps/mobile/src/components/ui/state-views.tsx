import { useEffect, useRef, type ReactNode } from "react";
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppError, errorCopy } from "../../lib/errors";
import { AppText } from "./text";
import { Button } from "./button";

/** Shimmering placeholder block. */
export function Skeleton({ height = 16, width = "100%", round = radius.sm, style }: { height?: number; width?: number | `${number}%`; round?: number; style?: StyleProp<ViewStyle> }) {
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <Animated.View style={[{ height, width, borderRadius: round, backgroundColor: colors.mist, opacity: pulse }, style]} />;
}

/** Card-shaped skeleton used while a list loads. */
export function SkeletonRow({ height = 96 }: { height?: number }) {
  return (
    <View style={[styles.skeletonCard, { minHeight: height }]} accessibilityLabel="Loading" accessibilityRole="progressbar">
      <Skeleton height={Math.max(48, height - 32)} width={Math.max(48, height - 32)} round={radius.md} />
      <View style={styles.skeletonLines}>
        <Skeleton height={12} width="40%" />
        <Skeleton height={16} width="92%" />
        <Skeleton height={16} width="70%" />
      </View>
    </View>
  );
}

export function EmptyState({
  title,
  note,
  icon = "sparkles-outline",
  actionLabel,
  onAction,
}: {
  title: string;
  note?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.wrap}>
      <View style={styles.iconWrap}>
        <Ionicons name={icon} size={26} color={colors.royalSteel} />
      </View>
      <AppText variant="title" style={styles.center}>
        {title}
      </AppText>
      {note ? (
        <AppText variant="small" tone="muted" style={styles.center}>
          {note}
        </AppText>
      ) : null}
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} variant="secondary" size="sm" style={styles.action} /> : null}
    </View>
  );
}

/**
 * Error state that explains *why* (offline, slow, maintenance, permission…)
 * from the typed error, with a retry when one could help.
 */
export function ErrorState({ error, title, note, onRetry, retryLabel = "Try again" }: { error?: unknown; title?: string; note?: string; onRetry?: () => void; retryLabel?: string }) {
  const copy = errorCopy(error ?? new AppError("unknown", "view"));
  return (
    <View style={styles.wrap} accessibilityRole="alert">
      <View style={[styles.iconWrap, styles.iconError]}>
        <Ionicons name={copy.icon} size={26} color={colors.danger} />
      </View>
      <AppText variant="title" style={styles.center}>
        {title ?? copy.title}
      </AppText>
      <AppText variant="small" tone="muted" style={styles.center}>
        {note ?? copy.note}
      </AppText>
      {onRetry ? <Button label={retryLabel} icon="refresh" onPress={onRetry} variant="secondary" size="sm" style={styles.action} /> : null}
    </View>
  );
}

type QueryLike<T> = {
  data: T | undefined;
  error: unknown;
  isError: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
  refetch: () => unknown;
};

/**
 * Renders one query honestly: cached data first (even while refreshing),
 * then error, then "waiting for a connection", then the skeleton.
 */
export function QueryState<T>({
  query,
  skeleton,
  isEmpty,
  empty,
  children,
}: {
  query: QueryLike<T>;
  skeleton?: ReactNode;
  isEmpty?: (data: T) => boolean;
  empty: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) {
    return <>{isEmpty?.(query.data) ? empty : children(query.data)}</>;
  }
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (query.fetchStatus === "paused") return <ErrorState error={new AppError("offline", "query")} onRetry={() => void query.refetch()} />;
  return <>{skeleton ?? <SkeletonRow />}</>;
}

const styles = StyleSheet.create({
  skeletonCard: {
    flexDirection: "row",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
  },
  skeletonLines: { flex: 1, gap: spacing.sm, justifyContent: "center" },
  wrap: { alignItems: "center", paddingVertical: spacing.xxl, paddingHorizontal: spacing.xl, gap: spacing.sm },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.mist,
    marginBottom: spacing.xs,
  },
  iconError: { backgroundColor: colors.dangerSoft },
  center: { textAlign: "center" },
  action: { marginTop: spacing.sm },
});
