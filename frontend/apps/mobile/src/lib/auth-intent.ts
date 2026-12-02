/**
 * Guest-first gating (master prompt Part 3.3): when a guest triggers a
 * protected action, remember where they were headed, send them to sign in,
 * and return them to that exact action after a successful sign-in.
 */
import { useRouter } from "expo-router";
import { useAuth } from "../stores/auth";

/** Only in-app routes become intents; external URLs are never navigated to. */
export function safeIntent(intent: string | null | undefined): string | null {
  if (!intent) return null;
  return intent.startsWith("/") && !intent.startsWith("//") && !intent.includes("://") ? intent : null;
}

/** Call before a protected action. Returns true when the session already allows it. */
export function useAuthGate() {
  const router = useRouter();
  return (intent: string): boolean => {
    if (useAuth.getState().session) return true;
    const clean = safeIntent(intent);
    if (clean) useAuth.getState().setPendingIntent(clean);
    router.push("/auth/sign-in");
    return false;
  };
}
