/**
 * Light, consistent touch feedback. Every call is fire-and-forget: a phone
 * without a vibration motor (or with haptics switched off) just stays quiet.
 */
import * as Haptics from "expo-haptics";

export const haptic = {
  /** Tab switches, chips, segmented choices. */
  select: () => void Haptics.selectionAsync().catch(() => undefined),
  /** Primary presses: play, save, send. */
  tap: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined),
  success: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
  warning: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined),
  error: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined),
};
