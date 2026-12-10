/**
 * Listing photo gallery: a swipeable carousel with a "1/6" counter and a
 * thumbnail strip; tapping a photo opens it full screen, where it can be
 * pinched and double-tapped to zoom, swiped to the next one, and reported.
 * Works in portrait and landscape (sizes follow the window, never cached).
 */
import { useSectionSwipeGuard, useSectionSwipeLock } from "../gestures/store";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Modal, Pressable, StatusBar, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useContentWidth } from "../../lib/content-frame";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { Sheet } from "../../components/ui/sheet";
import { TextField } from "../../components/ui/text-field";
import { showToast } from "../../components/ui/dialog";
import { errorMessage } from "../../lib/errors";
import { haptic } from "../../lib/haptics";
import { reportPhoto } from "./api";

export type GalleryPhoto = { id: string | null; url: string; thumb?: string; alt: string };

const REASONS = [
  { id: "wrong_business", label: "Not this business" },
  { id: "offensive", label: "Offensive or unsafe" },
  { id: "copyright", label: "Someone else's photo" },
  { id: "misleading", label: "Misleading" },
  { id: "other", label: "Something else" },
] as const;

export function PhotoCarousel({ photos, height = 230, canReport = true }: { photos: GalleryPhoto[]; height?: number; canReport?: boolean }) {
  const windowWidth = useContentWidth();
  const [width, setWidth] = useState(windowWidth - spacing.lg * 2);
  const [index, setIndex] = useState(0);
  const [viewer, setViewer] = useState<number | null>(null);
  const list = useRef<FlatList<GalleryPhoto>>(null);
  // The photo strip owns its swipes (never changes section or triggers back).
  const guard = useSectionSwipeGuard();

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / Math.max(1, width));
    setIndex((current) => (current === next ? current : Math.max(0, Math.min(photos.length - 1, next))));
  }, [photos.length, width]);

  const jump = (to: number) => {
    setIndex(to);
    list.current?.scrollToIndex({ index: to, animated: true });
  };

  // Keep the visible photo after a rotation changes the width.
  useEffect(() => {
    list.current?.scrollToOffset({ offset: index * width, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width]);

  if (!photos.length) return null;
  return (
    <View style={styles.wrap} onLayout={(event) => setWidth(Math.max(1, Math.round(event.nativeEvent.layout.width)))}>
      <View style={[styles.stage, { height }]}>
        <FlatList
          ref={list}
          data={photos}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          {...guard}
          keyExtractor={(photo, i) => `${photo.id ?? photo.url}-${i}`}
          onScroll={onScroll}
          scrollEventThrottle={32}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          renderItem={({ item, index: i }) => (
            <Pressable onPress={() => setViewer(i)} accessibilityRole="imagebutton" accessibilityLabel={`${item.alt}. Photo ${i + 1} of ${photos.length}. Opens full screen`}>
              <Image source={{ uri: item.thumb ?? item.url }} style={{ width, height }} contentFit="cover" cachePolicy="memory-disk" transition={150} />
            </Pressable>
          )}
        />
        <View style={styles.counter} pointerEvents="none">
          <Ionicons name="images-outline" size={13} color={colors.white} />
          <AppText variant="caption" style={styles.counterText}>{`${index + 1}/${photos.length}`}</AppText>
        </View>
        <Pressable onPress={() => setViewer(index)} accessibilityRole="button" accessibilityLabel="Open full screen" style={styles.expand} hitSlop={8}>
          <Ionicons name="expand-outline" size={18} color={colors.white} />
        </Pressable>
      </View>
      {photos.length > 1 ? (
        <FlatList
          data={photos}
          horizontal
          showsHorizontalScrollIndicator={false}
          {...guard}
          keyExtractor={(photo, i) => `thumb-${photo.id ?? photo.url}-${i}`}
          contentContainerStyle={styles.thumbs}
          renderItem={({ item, index: i }) => (
            <Pressable onPress={() => jump(i)} accessibilityRole="button" accessibilityLabel={`Show photo ${i + 1}`} accessibilityState={{ selected: i === index }} style={[styles.thumb, i === index && styles.thumbActive]}>
              <Image source={{ uri: item.thumb ?? item.url }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
            </Pressable>
          )}
        />
      ) : null}
      <PhotoViewer photos={photos} start={viewer} onClose={(last) => { setViewer(null); if (typeof last === "number" && last !== index) jump(last); }} canReport={canReport} />
    </View>
  );
}

/** Full-screen viewer. `start` null = closed. */
export function PhotoViewer({ photos, start, onClose, canReport = true }: { photos: GalleryPhoto[]; start: number | null; onClose: (last?: number) => void; canReport?: boolean }) {
  useSectionSwipeLock("viewer", start !== null);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(start ?? 0);
  const [zoomed, setZoomed] = useState(false);
  const [report, setReport] = useState<GalleryPhoto | null>(null);
  const list = useRef<FlatList<GalleryPhoto>>(null);

  useEffect(() => {
    if (start !== null) setIndex(start);
  }, [start]);
  useEffect(() => {
    if (start !== null) requestAnimationFrame(() => list.current?.scrollToOffset({ offset: index * width, animated: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, start]);

  const current = photos[index];
  return (
    <Modal visible={start !== null} animationType="fade" onRequestClose={() => onClose(index)} supportedOrientations={["portrait", "landscape", "landscape-left", "landscape-right"]} statusBarTranslucent>
      <GestureHandlerRootView style={styles.viewer}>
        <StatusBar hidden />
        <FlatList
          ref={list}
          data={photos}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed}
          initialScrollIndex={start ?? 0}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(photo, i) => `full-${photo.id ?? photo.url}-${i}`}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={(event) => setIndex(Math.max(0, Math.min(photos.length - 1, Math.round(event.nativeEvent.contentOffset.x / Math.max(1, width)))))}
          renderItem={({ item }) => <ZoomableImage uri={item.url} alt={item.alt} width={width} height={height} onZoomChange={setZoomed} />}
        />
        <View style={[styles.viewerBar, { paddingTop: insets.top + spacing.sm, paddingLeft: insets.left + spacing.md, paddingRight: insets.right + spacing.md }]}>
          <Pressable onPress={() => onClose(index)} accessibilityRole="button" accessibilityLabel="Close photo" style={styles.viewerButton} hitSlop={8}>
            <Ionicons name="close" size={24} color={colors.white} />
          </Pressable>
          <AppText variant="subtitle" style={styles.counterText}>{`${index + 1}/${photos.length}`}</AppText>
          {canReport && current?.id ? (
            <Pressable onPress={() => setReport(current)} accessibilityRole="button" accessibilityLabel="Report this photo" style={styles.viewerButton} hitSlop={8}>
              <Ionicons name="flag-outline" size={20} color={colors.white} />
            </Pressable>
          ) : <View style={styles.viewerButton} />}
        </View>
        {current?.alt ? (
          <View style={[styles.caption, { paddingBottom: insets.bottom + spacing.md }]} pointerEvents="none">
            <AppText variant="small" style={styles.counterText} numberOfLines={2}>{current.alt}</AppText>
            <AppText variant="caption" style={styles.hint}>Pinch or double-tap to zoom</AppText>
          </View>
        ) : null}
        <ReportSheet photo={report} onClose={() => setReport(null)} />
      </GestureHandlerRootView>
    </Modal>
  );
}

function ZoomableImage({ uri, alt, width, height, onZoomChange: report }: { uri: string; alt: string; width: number; height: number; onZoomChange: (zoomed: boolean) => void }) {
  const [isZoomed, setIsZoomed] = useState(false);
  const onZoomChange = (value: boolean) => {
    setIsZoomed(value);
    report(value);
  };
  const scale = useSharedValue(1);
  const saved = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);

  const reset = () => {
    "worklet";
    scale.value = withTiming(1);
    saved.value = 1;
    x.value = withTiming(0);
    y.value = withTiming(0);
    savedX.value = 0;
    savedY.value = 0;
  };

  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onUpdate((event) => {
      scale.value = Math.max(1, Math.min(5, saved.value * event.scale));
    })
    .onEnd(() => {
      saved.value = scale.value;
      if (scale.value <= 1.02) reset();
      onZoomChange(scale.value > 1.02);
    });
  const pan = Gesture.Pan()
    .runOnJS(true)
    .minPointers(1)
    .averageTouches(true)
    .onUpdate((event) => {
      if (saved.value <= 1) return;
      const maxX = (width * (scale.value - 1)) / 2;
      const maxY = (height * (scale.value - 1)) / 2;
      x.value = Math.max(-maxX, Math.min(maxX, savedX.value + event.translationX));
      y.value = Math.max(-maxY, Math.min(maxY, savedY.value + event.translationY));
    })
    .onEnd(() => {
      savedX.value = x.value;
      savedY.value = y.value;
    });
  const doubleTap = Gesture.Tap()
    .runOnJS(true)
    .numberOfTaps(2)
    .onEnd(() => {
      if (saved.value > 1) {
        reset();
        onZoomChange(false);
      } else {
        scale.value = withTiming(2.5);
        saved.value = 2.5;
        onZoomChange(true);
      }
    });
  // Panning only claims the touch while zoomed, so the list can still swipe.
  const gesture = Gesture.Simultaneous(pinch, Gesture.Exclusive(doubleTap, pan.enabled(isZoomed)));
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }] }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[{ width, height }, styles.center, style]}>
        <Image source={{ uri }} style={{ width, height }} contentFit="contain" cachePolicy="memory-disk" accessibilityLabel={alt} />
      </Animated.View>
    </GestureDetector>
  );
}

function ReportSheet({ photo, onClose }: { photo: GalleryPhoto | null; onClose: () => void }) {
  const [reason, setReason] = useState<string>("wrong_business");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!photo?.id || busy) return;
    setBusy(true);
    try {
      await reportPhoto(photo.id, reason, details);
      haptic.success();
      showToast("Thanks — the team will check this photo.", { icon: "flag-outline" });
      setDetails("");
      onClose();
    } catch (cause) {
      haptic.error();
      showToast(errorMessage(cause), { icon: "alert-circle-outline" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={Boolean(photo)} onClose={onClose} title="Report this photo" subtitle="The EPE LAWA team reviews every report." scroll footer={<Button label="Send report" icon="flag" loading={busy} disabled={busy} onPress={() => void send()} fullWidth />}>
      <View style={styles.reasons}>
        {REASONS.map((entry) => (
          <Pressable key={entry.id} onPress={() => setReason(entry.id)} accessibilityRole="radio" accessibilityState={{ selected: reason === entry.id }} style={[styles.reason, reason === entry.id && styles.reasonActive]}>
            <Ionicons name={reason === entry.id ? "radio-button-on" : "radio-button-off"} size={18} color={reason === entry.id ? colors.royalSteel : colors.silver} />
            <AppText variant="body">{entry.label}</AppText>
          </Pressable>
        ))}
      </View>
      <TextField label="Details (optional)" value={details} onChangeText={(value) => setDetails(value.slice(0, 500))} multiline />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  stage: { borderRadius: radius.lg, overflow: "hidden", backgroundColor: colors.mist },
  counter: { position: "absolute", right: spacing.sm, bottom: spacing.sm, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: colors.scrim, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  counterText: { color: colors.white, fontWeight: "700" },
  expand: { position: "absolute", right: spacing.sm, top: spacing.sm, width: 36, height: 36, borderRadius: 18, backgroundColor: colors.scrim, alignItems: "center", justifyContent: "center" },
  thumbs: { gap: spacing.xs },
  thumb: { width: 56, height: 56, borderRadius: radius.sm, overflow: "hidden", borderWidth: 2, borderColor: "transparent", backgroundColor: colors.mist },
  thumbActive: { borderColor: colors.royalSteel },
  viewer: { flex: 1, backgroundColor: "#000000" },
  viewerBar: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: spacing.sm, backgroundColor: "rgba(0,0,0,0.35)" },
  viewerButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  caption: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, backgroundColor: "rgba(0,0,0,0.35)", gap: 2 },
  hint: { color: "rgba(255,255,255,0.7)" },
  center: { alignItems: "center", justifyContent: "center" },
  reasons: { gap: spacing.xs },
  reason: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: radius.md },
  reasonActive: { backgroundColor: colors.mist },
});
