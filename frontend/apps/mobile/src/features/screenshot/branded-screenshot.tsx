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
import { Animated, Easing, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import * as MediaLibrary from "expo-media-library";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ScreenCapture from "expo-screen-capture";
import * as Sharing from "expo-sharing";
import { File, Paths } from "expo-file-system";
import { captureRef, captureScreen, releaseCapture } from "react-native-view-shot";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { showToast } from "../../components/ui/dialog";
import { colors, radius, shadow, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";
import { useReduceMotion } from "../../lib/motion";
import { usePrefs } from "../library/prefs";
import { screenshotExportSize, screenshotFilename, screenshotSize } from "./export-core";

const LOGO = require("../../../assets/brand-logo.png");
/** The offer slides away by itself after this long. */
const OFFER_MS = 7000;
const ACCENT = "#E8212A";

/**
 * Fifteen looks for the branded frame. Legacy frame keys select the bezel
 * treatment only: every look now preserves the complete source aspect ratio.
 * No template is allowed to crop the screenshot to a decorative shape.
 */
export const TEMPLATES: { id: string; label: string; gradient: readonly [string, string, string]; accent: string; frame: "cutout" | "crop" | "wide"; light?: boolean }[] = [
  { id: "midnight", label: "Midnight", gradient: ["#0A1023", "#1B2C5C", "#2F4A8A"], accent: ACCENT, frame: "cutout" },
  { id: "royal", label: "Royal", gradient: ["#101A3C", "#294B91", "#477FE0"], accent: "#E8212A", frame: "cutout" },
  { id: "deepsea", label: "Deep sea", gradient: ["#021B2E", "#084A6B", "#0E7FA5"], accent: "#F4B740", frame: "crop" },
  { id: "ember", label: "Ember", gradient: ["#1C0A0E", "#5A1520", "#8E2231"], accent: "#F4B740", frame: "cutout" },
  { id: "forest", label: "Forest", gradient: ["#07160F", "#0E3A24", "#1C6A40"], accent: "#F4B740", frame: "crop" },
  { id: "sand", label: "Sand", gradient: ["#F7EFE0", "#EAD9B8", "#D9BE8C"], accent: "#294B91", frame: "wide", light: true },
  { id: "slate", label: "Slate", gradient: ["#111827", "#1F2A44", "#37435F"], accent: "#7FA8F0", frame: "crop" },
  { id: "ocean", label: "Ocean", gradient: ["#04263B", "#0B5E8C", "#18A0CF"], accent: "#FFD166", frame: "cutout" },
  { id: "dusk", label: "Dusk", gradient: ["#1A1030", "#3B2064", "#6D3FB0"], accent: "#F4B740", frame: "crop" },
  { id: "clay", label: "Clay", gradient: ["#2A1510", "#5C2A1D", "#8C4430"], accent: "#FFD166", frame: "cutout" },
  { id: "mono", label: "Mono", gradient: ["#0B0F1C", "#131A2C", "#1C2540"], accent: "#FFFFFF", frame: "crop" },
  { id: "paper", label: "Paper", gradient: ["#FFFFFF", "#F1F4FA", "#DCE6F7"], accent: "#294B91", frame: "wide", light: true },
  { id: "harbour", label: "Harbour", gradient: ["#0A1B2A", "#143B52", "#1F6E8C"], accent: "#E8212A", frame: "wide" },
  { id: "meadow", label: "Meadow", gradient: ["#12290E", "#1E4A17", "#2F7A24"], accent: "#FFFFFF", frame: "cutout" },
  { id: "gold", label: "Gold", gradient: ["#241A05", "#4A3608", "#8A6B14"], accent: "#FFFFFF", frame: "crop" },
];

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
  const [saving, setSaving] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  const [logoReady, setLogoReady] = useState(false);
  const frameLayout = useRef({ width: 0, height: 0 });
  const lastExportAt = useRef(0);
  const [template, setTemplate] = useState(TEMPLATES[0]!);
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
    capturing.current = true;
    let uri: string | null = null;
    try {
      // A fresh copy of what is on screen (the system screenshot isn't readable without photo access).
      uri = await captureScreen({ format: "jpg", quality: 0.92, result: "tmpfile" });
      const size = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        Image.getSize(uri!, (width, height) => resolve({ width, height }), reject);
      });
      screenshotSize(size.width, size.height, 1); // Validate decoded dimensions.
      setImageReady(false);
      setShot({ uri, ...size });
      setOffer(true);
      slide.setValue(0);
      Animated.timing(slide, { toValue: 1, duration: reduce ? 0 : 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(hideOffer, OFFER_MS);
    } catch {
      if (uri) releaseCapture(uri);
      // Nothing to offer (a secure screen, or the app is in the background).
    } finally {
      capturing.current = false;
    }
  }, [editing, hideOffer, reduce, slide]);

  useEffect(() => () => { if (shot) releaseCapture(shot.uri); }, [shot]);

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

  // Copy into a clearly named file on both platforms. view-shot's fileName
  // option only applies on Android; its default temp basename leaks into Shares.
  const exportFrame = async (): Promise<File> => {
    const dimensions = screenshotExportSize(frameLayout.current.width, frameLayout.current.height);
    const uri = await captureRef(frame as unknown as Parameters<typeof captureRef>[0], { format: "png", quality: 1, result: "tmpfile", ...dimensions });
    lastExportAt.current = Math.max(Date.now(), lastExportAt.current + 1);
    const file = new File(Paths.cache, screenshotFilename(new Date(lastExportAt.current)));
    try {
      await new File(uri).copy(file);
      return file;
    } catch (error) {
      try { if (file.exists) await file.delete(); } catch { /* Best-effort cleanup. */ }
      throw error;
    } finally {
      releaseCapture(uri);
    }
  };

  const exportScreenshot = async (destination: "save" | "share") => {
    // Ref guard protects against rapid taps before React commits loading state.
    if (!frame.current || !imageReady || !logoReady || capturing.current) return;
    capturing.current = true;
    if (destination === "save") setSaving(true); else setBusy(true);
    let file: File | null = null;
    try {
      if (destination === "share" && !(await Sharing.isAvailableAsync())) {
        showToast("Sharing isn't available on this phone.");
        return;
      }
      file = await exportFrame();
      if (destination === "save") {
        await MediaLibrary.saveToLibraryAsync(file.uri);
        showToast("Saved to your photos", { icon: "checkmark-circle-outline" });
      } else {
        await Sharing.shareAsync(file.uri, { mimeType: "image/png", dialogTitle: "Save or share your screenshot", UTI: "public.png" });
        // Android may return after handing off the URI, before the receiving app
        // reads it. Keep successful shares in disposable cache until cache cleanup.
        file = null;
      }
      haptic.success();
      setEditing(false);
    } catch {
      showToast(destination === "save" ? "That screenshot couldn't be saved. Try again, or use Share." : "That screenshot couldn't be made. Try again.");
    } finally {
      try { if (file?.exists) await file.delete(); } catch { /* Optional cache cleanup. */ }
      capturing.current = false;
      setBusy(false);
      setSaving(false);
    }
  };

  if (!shot) return null;

  // Use decoded image pixels, not window dimensions (which exclude system UI
  // differently across devices). The preview scrolls rather than cropping or
  // shrinking tall screenshots to fit the editor's remaining height.
  const previewWidth = Math.max(120, Math.min(window.width - spacing.lg * 2, 440));
  const imageSize = screenshotSize(shot.width, shot.height, previewWidth - 40);
  const shotWidth = imageSize.width;
  const shotHeight = imageSize.height;
  const exporting = busy || saving;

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

          <View style={styles.picker}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pickerRow}>
              {TEMPLATES.map((option) => (
                <Pressable
                  key={option.id}
                  disabled={exporting}
                  onPress={() => { haptic.select(); setTemplate(option); }}
                  accessibilityRole="button"
                  accessibilityLabel={`Look: ${option.label}${template.id === option.id ? ", selected" : ""}`}
                  style={({ pressed }) => [styles.chip, template.id === option.id && styles.chipOn, pressed && styles.pressed]}
                >
                  <LinearGradient colors={option.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.chipSwatch} />
                  <AppText fixedSize style={styles.chipLabel}>{option.label}</AppText>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          <ScrollView style={styles.stage} contentContainerStyle={styles.stageContent} removeClippedSubviews={false}>
            {/* Everything inside this view becomes the image. */}
            <View ref={frame} collapsable={false} onLayout={({ nativeEvent }) => { frameLayout.current = nativeEvent.layout; }} style={[styles.frame, { width: previewWidth }]}>
              <LinearGradient colors={template.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <View style={styles.glow} />
              <View style={styles.logoPill}>
                <Image source={LOGO} style={styles.logo} resizeMode="contain" onLoad={() => setLogoReady(true)} accessibilityIgnoresInvertColors />
              </View>
              {template.frame === "cutout" ? (
                <View style={[styles.device, { width: shotWidth + 12, height: shotHeight + 12 }]}>
                  <Image source={{ uri: shot.uri }} style={{ width: shotWidth, height: shotHeight, borderRadius: 18 }} resizeMode="contain" onLoad={() => setImageReady(true)} onError={() => { setImageReady(false); showToast("The screenshot could not be loaded. Please take it again."); }} accessibilityLabel="Your complete screenshot" />
                </View>
              ) : (
                <View style={[styles.plain, { width: shotWidth + 10, height: shotHeight + 10 }]}>
                  <Image source={{ uri: shot.uri }} style={{ width: shotWidth, height: shotHeight, borderRadius: template.frame === "wide" ? 10 : 14 }} resizeMode="contain" onLoad={() => setImageReady(true)} onError={() => { setImageReady(false); showToast("The screenshot could not be loaded. Please take it again."); }} accessibilityLabel="Your complete screenshot" />
                </View>
              )}
              <View style={styles.footer}>
                <View style={[styles.footerRule, { backgroundColor: template.accent }]} />
                <AppText fixedSize style={[styles.tagline, template.light && styles.taglineDark]}>The voice of Epe Division</AppText>
                <AppText fixedSize style={[styles.site, template.light && styles.siteDark]}>epelawa.com · Get the app</AppText>
              </View>
            </View>
          </ScrollView>

          <View style={styles.editorActions}>
            <View style={styles.buttonRow}>
              <Button label={saving ? "Saving…" : "Save"} icon="download-outline" loading={saving} disabled={exporting || !imageReady || !logoReady} onPress={() => void exportScreenshot("save")} />
              <Button label={busy ? "Preparing…" : "Share"} icon="share-outline" loading={busy} variant="secondary" disabled={exporting || !imageReady || !logoReady} onPress={() => void exportScreenshot("share")} />
            </View>
            <AppText variant="caption" style={styles.editorNote}>Save puts the picture straight into your photos. Share sends it to WhatsApp, Instagram and more.</AppText>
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
  offerButton: { paddingHorizontal: spacing.md, minHeight: 36, borderRadius: radius.pill, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  editor: { flex: 1, backgroundColor: "#060A16", paddingHorizontal: spacing.lg },
  editorHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  editorTitle: { color: "#FFFFFF" },
  headSpacer: { width: 26 },
  stage: { flex: 1 },
  stageContent: { flexGrow: 1, alignItems: "center", justifyContent: "center", paddingVertical: spacing.md },
  frame: { alignItems: "center", paddingTop: 22, paddingBottom: 20, borderRadius: 28, overflow: "hidden" },
  glow: { position: "absolute", width: 320, height: 320, borderRadius: 160, top: -120, right: -140, backgroundColor: "rgba(255,255,255,0.08)" },
  logoPill: { backgroundColor: "#FFFFFF", borderRadius: 16, paddingHorizontal: 10, paddingVertical: 4, marginBottom: 16 },
  logo: { width: 112, height: 46 },
  device: { borderRadius: 24, backgroundColor: "#0B0F1C", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)" },
  plain: { borderRadius: 18, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.24)" },
  footer: { alignItems: "center", marginTop: 16, gap: 2 },
  footerRule: { width: 28, height: 3, borderRadius: 2, backgroundColor: ACCENT, marginBottom: 6 },
  tagline: { color: "#FFFFFF", fontSize: 15, fontWeight: "800", letterSpacing: 0.3 },
  taglineDark: { color: "#101A2E" },
  site: { color: "rgba(255,255,255,0.75)", fontSize: 11, fontWeight: "600", letterSpacing: 0.5 },
  siteDark: { color: "rgba(16,26,46,0.7)" },
  picker: { width: "100%", maxWidth: 520, alignSelf: "center", marginBottom: spacing.xs },
  pickerRow: { gap: spacing.sm, paddingHorizontal: spacing.sm },
  chip: { alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 6, borderRadius: radius.md, borderWidth: 1, borderColor: "rgba(255,255,255,0.2)" },
  chipOn: { borderColor: "#7FA8F0", backgroundColor: "rgba(127,168,240,0.16)" },
  chipSwatch: { width: 34, height: 22, borderRadius: 6 },
  chipLabel: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
  editorActions: { gap: spacing.sm, width: "100%", maxWidth: 480, alignSelf: "center" },
  buttonRow: { flexDirection: "row", gap: spacing.sm },
  editorNote: { color: "rgba(255,255,255,0.7)", textAlign: "center" },
});
