/**
 * The newer parts of Settings, used by the sub-pages in app/account.tsx:
 *  - Storage & Data: cache size and limit, Clear cache, media downloads on
 *    mobile data, save battery, and the encrypted chat backup;
 *  - Privacy & Security: the optional app lock;
 *  - Account: Download my data;
 *  - Notifications: update notices.
 */
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { TextField } from "../../components/ui/text-field";
import { Sheet } from "../../components/ui/sheet";
import { confirmDialog, showDialog, showToast } from "../../components/ui/dialog";
import { Group, Row, toggleColors } from "../../components/ui/settings-rows";
import { colors, radius, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";
import { errorMessage } from "../../lib/errors";
import { formatDateTime } from "../../lib/i18n";
import { cacheUsage, enforceCacheLimit, formatSize, type CacheUsage } from "../../lib/cache-manager";
import { CACHE_LIMITS_MB, usePrefs, type BackupFrequency, type MediaDownload } from "../library/prefs";
import { useAuth } from "../../stores/auth";
import { biometricAvailable, disableAppLock, enableAppLock, PIN_MAX, PIN_MIN, setLockBiometric, useAppLock, validPin } from "../security/app-lock";

function Segment<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={String(option.value)}
            onPress={() => { if (!selected) { haptic.select(); onChange(option.value); } }}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            style={[styles.segmentItem, selected && styles.segmentOn]}
          >
            <AppText fixedSize style={{ fontSize: 14, fontWeight: "700", color: selected ? colors.white : colors.navy }}>{option.label}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function Block({ icon, title, note, children }: { icon: keyof typeof Ionicons.glyphMap; title: string; note: string; children: React.ReactNode }) {
  return (
    <View style={styles.block}>
      <View style={styles.blockHead}>
        <View style={styles.icon}><Ionicons name={icon} size={18} color={colors.royalSteel} /></View>
        <View style={styles.flex}>
          <AppText variant="body">{title}</AppText>
          <AppText variant="caption">{note}</AppText>
        </View>
      </View>
      {children}
    </View>
  );
}

/** Settings → Storage & Data (cache part). `onClear` asks and clears (app/account.tsx); true when it did. */
export function StorageRows({ onClear }: { onClear: () => Promise<boolean> }) {
  const [usage, setUsage] = useState<CacheUsage | null>(null);
  const limit = usePrefs((s) => s.cacheLimitMb);
  const setLimit = usePrefs((s) => s.setCacheLimitMb);
  const media = usePrefs((s) => s.mediaOnMobileData);
  const setMedia = usePrefs((s) => s.setMediaOnMobileData);
  const battery = usePrefs((s) => s.batterySaver);
  const setBattery = usePrefs((s) => s.setBatterySaver);
  const lowBattery = usePrefs((s) => s.lowBattery);
  const refresh = useCallback(() => { void cacheUsage().then(setUsage).catch(() => undefined); }, []);
  useFocusEffect(refresh);

  const clear = async () => {
    if (await onClear()) refresh();
  };

  return (
    <>
      <Row
        icon="folder-open-outline"
        label="Cache on this phone"
        note={usage ? `${formatSize(usage.total)} of ${limit >= 1000 ? "1 GB" : `${limit} MB`} · pictures ${formatSize(usage.pictures)}, chat files ${formatSize(usage.media)}, offline copies ${formatSize(usage.offline)}` : "Working it out…"}
      />
      <Row icon="trash-outline" label="Clear cache" note="Keeps your sign-in, unsent messages, chats and saved stories" onPress={() => void clear()} />
      <Block icon="speedometer-outline" title="Storage limit" note="When the cache grows past this, the files used longest ago go first">
        <Segment
          label="Storage limit"
          value={limit}
          options={CACHE_LIMITS_MB.map((mb) => ({ value: mb, label: mb >= 1000 ? "1 GB" : `${mb} MB` }))}
          onChange={(mb) => { setLimit(mb); void enforceCacheLimit().then(refresh); }}
        />
      </Block>
      <Block icon="cellular-outline" title="Download media on mobile data" note={media === "wifi" ? "Chat photos, videos and voice notes wait for Wi-Fi — tap one to get it now" : "Chat photos, videos and voice notes download on any connection"}>
        <Segment<MediaDownload> label="Download media on mobile data" value={media} options={[{ value: "wifi", label: "Wi-Fi only" }, { value: "always", label: "Always" }]} onChange={setMedia} />
      </Block>
      <Row
        icon="battery-half-outline"
        label="Save battery"
        note={battery ? (lowBattery ? "On now: battery is low, so no heavy syncing, smaller pictures, nothing autoplays" : "When the battery is low: no heavy syncing, smaller pictures, nothing autoplays") : "Off: the app behaves the same at any battery level"}
        right={<Switch value={battery} onValueChange={(v) => { haptic.select(); setBattery(v); }} {...toggleColors} accessibilityLabel="Save battery" />}
      />
    </>
  );
}

type PasswordMode = "backup" | "restore" | null;

/** Settings → Storage & Data → Chat backup (signed in only). */
export function ChatBackupGroup() {
  const session = useAuth((s) => s.session);
  const frequency = usePrefs((s) => s.backupFrequency);
  const setFrequency = usePrefs((s) => s.setBackupFrequency);
  const [last, setLast] = useState<string | null>(null);
  const [autoReady, setAutoReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState<PasswordMode>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    void import("../chat/backup").then(async (m) => {
      const meta = await m.readBackupMeta();
      if (meta.lastBackupAt) setLast(meta.lastBackupAt);
      const status = await m.backupStatus();
      setLast(status.lastBackupAt);
      setAutoReady(status.autoReady);
    }).catch(() => undefined).finally(() => setLoaded(true));
  }, []);
  useEffect(() => { if (session) load(); }, [session, load]);
  if (!session) return null;

  const open = (next: PasswordMode) => { setPassword(""); setConfirm(""); setProblem(null); setMode(next); };

  const submit = async () => {
    setProblem(null);
    if (mode === "backup" && password !== confirm) { setProblem("The passwords don't match."); return; }
    setBusy(true);
    try {
      const m = await import("../chat/backup");
      if (mode === "backup") {
        const at = await m.backUpWithPassword(password);
        setLast(at);
        setAutoReady(true);
        haptic.success();
        showToast("Chats backed up", { icon: "cloud-done-outline" });
      } else {
        const { chats } = await m.restoreBackup(password);
        setAutoReady(true);
        haptic.success();
        showToast(chats ? `Restored ${chats} chat${chats === 1 ? "" : "s"}` : "Your chats here are already up to date", { icon: "checkmark-circle-outline" });
      }
      setMode(null);
    } catch (error) {
      haptic.error();
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const backUpNow = async () => {
    if (!autoReady) { open("backup"); return; }
    setBusy(true);
    try {
      const m = await import("../chat/backup");
      await m.backUpSilently();
      const meta = await m.readBackupMeta();
      setLast(meta.lastBackupAt);
      haptic.success();
      showToast("Chats backed up", { icon: "cloud-done-outline" });
    } catch (error) {
      showToast(errorMessage(error), { icon: "alert-circle-outline", durationMs: 4000 });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirmDialog({ title: "Delete chat backup?", message: "The encrypted copy on the server is deleted. Chats on this phone stay.", confirmLabel: "Delete", destructive: true, icon: "trash-outline" });
    if (!ok) return;
    try {
      await (await import("../chat/backup")).deleteBackup();
      setLast(null);
      setAutoReady(false);
      showToast("Backup deleted", { icon: "checkmark-circle-outline" });
    } catch (error) {
      showToast(errorMessage(error), { icon: "alert-circle-outline" });
    }
  };

  return (
    <Group label="Chat backup">
      <Row
        icon="cloud-upload-outline"
        label={busy && !mode ? "Backing up…" : "Back up now"}
        note={last ? `Last backup ${formatDateTime(last)}` : loaded ? "No backup yet · encrypted with a password only you know" : "Checking…"}
        onPress={busy ? undefined : () => void backUpNow()}
      />
      <Block icon="repeat-outline" title="Automatic backup" note={frequency === "off" ? "Off" : autoReady ? `Every ${frequency === "daily" ? "day" : "week"} on Wi-Fi, when the battery isn't low` : "Back up once with a password first"}>
        <Segment<BackupFrequency> label="Automatic backup" value={frequency} options={[{ value: "off", label: "Off" }, { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }]} onChange={(v) => { setFrequency(v); if (v !== "off" && !autoReady) open("backup"); }} />
      </Block>
      <Row icon="cloud-download-outline" label="Restore chats" note="Bring back your chats from the backup with its password" onPress={() => open("restore")} />
      {last ? <Row icon="trash-outline" label="Delete backup" tone="danger" onPress={() => void remove()} /> : null}
      <Sheet visible={mode !== null} onClose={() => (busy ? undefined : setMode(null))} title={mode === "restore" ? "Restore chats" : "Back up chats"} scroll footer={<Button label={mode === "restore" ? "Restore" : "Back up"} loading={busy} disabled={password.length < 8} onPress={() => void submit()} fullWidth />}>
        <View style={styles.form}>
          <AppText variant="small" tone="muted">
            {mode === "restore"
              ? "Enter the password you chose when you backed up."
              : "Choose a backup password. Your chats are encrypted with it before they leave this phone — nobody else, including EPE LAWA, can read them. If you forget it, the backup can't be restored."}
          </AppText>
          <TextField label="Backup password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} />
          {mode === "backup" ? <TextField label="Type it again" value={confirm} onChangeText={setConfirm} secureTextEntry autoCapitalize="none" autoCorrect={false} /> : null}
          {problem ? <AppText variant="small" tone="danger" accessibilityLiveRegion="polite">{problem}</AppText> : null}
        </View>
      </Sheet>
    </Group>
  );
}

/** Settings → Privacy & Security → App lock. */
export function AppLockRows() {
  const enabled = useAppLock((s) => s.enabled);
  const biometric = useAppLock((s) => s.biometric);
  const [hasBiometric, setHasBiometric] = useState(false);
  const [setting, setSetting] = useState(false);
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    void useAppLock.getState().load();
    void biometricAvailable().then(setHasBiometric);
  }, []);

  const toggle = async (on: boolean) => {
    haptic.select();
    if (on) { setPin(""); setAgain(""); setProblem(null); setSetting(true); return; }
    const ok = await confirmDialog({ title: "Turn off app lock?", message: "EPE LAWA will open without a PIN.", confirmLabel: "Turn off", icon: "lock-open-outline" });
    if (ok) await disableAppLock();
  };

  const save = async () => {
    if (!validPin(pin)) { setProblem(`Use ${PIN_MIN} to ${PIN_MAX} digits.`); return; }
    if (pin !== again) { setProblem("The PINs don't match."); return; }
    await enableAppLock(pin, hasBiometric);
    haptic.success();
    setSetting(false);
    showToast("App lock is on", { icon: "lock-closed-outline" });
  };

  return (
    <>
      <Row
        icon="lock-closed-outline"
        label="App lock"
        note={enabled ? "Asks for your PIN when the app opens or comes back after 30 seconds" : "Ask for a PIN or fingerprint to open EPE LAWA"}
        right={<Switch value={enabled} onValueChange={(v) => void toggle(v)} {...toggleColors} accessibilityLabel="App lock" />}
      />
      {enabled && hasBiometric ? (
        <Row
          icon="finger-print-outline"
          label="Unlock with fingerprint or face"
          note="Your PIN still works if it doesn't"
          right={<Switch value={biometric} onValueChange={(v) => { haptic.select(); void setLockBiometric(v); }} {...toggleColors} accessibilityLabel="Unlock with fingerprint or face" />}
        />
      ) : null}
      <Sheet visible={setting} onClose={() => setSetting(false)} title="Set a PIN" scroll footer={<Button label="Turn on app lock" disabled={pin.length < PIN_MIN} onPress={() => void save()} fullWidth />}>
        <View style={styles.form}>
          <AppText variant="small" tone="muted">{`Choose ${PIN_MIN} to ${PIN_MAX} digits.${hasBiometric ? " You can also unlock with your fingerprint or face." : ""} Signing out turns the lock off.`}</AppText>
          <TextField label="PIN" value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, "").slice(0, PIN_MAX))} keyboardType="number-pad" secureTextEntry maxLength={PIN_MAX} />
          <TextField label="Type it again" value={again} onChangeText={(v) => setAgain(v.replace(/\D/g, "").slice(0, PIN_MAX))} keyboardType="number-pad" secureTextEntry maxLength={PIN_MAX} />
          {problem ? <AppText variant="small" tone="danger" accessibilityLiveRegion="polite">{problem}</AppText> : null}
        </View>
      </Sheet>
    </>
  );
}

/** Settings → Account → Download my data. */
export function DownloadDataRow() {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const { exportMyData } = await import("../auth/export-data");
      const result = await exportMyData();
      haptic.success();
      if (result === "saved") showToast("Your data is saved in the app's files.", { icon: "checkmark-circle-outline" });
    } catch (error) {
      showToast(errorMessage(error), { icon: "alert-circle-outline", durationMs: 4000 });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row
      icon="download-outline"
      label={busy ? "Preparing your data…" : "Download my data"}
      note="Your profile, posts, chats you sent, orders and settings as one file"
      onPress={busy ? undefined : () => void run()}
    />
  );
}

/** Settings → Notifications → Update notices. */
export function UpdateNoticesRow() {
  const on = usePrefs((s) => s.updateNotices);
  const set = usePrefs((s) => s.setUpdateNotices);
  return (
    <Row
      icon="sparkles-outline"
      label="App updates"
      note={on ? "Tell me when a new version is out" : "Only important fixes; check for others in About"}
      right={<Switch value={on} onValueChange={(v) => { haptic.select(); set(v); }} {...toggleColors} accessibilityLabel="App updates" />}
    />
  );
}

/**
 * "Update automatically". This app can't install itself (that needs Google
 * Play), so: turning it on explains Play's own auto-update for EPE LAWA, and
 * from then on each new version opens in Google Play by itself on Wi-Fi.
 */
export function AutoUpdateRow({ onOpenStore }: { onOpenStore: () => void }) {
  const on = usePrefs((s) => s.autoUpdate);
  const set = usePrefs((s) => s.setAutoUpdate);
  const change = async (value: boolean) => {
    haptic.select();
    set(value);
    if (!value) return;
    const pick = await showDialog({
      title: "Updates, automatically",
      message: "New versions of EPE LAWA will open in Google Play by themselves (on Wi-Fi). To have Google Play install them for you too, open EPE LAWA in Google Play, tap ⋮ (top right) and turn on “Enable auto update”.",
      icon: "cloud-download-outline",
      actions: [{ id: "store", label: "Open Google Play" }, { id: "ok", label: "Done", style: "cancel" }],
    });
    if (pick === "store") onOpenStore();
  };
  return (
    <Row
      icon="sync-outline"
      label="Update automatically"
      note={on ? "New versions open in Google Play on Wi-Fi" : "Off: you'll be asked when a new version is out"}
      right={<Switch value={on} onValueChange={(v) => void change(v)} {...toggleColors} accessibilityLabel="Update automatically" />}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { padding: spacing.md, gap: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  blockHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  icon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  segment: { flexDirection: "row", backgroundColor: colors.mist, borderRadius: radius.pill, padding: 4, gap: 4 },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  segmentOn: { backgroundColor: colors.navy },
  form: { gap: spacing.md, paddingBottom: spacing.md },
});
