"use client";

import { useEffect } from "react";
import type { ManagedContentKind } from "@epelawa/managed-content";
import { createClient } from "../../lib/supabase.client";

export function ManagedContentStateSync({ id, kind, revision }: { id: string; kind: ManagedContentKind; revision: number }) {
  useEffect(() => {
    let cancelled = false;
    async function sync() {
      const db = createClient();
      const { data } = await db.auth.getSession();
      if (!data.session?.user || cancelled) return;
      const current = await db.rpc("managed_content_state_get", { p_content_id: id });
      if (current.error || cancelled) return;
      const state = current.data as { state?: string; revision?: number } | null;
      if (state?.revision === revision && state.state && state.state !== "dismissed") return;
      await db.rpc("managed_content_mark_state", {
        p_content_id: id,
        p_state: kind === "tour" ? "started" : "read",
      });
    }
    void sync().catch(() => undefined);
    return () => { cancelled = true; };
  }, [id, kind, revision]);
  return null;
}
