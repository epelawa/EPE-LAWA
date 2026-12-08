/**
 * "What's new" — shown once after the app updates (never on a fresh install).
 * Static, bundled copy: no network.
 */
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { Sheet } from "../../components/ui/sheet";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { APP_BUILD_ID, APP_VERSION } from "../../lib/config";
import { useLibrary } from "./store";
import { usePrefs } from "./prefs";

type Icon = keyof typeof Ionicons.glyphMap;

export const WHATS_NEW: { icon: Icon; title: string; note: string }[] = [
  { icon: "cloud-offline", title: "Works offline", note: "News, businesses, chats and pictures you've seen open with no signal. Messages you send offline go out when you're back." },
  { icon: "happy", title: "Reactions and stickers", note: "Long-press a message to react, and make stickers from your photos and videos." },
  { icon: "qr-code", title: "Your QR code", note: "Friends scan it to add you. Groups have their own QR code too." },
  { icon: "moon", title: "Dark mode", note: "Settings → Appearance: Automatic, Light or Dark." },
  { icon: "lock-closed", title: "App lock", note: "Lock EPE LAWA with your fingerprint, face or phone PIN in Privacy & Security." },
  { icon: "cloud-upload", title: "Chat backup", note: "Back up your chats, encrypted, and restore them on a new phone." },
];

export function WhatsNew() {
  const loaded = usePrefs((s) => s.loaded);
  const seen = usePrefs((s) => s.whatsNewSeen);
  const markSeen = usePrefs((s) => s.markWhatsNewSeen);
  const libraryLoaded = useLibrary((s) => s.loaded);
  const hasHistory = useLibrary((s) => s.recent.length > 0 || s.saved.length > 0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // Keyed on the build (version + build number), so every update shows it once, even when the version name stays the same.
    if (!loaded || !libraryLoaded || seen === APP_BUILD_ID) return;
    // Fresh installs skip the sheet: everything is new to them anyway.
    if (seen === null && !hasHistory) {
      markSeen(APP_BUILD_ID);
      return;
    }
    const timer = setTimeout(() => setOpen(true), 1200);
    return () => clearTimeout(timer);
  }, [loaded, libraryLoaded, seen, hasHistory, markSeen]);

  const close = () => {
    setOpen(false);
    markSeen(APP_BUILD_ID);
  };

  return (
    <Sheet visible={open} onClose={close} title="What’s new" subtitle={`EPE LAWA ${APP_VERSION}`}>
      <View style={styles.list}>
        {WHATS_NEW.map((item) => (
          <View key={item.title} style={styles.item}>
            <View style={styles.icon}><Ionicons name={item.icon} size={18} color={colors.royalSteel} /></View>
            <View style={styles.flex}>
              <AppText variant="subtitle">{item.title}</AppText>
              <AppText variant="caption">{item.note}</AppText>
            </View>
          </View>
        ))}
        <Button label="Got it" onPress={close} fullWidth />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md, paddingBottom: spacing.md },
  item: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  icon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1, gap: 2 },
});
