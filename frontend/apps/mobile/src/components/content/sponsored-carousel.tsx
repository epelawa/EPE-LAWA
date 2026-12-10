/**
 * "Sponsored" — a small banner carousel of the businesses the Ads desk chose,
 * in the desk's order (business_ad_carousel, the same list the website's
 * sponsor banners use).
 *
 * - Compact: one 96-point card at a time, the next card peeking in so it reads as swipeable.
 * - Moves on by itself every 5 seconds; stops for a while once the person swipes,
 *   and never moves when the phone asks for reduced motion.
 * - Clearly labelled "Sponsored" (on the card and for screen readers).
 * - Renders nothing when there are no sponsors or the list cannot load.
 */
import { railTouch } from "../../features/gestures/store";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, FlatList, Pressable, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useContentWidth } from "../../lib/content-frame";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../ui/text";
import { Avatar } from "../ui/avatar";
import { fetchSponsoredBusinesses, type SponsoredBusiness } from "../../features/discover/queries";
import { SPONSORED_QUERY_KEY, useAdsLive } from "../../features/discover/ads-live";
import { publicMediaUrl } from "../../lib/media";
import { haptic } from "../../lib/haptics";

const CARD_HEIGHT = 96;
const GAP = spacing.sm;
const PEEK = 28;
const AUTO_MS = 5000;
const PAUSE_AFTER_TOUCH_MS = 12000;

function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (alive) setReduce(value); }).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => { alive = false; sub.remove(); };
  }, []);
  return reduce;
}

const SponsorCard = memo(function SponsorCard({ item, width, index, total }: { item: SponsoredBusiness; width: number; index: number; total: number }) {
  const meta = [item.category, item.area].filter(Boolean).join(" · ");
  return (
    <Pressable
      onPress={() => { haptic.select(); router.push(`/business/${encodeURIComponent(item.slug)}`); }}
      accessibilityRole="link"
      accessibilityLabel={`Sponsored: ${item.name}${meta ? `, ${meta}` : ""}. ${index + 1} of ${total}.`}
      accessibilityHint="Opens the business profile"
      style={({ pressed }) => [{ width }, pressed && styles.pressed]}
    >
      <LinearGradient colors={[colors.navy, colors.royalSteel]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        <View style={styles.glow} pointerEvents="none" />
        <View style={styles.logoWrap}>
          <Avatar name={item.name} uri={publicMediaUrl(item.logoKey)} size={56} square />
        </View>
        <View style={styles.copy}>
          <View style={styles.labelRow}>
            <View style={styles.label}>
              <Ionicons name="megaphone-outline" size={10} color={colors.midnight} />
              <AppText variant="caption" style={styles.labelText}>SPONSORED</AppText>
            </View>
            {meta ? <AppText variant="caption" numberOfLines={1} style={styles.meta}>{meta}</AppText> : null}
          </View>
          <AppText variant="subtitle" numberOfLines={1} style={styles.name}>{item.name}</AppText>
          {item.description ? <AppText variant="caption" numberOfLines={1} style={styles.description}>{item.description}</AppText> : null}
        </View>
        <View style={styles.go}>
          <Ionicons name="arrow-forward" size={16} color={colors.heading} />
        </View>
      </LinearGradient>
    </Pressable>
  );
});

export function SponsoredCarousel({ excludeId, inset = spacing.lg, title = "Sponsored" }: { excludeId?: string; inset?: number; title?: string | null }) {
  const screen = useContentWidth();
  const reduceMotion = useReducedMotion();
  useAdsLive();
  const sponsors = useQuery({ queryKey: SPONSORED_QUERY_KEY, queryFn: () => fetchSponsoredBusinesses(12), staleTime: 10 * 60_000, retry: 1 });
  const items = useMemo(() => (sponsors.data ?? []).filter((item) => item.businessId !== excludeId), [sponsors.data, excludeId]);
  const single = items.length === 1;
  const cardWidth = Math.max(220, screen - inset * 2 - (single ? 0 : PEEK));
  const interval = cardWidth + GAP;
  const list = useRef<FlatList<SponsoredBusiness>>(null);
  const [index, setIndex] = useState(0);
  const pausedUntil = useRef(0);

  useEffect(() => { if (index >= items.length) setIndex(0); }, [items.length, index]);

  useEffect(() => {
    if (reduceMotion || items.length < 2) return undefined;
    const timer = setInterval(() => {
      if (Date.now() < pausedUntil.current) return;
      setIndex((current) => {
        const next = (current + 1) % items.length;
        list.current?.scrollToOffset({ offset: next * interval, animated: true });
        return next;
      });
    }, AUTO_MS);
    return () => clearInterval(timer);
  }, [reduceMotion, items.length, interval]);

  const onSettle = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / interval);
    setIndex(Math.max(0, Math.min(items.length - 1, next)));
  }, [interval, items.length]);

  if (!items.length) return null;

  return (
    <View style={styles.wrap} accessibilityLabel="Sponsored businesses">
      {title ? (
        <View style={[styles.head, { paddingHorizontal: inset }]}>
          <AppText variant="label" tone="accent">{title}</AppText>
          {items.length > 1 ? (
            <View style={styles.dots} importantForAccessibility="no-hide-descendants">
              {items.map((item, dot) => <View key={item.businessId} style={[styles.dot, dot === index && styles.dotOn]} />)}
            </View>
          ) : null}
        </View>
      ) : null}
      <FlatList
        ref={list}
        data={items}
        keyExtractor={(item) => item.businessId}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={interval}
        snapToAlignment="start"
        decelerationRate="fast"
        disableIntervalMomentum
        contentContainerStyle={{ paddingHorizontal: inset, gap: GAP }}
        getItemLayout={(_, position) => ({ length: interval, offset: interval * position, index: position })}
        // The carousel owns its swipes: the section pager stays put while a finger is on it.
        onTouchStart={() => railTouch(true)}
        onTouchEnd={() => railTouch(false)}
        onTouchCancel={() => railTouch(false)}
        onScrollBeginDrag={() => { railTouch(true); pausedUntil.current = Date.now() + PAUSE_AFTER_TOUCH_MS; }}
        onMomentumScrollEnd={(event) => { railTouch(false); onSettle(event); }}
        renderItem={({ item, index: position }) => <SponsorCard item={item} width={cardWidth} index={position} total={items.length} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dots: { flexDirection: "row", gap: 5, alignItems: "center" },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.silver },
  dotOn: { width: 16, backgroundColor: colors.badgeFill },
  card: {
    height: CARD_HEIGHT,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    overflow: "hidden",
  },
  glow: { position: "absolute", right: -40, top: -50, width: 160, height: 160, borderRadius: 80, backgroundColor: "rgba(167, 197, 245, 0.18)" },
  logoWrap: { padding: 3, borderRadius: 18, backgroundColor: colors.surface },
  copy: { flex: 1, gap: 2 },
  labelRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  label: { flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: colors.focus, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 },
  labelText: { color: colors.midnight, fontWeight: "800", fontSize: 9, letterSpacing: 0.6 },
  meta: { color: colors.iceBlue, flexShrink: 1 },
  name: { color: colors.white },
  description: { color: "rgba(255, 255, 255, 0.78)" },
  go: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
});
