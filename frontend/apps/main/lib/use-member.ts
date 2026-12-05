"use client";

import { useEffect, useState } from "react";

export type MemberState = { ready: boolean; signedIn: boolean; email: string | null };

/**
 * Sign-in state for cached public pages, read in the browser from the local
 * session (no network request) and kept up to date on sign-in and sign-out.
 * Only for display: every server action still checks the real session.
 */
export function useMember(): MemberState {
  const [state, setState] = useState<MemberState>({ ready: false, signedIn: false, email: null });
  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    void import("./supabase.client").then(({ createClient }) => {
      if (!active) return;
      const db = createClient();
      const apply = (session: { user?: { email?: string | null } } | null) => {
        if (active) setState({ ready: true, signedIn: Boolean(session), email: session?.user?.email ?? null });
      };
      void db.auth.getSession().then(({ data }) => apply(data.session)).catch(() => apply(null));
      const { data } = db.auth.onAuthStateChange((_event, session) => apply(session));
      unsubscribe = () => data.subscription.unsubscribe();
    }).catch(() => { if (active) setState({ ready: true, signedIn: false, email: null }); });
    return () => { active = false; unsubscribe(); };
  }, []);
  return state;
}
