import { create } from "zustand";
import * as SecureStore from "expo-secure-store";
import { withTimeout } from "../lib/with-timeout";
import type { Session, Subscription } from "@supabase/supabase-js";
import { rows, supabase } from "../lib/supabase";
import { publicMediaUrl } from "../lib/media";
import { releaseMemberDevice } from "../features/notifications/service";
import { sessionExpiredByInactivity, touchActive, watchActivity } from "../features/auth/session-policy";

/**
 * Guest-first auth: the app opens without an account; `session` is null for
 * guests and protected actions hand off to sign-in preserving intent.
 * Sessions rest in SecureStore (see lib/supabase.ts).
 */
export type MemberProfile = {
  user_id: string;
  handle: string | null;
  display_name: string | null;
  avatar_key: string | null;
  bio?: string | null;
  is_verified: boolean | null;
};

type AuthStore = {
  ready: boolean;
  session: Session | null;
  profile: MemberProfile | null;
  /** Route a guest was trying to reach; restored after sign-in. */
  pendingIntent: string | null;
  init: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  setPendingIntent: (intent: string) => void;
  consumePendingIntent: () => string | null;
};

let subscription: Subscription | null = null;

/**
 * Sign-out (loaded on demand so the crypto code stays out of the launch path).
 * The phone stays the same chat device: keys and saved chats stay sealed on it,
 * so signing back in shows every chat at once (T135). Another account signing
 * in wipes them first (claimChats); deleting the account wipes them for good.
 */
async function wipeChats(): Promise<void> {
  try {
    const { clearOutbox } = await import("../features/chat/outbox");
    clearOutbox();
    await import("../features/chat/resend").then((m) => m.clearResendState()).catch(() => undefined);
    const { parkChatsOnDevice } = await import("../features/chat/engine");
    await parkChatsOnDevice();
    // The saved chat-backup key, the app lock PIN and the personal offline cache belong to this sign-in too.
    await import("../features/chat/backup").then((m) => m.forgetBackupKey()).catch(() => undefined);
    await import("../features/security/app-lock").then((m) => m.disableAppLock()).catch(() => undefined);
  } catch {
    /* nothing stored, or already wiped */
  }
}

/** A member signed in: chats left on this phone by a different account are wiped before anything opens. */
async function claimChats(userId: string): Promise<void> {
  try {
    const { claimChatsFor } = await import("../features/chat/engine");
    await claimChatsFor(userId);
  } catch {
    /* nothing stored */
  }
}

export const useAuth = create<AuthStore>((set, get) => ({
  ready: false,
  session: null,
  profile: null,
  pendingIntent: null,
  init: async () => {
    const db = supabase();
    if (!subscription) {
      subscription = db.auth.onAuthStateChange((_event, session) => {
        const previous = get().session?.user.id;
        const changed = session?.user.id !== previous;
        // Signed out or a different account: drop everything cached for the
        // previous person (admin lists, drafts, inbox) so the next account on
        // this phone never sees it. Public screens simply load again.
        if (changed && previous) void import("../lib/query-client").then(({ queryClient }) => queryClient.clear()).catch(() => undefined);
        // Signed out in any way (here, "sign out everywhere", an ended session) or a different account:
        // nothing stays in memory; the sealed chats stay for this member only (claimChats checks).
        if (changed && previous) void wipeChats();
        if (session && changed) void claimChats(session.user.id);
        set({ session, ready: true, ...(changed ? { profile: null } : {}) });
        if (session && changed) void get().refreshProfile();
      }).data.subscription;
    }
    // getSession() refreshes an expired token over the network and can hang
    // on a weak signal: never hold the launch screen for it. If it is slow the
    // app opens as a guest and onAuthStateChange signs the member in moments later.
    // 7 days without opening the app ends the session on this phone (session-policy-core.ts).
    if (await sessionExpiredByInactivity()) {
      await db.auth.signOut({ scope: "local" }).catch(() => undefined);
    }
    touchActive();
    watchActivity();
    const result = await withTimeout(db.auth.getSession().then((r) => r.data.session ?? null), 4000, undefined);
    if (result === undefined) {
      set({ ready: true });
      return;
    }
    set({ session: result, ready: true });
    if (result) void claimChats(result.user.id);
    if (result) void get().refreshProfile();
  },
  refreshProfile: async () => {
    const userId = get().session?.user.id;
    if (!userId) return;
    try {
      const [profile] = await rows<MemberProfile>(
        "member_profile",
        supabase().from("profiles").select("user_id,handle,display_name,avatar_key,bio,is_verified").eq("user_id", userId).limit(1),
      );
      if (get().session?.user.id === userId) set({ profile: profile ?? null });
    } catch {
      /* the profile header falls back to the email */
    }
  },
  signOut: async () => {
    try {
      // Personal alerts must stop reaching this phone once the member signs out.
      await releaseMemberDevice(get().session);
      // Chats leave memory; their sealed copy stays for this member (same phone next time).
      await wipeChats();
      // Older builds kept an admin step-up token here; admin mode no longer uses one.
      await SecureStore.deleteItemAsync("epelawa.admin-step-up.v1").catch(() => undefined);
      await supabase().auth.signOut({ scope: "local" });
    } finally {
      set({ session: null, profile: null });
    }
  },
  setPendingIntent: (intent) => set({ pendingIntent: intent }),
  consumePendingIntent: () => {
    const intent = get().pendingIntent;
    if (intent) set({ pendingIntent: null });
    return intent;
  },
}));

export function memberEmail(session: Session | null): string | null {
  return session?.user?.email ?? null;
}

/** Signed in with Google (a linked Google identity): admin mode never asks these accounts for a password. */
export function signsInWithGoogle(session: Session | null): boolean {
  const user = session?.user;
  if (!user) return false;
  const meta = (user.app_metadata ?? {}) as { provider?: unknown; providers?: unknown };
  const providers = [
    ...(Array.isArray(meta.providers) ? meta.providers : []),
    meta.provider,
    ...(user.identities ?? []).map((identity) => identity.provider),
  ];
  return providers.some((provider) => typeof provider === "string" && provider.toLowerCase() === "google");
}

export function memberName(session: Session | null, profile: MemberProfile | null): string {
  return profile?.display_name || profile?.handle || session?.user?.email?.split("@")[0] || "Member";
}

/**
 * The member's photo for avatars everywhere (home header, tab bar, account):
 * the uploaded profile photo first, then the photo from their Google sign-in.
 */
export function memberAvatarUrl(session: Session | null, profile: MemberProfile | null): string | null {
  const uploaded = publicMediaUrl(profile?.avatar_key);
  if (uploaded) return uploaded;
  const meta = (session?.user?.user_metadata ?? {}) as Record<string, unknown>;
  const google = typeof meta.avatar_url === "string" ? meta.avatar_url : typeof meta.picture === "string" ? meta.picture : null;
  return google && /^https:\/\//.test(google) ? google : null;
}
