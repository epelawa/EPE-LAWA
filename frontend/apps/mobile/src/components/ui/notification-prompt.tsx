import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Linking, Modal, Pressable, StyleSheet, Switch, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import * as Notifications from "expo-notifications";
import { colors, gradients, radius, shadow, spacing } from "../../theme";
import { useAuth } from "../../stores/auth";
import { pushFailureMessage, requestPushRegistration } from "../../features/notifications/service";
import { useNotificationStore } from "../../features/notifications/store";
import { AppText } from "./text";
import { Button } from "./button";

const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const FIRST_DELAY_MS = 2500;
const RETRY_AFTER_UPDATE_MS = 3 * 24 * 60 * 60 * 1000;

function TopicRow({ icon, title, note, value, onChange }: { icon: keyof typeof Ionicons.glyphMap; title: string; note: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <Pressable style={({ pressed }) => [styles.topic, pressed && styles.pressed]} onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={title}>
      <View style={styles.topicIcon}>
        <Ionicons name={icon} size={18} color={colors.royalSteel} />
      </View>
      <View style={styles.topicCopy}>
        <AppText variant="subtitle">{title}</AppText>
        <AppText variant="caption">{note}</AppText>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.cobalt, false: colors.hairline }} thumbColor={colors.white} />
    </Pressable>
  );
}

/**
 * The notification opt-in, as a modal popup. Shown once, a moment after the
 * app opens (never during the splash); "Not now" snoozes it for a week. The
 * Android permission dialog appears only after the person presses "Turn on".
 * Account → Notifications reopens it at any time.
 */
export function NotificationPrompt() {
  const session = useAuth((s) => s.session);
  const { loaded, asked, enabled, snoozedUntil, topics, modalVisible, openModal, closeModal, save } = useNotificationStore();
  const [draft, setDraft] = useState(topics);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const scale = useRef(new Animated.Value(0.9)).current;
  const ring = useRef(new Animated.Value(0)).current;

  // First-run trigger.
  useEffect(() => {
    if (!loaded || enabled || modalVisible) return;
    if (asked && Date.now() < snoozedUntil) return;
    if (asked && snoozedUntil === 0) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const permission = await Notifications.getPermissionsAsync().catch(() => null);
      if (cancelled || !permission) return;
      if (!permission.granted && !permission.canAskAgain) return;
      openModal();
    }, FIRST_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [loaded, asked, enabled, snoozedUntil, modalVisible, openModal]);

  useEffect(() => {
    if (!modalVisible) return;
    setDraft(topics);
    setMessage(null);
    setBlocked(false);
    scale.setValue(0.9);
    Animated.spring(scale, { toValue: 1, friction: 7, tension: 80, useNativeDriver: true }).start();
    const loop = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [modalVisible]); // eslint-disable-line react-hooks/exhaustive-deps

  const notNow = () => {
    void save({ asked: true, snoozedUntil: Date.now() + SNOOZE_MS });
    closeModal();
  };

  const turnOn = async () => {
    if (busy) return;
    if (!draft.news && !draft.radio) {
      setMessage("Choose at least one kind of alert.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await requestPushRegistration(session, draft);
      if (result.status === "registered") {
        await save({ asked: true, enabled: true, topics: draft, snoozedUntil: 0 });
        closeModal();
        return;
      }
      if (result.status === "denied") {
        await save({ asked: true, enabled: false, snoozedUntil: 0 });
        setBlocked(true);
        setMessage("Notifications are turned off for EPE LAWA in your phone settings.");
        return;
      }
      // Not fixable by retrying on this build: ask again in a few days (after the update) instead of every launch.
      if (result.reason === "push_not_configured" || result.reason === "expo_go") await save({ asked: true, topics: draft, snoozedUntil: Date.now() + RETRY_AFTER_UPDATE_MS });
      setMessage(pushFailureMessage(result.reason));
    } finally {
      setBusy(false);
    }
  };

  const ringScale = ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] });
  const ringOpacity = ring.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] });

  return (
    <Modal visible={modalVisible} transparent animationType="fade" statusBarTranslucent onRequestClose={notNow}>
      {/* Android gives a Modal its own window: keep the status bar visible and light there too. */}
      <StatusBar style="light" hidden={false} />
      <View style={styles.scrim}>
        <Animated.View style={[styles.sheet, { transform: [{ scale }] }]} accessibilityViewIsModal>
          <LinearGradient colors={[...gradients.hero]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
            <View style={styles.bellWrap}>
              <Animated.View style={[styles.ring, { opacity: ringOpacity, transform: [{ scale: ringScale }] }]} />
              <View style={styles.bell}>
                <Ionicons name="notifications" size={30} color={colors.navy} />
              </View>
            </View>
            <AppText variant="headline" tone="inverse" style={styles.center}>
              Never miss what matters in Epe
            </AppText>
            <AppText variant="small" tone="inverseMuted" style={styles.center}>
              Choose the updates you want. Alerts can arrive while the app is closed; delivery depends on your phone and network settings.
            </AppText>
          </LinearGradient>

          <View style={styles.body}>
            <TopicRow icon="newspaper-outline" title="News & community alerts" note="Important stories, approved events, and live news" value={draft.news} onChange={(news) => setDraft((d) => ({ ...d, news }))} />
            <TopicRow icon="radio-outline" title="Radio reminders" note="When a scheduled EPE LAWA programme goes on air" value={draft.radio} onChange={(radio) => setDraft((d) => ({ ...d, radio }))} />

            {message ? (
              <AppText variant="small" tone="danger" style={styles.center} accessibilityLiveRegion="polite">
                {message}
              </AppText>
            ) : null}

            {blocked ? (
              <Button label="Open phone settings" icon="settings-outline" onPress={() => void Linking.openSettings()} fullWidth />
            ) : (
              <Button label="Turn on notifications" icon="notifications-outline" onPress={() => void turnOn()} loading={busy} fullWidth />
            )}
            <Button label={blocked ? "Close" : "Not now"} variant="ghost" onPress={blocked ? closeModal : notNow} fullWidth />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: "center", padding: spacing.xl },
  sheet: { backgroundColor: colors.white, borderRadius: radius.xl, overflow: "hidden", ...shadow.raised },
  hero: { alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.xl },
  bellWrap: { width: 72, height: 72, alignItems: "center", justifyContent: "center", marginBottom: spacing.sm },
  ring: { position: "absolute", width: 72, height: 72, borderRadius: 36, backgroundColor: colors.iceBlue },
  bell: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  center: { textAlign: "center" },
  body: { padding: spacing.lg, gap: spacing.md },
  topic: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.cloud },
  topicIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  topicCopy: { flex: 1, gap: 2 },
  pressed: { opacity: 0.6 },
});
