import { requireOptionalNativeModule } from "expo";

type EpeTrafficNative = { totalBytes(): number };

const native = requireOptionalNativeModule<EpeTrafficNative>("EpeTraffic");

/**
 * Bytes this app has sent + received over every network since the phone booted,
 * as counted by Android itself (TrafficStats.getUidRx/TxBytes). Null when the
 * module is missing (iOS, Expo Go) or the device does not report it.
 */
export function appTotalBytes(): number | null {
  try {
    const value = native?.totalBytes();
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}
