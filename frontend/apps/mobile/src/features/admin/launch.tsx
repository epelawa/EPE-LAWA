import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useAuth } from "../../stores/auth";
import { navigateWhenReady } from "../../lib/pending-navigation";
import { useAdminMode } from "./mode";
import { wireOfflineQueue } from "./offline-queue";

/**
 * Opens admin mode on launch when the admin chose "Open in admin mode" in Account.
 * Off by default, so everyone (admins included) starts on the member app. Runs once
 * per launch and per account; renders nothing.
 */
export function AdminLaunch() {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const loaded = useAdminMode((s) => s.loaded);
  // The launch decision is made once per account and launch: turning the toggle on
  // later in Account never jumps away from the screen the admin is on.
  const decided = useRef<string | null>(null);

  useEffect(() => {
    void useAdminMode.getState().load();
  }, []);

  useEffect(() => {
    if (!userId) {
      useAdminMode.getState().reset();
      return;
    }
    if (!loaded || decided.current === userId) return;
    decided.current = userId;
    const startInAdmin = useAdminMode.getState().startInAdmin;
    // Always learn (quietly) whether this account is an admin, for the Account switch.
    void useAdminMode.getState().check(userId).then((allowed) => {
      // Staff only: send any decisions made offline as soon as there is signal.
      if (allowed) wireOfflineQueue();
      if (allowed && startInAdmin) navigateWhenReady("/admin", `admin-launch:${userId}`);
    });
  }, [userId, loaded]);

  // Coming back to the app asks again (rate-limited in check()), so a role given or
  // taken away while the app was in the background shows up without a restart.
  useEffect(() => {
    if (!userId) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      void useAdminMode.getState().check(userId).then((allowed) => { if (allowed) wireOfflineQueue(); });
    });
    return () => subscription.remove();
  }, [userId]);

  return null;
}
