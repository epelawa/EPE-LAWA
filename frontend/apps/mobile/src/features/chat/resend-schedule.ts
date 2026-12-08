/**
 * Re-sending messages to phones set up after they were sent (see resend.ts):
 * checks a little after launch and whenever the app comes back to the front.
 * The crypto code loads only when a check runs, never on the launch path.
 */
import { useEffect } from "react";
import { AppState } from "react-native";
import { useAuth } from "../../stores/auth";

function check(userId: string): void {
  void import("./resend").then((m) => m.answerRequests(userId)).catch(() => undefined);
}

export function useEnvelopeResender(): void {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  useEffect(() => {
    if (!userId) return;
    const first = setTimeout(() => check(userId), 15_000);
    const sub = AppState.addEventListener("change", (status) => {
      if (status === "active") check(userId);
    });
    return () => {
      clearTimeout(first);
      sub.remove();
    };
  }, [userId]);
}

/** A phone number typed at sign-up waits until the account is signed in, then links (hash only). */
export function usePendingPhone(): void {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  useEffect(() => {
    if (!userId) return;
    const timer = setTimeout(() => void import("./phone-link").then((m) => m.applyPendingPhone()).catch(() => undefined), 5_000);
    return () => clearTimeout(timer);
  }, [userId]);
}
