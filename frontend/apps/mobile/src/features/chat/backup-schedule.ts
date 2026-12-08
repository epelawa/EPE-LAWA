/**
 * Automatic chat backups: when the app comes to the front (and once at launch),
 * if the member chose daily or weekly in Settings → Storage & Data and the last
 * backup is older than that, back up quietly — never on mobile data, never with
 * a low battery (when \"Save battery\" is on), never for guests.
 */
import { useEffect } from "react";
import { AppState } from "react-native";
import { usePrefs } from "../library/prefs";
import { useAuth } from "../../stores/auth";
import { shouldSaveBattery } from "../../lib/battery";

const DAY = 24 * 60 * 60 * 1000;
let running = false;

export function backupDue(frequency: "off" | "daily" | "weekly", lastBackupAt: string | null, now = Date.now()): boolean {
  if (frequency === "off") return false;
  if (!lastBackupAt) return true;
  const last = Date.parse(lastBackupAt);
  if (!Number.isFinite(last)) return true;
  return now - last >= (frequency === "daily" ? DAY : 7 * DAY);
}

async function maybeBackUp(): Promise<void> {
  const prefs = usePrefs.getState();
  const userId = useAuth.getState().session?.user.id;
  if (running || !userId || !prefs.loaded || prefs.backupFrequency === "off" || prefs.cellular || shouldSaveBattery()) return;
  running = true;
  try {
    const { readBackupMeta, backUpSilently } = await import("./backup");
    const meta = await readBackupMeta();
    const last = meta.userId === userId ? meta.lastBackupAt : null;
    if (backupDue(prefs.backupFrequency, last)) await backUpSilently();
  } catch {
    // Tried again the next time the app opens.
  } finally {
    running = false;
  }
}

export function useBackupSchedule(): void {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const frequency = usePrefs((s) => s.backupFrequency);
  useEffect(() => {
    if (!userId || frequency === "off") return;
    const first = setTimeout(() => void maybeBackUp(), 20_000);
    const sub = AppState.addEventListener("change", (status) => {
      if (status === "active") void maybeBackUp();
    });
    return () => {
      clearTimeout(first);
      sub.remove();
    };
  }, [userId, frequency]);
}
