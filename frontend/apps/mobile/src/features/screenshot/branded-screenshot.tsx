/**
 * Take a screenshot anywhere in the app and EPE LAWA offers a branded version:
 * the screenshot framed on the brand gradient with the logo and the web address,
 * ready to save or share (WhatsApp status, Instagram, Facebook…).
 *
 * Detection: iOS always; Android 14+ through the system's screenshot callback
 * (no permission prompt). Older Android phones are not detected, because the
 * app never asks for access to your photos just for this.
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Animated, Easing, Image, Modal, Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ScreenCapture from "expo-screen-capture";
import * as Sharing from "expo-sharing";
import { captureRef, captureScreen } from "react-native-view-shot";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { showToast } from "../../components/ui/dialog";
import { colors, radius, shadow, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";
import { useReduceMotion } from "../../lib/motion";
import { usePrefs } from "../library/prefs";

const LOGO = require("../../../assets/brand-logo.png");
/** The offer slides away by itself after this long. */
const OFFER_MS = 7000;
/** The brand gradient behind the framed screenshot. */
const FRAME_GRADIENT = ["#0A1023", "#1B2C5C", "#2F4A8A"] as const;
const ACCENT = "#E8212A";

type Shot = { uri: string; width: number; height: number };

export function BrandedScreenshot() {
  const enabled = usePrefs((s) => s.brandedScreenshots && s.loaded);
  const reduce = useReduceMotion();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [shot, setShot] = useState<Shot | null>(null);
  const [offer, setOffer] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const slide = useRef(new Animated.Value(0)).current;
  const frame = useRef<ComponentRef<typeof View>>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const capturing = useRef(false);

  const hideOffer = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    Animated.timing(slide, { toValue: 0, duration: reduce ? 0 : 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => setOffer(false));
  }, [reduce, slide]);

  const onScreenshot = useCallback(async () => {
    // The branded frame itself is being captured: not a new screenshot.
    if (capturing.current || editing) return;
    try {
      // A fresh copy of what is on screen (the system screenshot isn't readable without photo access).
      const uri = await captureScreen({ format: "jpg", quality: 0.92, result: "tmpfile" });
      setShot({ uri, width: window.width, height: window.height });
      setOffer(true);
      slide.setValue(0);
      Animated.timing(slide, { toValue: 1, duration: reduce ? 0 : 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(hideOffer, OFFER_MS);
    } catch {
      // Nothing to offer (a secure screen, or the app is in the background).
    }
  }, [editing, hideOffer, reduce, slide, window.height, window.width]);

  useEffect(() => {
    if (!enabled) return;
    if (Platform.OS === "android" && Number(Platform.Version) < 34) return;
    let subscription: { remove: () => void } | null = null;
    try {
      subscription = ScreenCapture.addScreenshotListener(() => void onScreenshot());
    } catch {
      // Not available on this phone.
    }
    return () => subscription?.remove();
  }, [enabled, onScreenshot]);

  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

  const open = () => {
    haptic.tap();
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setOffer(false);
    setEditing(true);
  };

  const share = async () => {
    if (!frame.current) return;
    setBusy(true);
    capturing.current = true;
    try {
      const uri = await captureRef(frame as unknown as Parameters<typeof captureRef>[0], { format: "png", quality: 1, result: "tmpfile" });
      if (!(await Sharing.isAvailableAsync())) { showToast("Sharing isn't available on this phone."); return; }
      haptic.success();
      await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: "Save or share your screenshot", UTI: "public.png" });
      setEditing(false);
    } catch {
      showToast("That screenshot couldn't be made. Try again.");
    } finally {
      capturing.current = false;
      setBusy(false);
    }
  };

  if (!shot) return null;

  // The branded image: screenshot ratio kept, framed with room for the logo and the footer.
  const previewWidth = Math.min(window.width - spacing.xl * 2, 360);
  const shotWidth = previewWidth * 0.72;
  const shotHeight = shotWidth * (shot.height / shot.width);

  return (
    <>
      {offer ? (
        <Animated.View
          pointerEvents="box-none"
          style={[styles.offerWrap, { bottom: insets.bottom + 88, opacity: slide, transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : 40, 0] }) }] }]}
        >
          <View style={styles.offer} accessibilityLiveRegion="polite">
            <Image source={{ uri: shot.uri }} style={styles.thumb} resizeMode="cover" accessibilityIgnoresInvertColors />
            <View style={styles.flex}>
              <AppText variant="subtitle" numberOfLines={1}>Share a branded version?</AppText>
              <AppText variant="caption" numberOfLines={2}>Your screenshot, framed with the EPE LAWA look</AppText>
            </View>
            <Pressable onPress={open} style={({ pressed }) => [styles.offerButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Make a branded screenshot">
              <AppText variant="small" tone="inverse" style={styles.bold}>Make it</AppText>
            </Pressable>
            <Pressable onPress={hideOffer} hitSlop={10} accessibilityRole="button" accessibilityLabel="No thanks">
              <Ionicons name="close" size={20} color={colors.inkMuted} />
            </Pressable>
          </View>
        </Animated.View>
      ) : null}

      <Modal visible={editing} animationType={reduce ? "none" : "slide"} onRequestClose={() => setEditing(false)} statusBarTranslucent navigationBarTranslucent>
        <View style={[styles.editor, { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.lg }]}>
          <View style={styles.editorHead}>
            <Pressable onPress={() => setEditing(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={26} color={colors.white} />
            </Pressable>
            <AppText variant="subtitle" style={styles.editorTitle}>Branded screenshot</AppText>
            <View style={styles.headSpacer} />
          </View>

          <View style={styles.stage}>
            {/* Everything inside this view becomes the image. */}
            <View ref={frame} collapsable={false} style={[styles.frame, { width: previewWidth }]}>
              <LinearGradient colors={FRAME_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <View style={styles.glow} />
              <View style={styles.logoPill}>
                <Image source={LOGO} style={styles.logo} resizeMode="contain" accessibilityIgnoresInvertColors />
              </View>
              <View style={[styles.device, { width: shotWidth + 12, height: shotHeight + 12 }]}>
                <Image source={{ uri: shot.uri }} style={{ width: shotWidth, height: shotHeight, borderRadius: 18 }} resizeMode="cover" accessibilityLabel="Your screenshot" />
              </View>
              <View style={styles.footer}>
                <View style={styles.footerRule} />
                <AppText fixedSize style={styles.tagline}>The voice of Epe Division</AppText>
                <AppText fixedSize style={styles.site}>epelawa.com · Get the app</AppText>
              </View>
            </View>
          </View>

          <View style={styles.editorActions}>
            <Button label={busy ? "Preparing…" : "Save or share"} icon="share-outline" loading={busy} onPress={() => void share()} fullWidth />
            <AppText variant="caption" style={styles.editorNote}>Pick “Save image” or “Save to Photos” to keep it, or send it straight to WhatsApp.</AppText>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  pressed: { opacity: 0.8 },
  offerWrap: { position: "absolute", left: spacing.md, right: spacing.md, alignItems: "center" },
  offer: {
    width: "100%", maxWidth: 520, flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.sm,
    borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, ...shadow.raised,
  },
  thumb: { width: 40, height: 64, borderRadius: 8, backgroundColor: colors.mist },
  offerButton: { paddingHorizontal: spacing.md, minHeight: 36, borderRadius: radius.pill, backgroundColor: colors.royalSteel, alignItems: "center", justifyContent: "center" },
  editor: { flex: 1, backgroundColor: "#060A16", paddingHorizontal: spacing.lg },
  editorHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  editorTitle: { color: "#FFFFFF" },
  headSpacer: { width: 26 },
  stage: { flex: 1, alignItems: "center", justifyContent: "center" },
  frame: { alignItems: "center", paddingTop: 22, paddingBottom: 20, borderRadius: 28, overflow: "hidden" },
  glow: { position: "absolute", width: 320, height: 320, borderRadius: 160, top: -120, right: -140, backgroundColor: "rgba(255,255,255,0.08)" },
  logoPill: { backgroundColor: "#FFFFFF", borderRadius: 16, paddingHorizontal: 10, paddingVertical: 4, marginBottom: 16 },
  logo: { width: 112, height: 46 },
  device: { borderRadius: 24, backgroundColor: "#0B0F1C", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)" },
  footer: { alignItems: "center", marginTop: 16, gap: 2 },
  footerRule: { width: 28, height: 3, borderRadius: 2, backgroundColor: ACCENT, marginBottom: 6 },
  tagline: { color: "#FFFFFF", fontSize: 15, fontWeight: "800", letterSpacing: 0.3 },
  site: { color: "rgba(255,255,255,0.75)", fontSize: 11, fontWeight: "600", letterSpacing: 0.5 },
  editorActions: { gap: spacing.sm, width: "100%", maxWidth: 480, alignSelf: "center" },
  editorNote: { color: "rgba(255,255,255,0.7)", textAlign: "center" },
});
