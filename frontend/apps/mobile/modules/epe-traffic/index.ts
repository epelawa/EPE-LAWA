import { requireOptionalNativeModule } from "expo";

type EpeTrafficNative = { totalBytes(): number; signingSha1?: () => string };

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

/**
 * SHA-1 fingerprint of the certificate this installed app was signed with
 * ("AB:CD:…"), as Google sees it. Google sign-in works only when this exact
 * fingerprint is registered for com.epelawa.mobile. Null on iOS, in Expo Go
 * and in builds made before this function existed.
 */
export function appSigningSha1(): string | null {
  try {
    const value = native?.signingSha1?.();
    return typeof value === "string" && /^([0-9A-F]{2}:){19}[0-9A-F]{2}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}
