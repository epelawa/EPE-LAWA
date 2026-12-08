/**
 * Phone-alert controls shared by the Notifications screen: the "turn on" card
 * in the Inbox (shown while alerts are off) and the phone-alert section of
 * "What you get" (permission button, News & community and Radio reminders, and
 * a button to the phone's Settings when alerts are blocked there).
 */
import { useState } from "react";
import { Linking, Pressable, StyleSheet, Switch, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { showToast } from "../../components/ui/dialog";
import { haptic } from "../../lib/haptics";
import { useAuth } from "../../stores/auth";
import { disablePushDevice, pushFailureMessage, registerIfPermitted, requestPushRegistration, sendTestNotification, type PushTopics } from "./service";
import { pushActive, useNotificationStore } from "./store";

/** Turn phone alerts on from an explicit button: the phone's permission dialog, then registration. */
export function useTurnOnAlerts(): { busy: boolean; blocked: boolean; message: string | null; turnOn: () => Promise<void> } {
  const session = useAuth((s) => s.session);
  const topics = useNotificationStore((s) => s.topics);
  const permission = useNotificationStore((s) => s.permission);
  const canAskAgain = useNotificationStore((s) => s.canAskAgain);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const blocked = permission === "denied" && !canAskAgain;
  const turnOn = async () => {
    if (busy) return;
    if (blocked) {
      void Linking.openSettings();
      return;
    }
    setBusy(true);
    setMessage(null);
    const store = useNotificationStore.getState();
    try {
      const chosen: PushTopics = topics.news || topics.radio ? topics : { news: true, radio: topics.radio };
      const result = await requestPushRegistration(session, chosen);
      if (result.status === "registered") {
        await store.save({ asked: true, enabled: true, topics: chosen });
        haptic.success();
        showToast("Notifications are on", { icon: "notifications" });
      } else if (result.status === "denied") {
        await store.save({ asked: true, enabled: false });
        setMessage("Notifications are turned off for EPE LAWA in your phone settings.");
      } else {
        setMessage(pushFailureMessage(result.reason));
      }
    } finally {
      await store.refreshPermission();
      setBusy(false);
    }
  };
  return { busy, blocked, message, turnOn };
}

/** Inbox card while phone alerts are off. */
export function TurnOnCard() {
  const active = useNotificationStore((s) => pushActive(s));
  const loaded = useNotificationStore((s) => s.loaded);
  const { busy, blocked, message, turnOn } = useTurnOnAlerts();
  if (!loaded || active) return null;
  return (
    <View style={styles.card} accessibilityRole="summary">
      <View style={styles.row}>
        <View style={styles.icon}><Ionicons name="notifications-off-outline" size={20} color={colors.white} /></View>
        <View style={styles.flex}>
          <AppText variant="body" style={styles.bold}>Notifications are off</AppText>
          <AppText variant="small" tone="muted">
            {blocked ? "They are blocked for EPE LAWA in your phone settings. Allow them there to get replies, chats and listing updates." : "Turn them on to get replies, chats, listing updates and the news you choose, even when the app is closed."}
          </AppText>
        </View>
      </View>
      {message ? <AppText variant="small" tone="danger" accessibilityLiveRegion="polite">{message}</AppText> : null}
      <Button label={blocked ? "Open phone settings" : "Turn on notifications"} icon={blocked ? "settings-outline" : "notifications-outline"} loading={busy} onPress={() => void turnOn()} fullWidth />
    </View>
  );
}

/** "What you get": phone alerts on this phone, and the two device topics. */
export function PhoneAlertsSection() {
  const session = useAuth((s) => s.session);
  const { enabled, topics, save } = useNotificationStore();
  const active = useNotificationStore((s) => pushActive(s));
  const permission = useNotificationStore((s) => s.permission);
  const { busy, blocked, message, turnOn } = useTurnOnAlerts();

  const setTopic = async (name: keyof PushTopics, value: boolean) => {
    haptic.select();
    const next = { ...topics, [name]: value };
    await save({ topics: next });
    if (enabled) void registerIfPermitted(session, next);
  };
  const turnOff = async () => {
    haptic.select();
    await save({ enabled: false });
    await disablePushDevice(session);
    showToast("Phone alerts are off on this phone", { icon: "notifications-off-outline" });
  };

  return (
    <View style={styles.section}>
      <View style={styles.row}>
        <Ionicons name={active ? "notifications" : "notifications-off-outline"} size={20} color={colors.royalSteel} />
        <View style={styles.flex}>
          <AppText variant="body" style={styles.bold}>{active ? "Phone alerts are on" : enabled && permission !== "granted" ? "Phone alerts are blocked" : "Phone alerts are off on this phone"}</AppText>
          <AppText variant="small" tone="muted">
            {active ? "Your choices below decide what buzzes this phone." : blocked ? "EPE LAWA is not allowed to send notifications. Allow them in your phone settings." : "Turn them on to get the alerts you choose below."}
          </AppText>
        </View>
      </View>
      {message ? <AppText variant="small" tone="danger" accessibilityLiveRegion="polite">{message}</AppText> : null}
      {active ? (
        <View style={styles.actions}>
          <Button label="Send a test alert" variant="secondary" size="sm" icon="paper-plane-outline" onPress={() => void sendTestNotification().then((ok) => showToast(ok ? "Test alert sent" : "The test alert could not be shown", { icon: ok ? "checkmark-circle" : "alert-circle" }))} />
          <Button label="Turn off" variant="ghost" size="sm" icon="notifications-off-outline" onPress={() => void turnOff()} />
        </View>
      ) : (
        <Button label={blocked ? "Open phone settings" : "Turn on notifications"} icon={blocked ? "settings-outline" : "notifications-outline"} loading={busy} onPress={() => void turnOn()} fullWidth />
      )}
      {permission === "denied" && !blocked ? (
        <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="link" style={styles.link}>
          <AppText variant="small" tone="accent">Open phone settings</AppText>
        </Pressable>
      ) : null}
      <TopicRow title="News & community" note="Important stories, approved events and live news." value={topics.news} onChange={(value) => void setTopic("news", value)} />
      <TopicRow title="Radio reminders" note="When a scheduled EPE LAWA programme goes on air." value={topics.radio} onChange={(value) => void setTopic("radio", value)} />
    </View>
  );
}

function TopicRow({ title, note, value, onChange }: { title: string; note: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={styles.topic}>
      <View style={styles.flex}>
        <AppText variant="small" style={styles.bold}>{title}</AppText>
        <AppText variant="caption">{note}</AppText>
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={title} trackColor={{ true: colors.royalSteel, false: colors.hairline }} thumbColor={colors.white} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.cloud, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.mist, marginBottom: spacing.sm },
  section: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.cloud },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  actions: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  topic: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 48 },
  link: { minHeight: 44, justifyContent: "center" },
  flex: { flex: 1, gap: 2 },
  bold: { fontWeight: "700" },
});
