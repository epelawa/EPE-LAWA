/**
 * After a successful Google (or Apple) sign-in or sign-up: every sign-in and
 * sign-up card, sheet and dialog closes, the auth screens leave the history,
 * and the app lands on Home. Back from Home can't return to the auth screens.
 */
import { router } from "expo-router";
import { closeAllOverlays } from "../../lib/overlays";
import { useAuth } from "../../stores/auth";

export function finishSocialSignIn(): void {
  closeAllOverlays();
  // A guarded action's saved destination is dropped: social sign-in always lands on Home.
  useAuth.getState().consumePendingIntent();
  try {
    // Pop every screen above the tabs (sign-in, sign-up, the callback…).
    if (router.canDismiss()) router.dismissAll();
  } catch {
    // Nothing to dismiss.
  }
  router.replace("/(tabs)/home");
}
