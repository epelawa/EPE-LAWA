/**
 * Low battery: at 20% or less while not charging, or with the phone's own
 * battery saver on. The answer feeds Data Saver (features/data/saver.ts), so
 * while the battery is low the app stops heavy background syncing, loads
 * smaller pictures and autoplays nothing — unless the member turned
 * \"Save battery\" off in Settings → Storage & Data. Chat backups wait too.
 */
import * as Battery from "expo-battery";
import { usePrefs } from "../features/library/prefs";

const LOW_LEVEL = 0.2;
let started = false;
let level = 1;
let charging = false;
let powerSaver = false;

function publish(): void {
  const low = powerSaver || (!charging && level >= 0 && level <= LOW_LEVEL);
  usePrefs.getState().setLowBattery(low);
}

/** Heavy work (backups, warming caches) should wait: battery low and the member asked to save it. */
export function shouldSaveBattery(): boolean {
  const state = usePrefs.getState();
  return state.batterySaver && state.lowBattery;
}

/** Started once at launch; quietly does nothing on phones that don't report a battery. */
export function watchBattery(): void {
  if (started) return;
  started = true;
  void (async () => {
    try {
      const [lvl, state, saver] = await Promise.all([
        Battery.getBatteryLevelAsync(),
        Battery.getBatteryStateAsync(),
        Battery.isLowPowerModeEnabledAsync().catch(() => false),
      ]);
      level = typeof lvl === "number" ? lvl : 1;
      charging = state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL;
      powerSaver = saver;
      publish();
      Battery.addBatteryLevelListener(({ batteryLevel }) => { level = batteryLevel; publish(); });
      Battery.addBatteryStateListener(({ batteryState }) => {
        charging = batteryState === Battery.BatteryState.CHARGING || batteryState === Battery.BatteryState.FULL;
        publish();
      });
      Battery.addLowPowerModeListener(({ lowPowerMode }) => { powerSaver = lowPowerMode; publish(); });
    } catch {
      // No battery information on this phone: never treated as low.
    }
  })();
}
