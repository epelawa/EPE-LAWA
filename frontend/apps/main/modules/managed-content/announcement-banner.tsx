"use client";

import { useEffect, useState } from "react";
import type { ManagedContentRow } from "@epelawa/managed-content";
import { createClient } from "../../lib/supabase.client";

const LOCAL_KEY = "managed-announcement-dismissed";

export function ManagedAnnouncementBanner({ items }: { items: ManagedContentRow[] }) {
  const item = items[0];
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!item) { if (active) setReady(true); return; }
      try {
        const db = createClient();
        const { data } = await db.auth.getSession();
        if (data.session?.user) {
          const result = await db.rpc("managed_content_state_get", { p_content_id: item.id });
          const state = result.data as { state?: string; revision?: number } | null;
          if (active) setVisible(!(state?.state === "dismissed" && state.revision === item.revision));
        } else if (active) {
          setVisible(window.localStorage.getItem(LOCAL_KEY) !== `${item.id}:${item.revision}`);
        }
      } catch {
        if (active) setVisible(window.localStorage.getItem(LOCAL_KEY) !== `${item.id}:${item.revision}`);
      } finally {
        if (active) setReady(true);
      }
    }
    void load();
    return () => { active = false; };
  }, [item?.id, item?.revision]);

  async function mark(state: "dismissed" | "read") {
    if (!item) return;
    try {
      const db = createClient();
      const { data } = await db.auth.getSession();
      if (data.session?.user) await db.rpc("managed_content_mark_state", { p_content_id: item.id, p_state: state });
      else if (state === "dismissed") window.localStorage.setItem(LOCAL_KEY, `${item.id}:${item.revision}`);
      else window.localStorage.removeItem(LOCAL_KEY);
    } catch {
      if (state === "dismissed") window.localStorage.setItem(LOCAL_KEY, `${item.id}:${item.revision}`);
      else window.localStorage.removeItem(LOCAL_KEY);
    }
  }

  if (!ready || !item) return null;
  if (!visible) return <button type="button" className="btn-ghost" onClick={() => { setVisible(true); void mark("read"); }}>Show announcements</button>;
  const firstText = Array.isArray(item.body) ? item.body.find((block) => block?.text)?.text : null;
  return (
    <section className="ep-container ui-panel ui-stack-sm managed-announcement" aria-label="Announcement">
      <p className="ui-meta">Announcement</p>
      <h2>{item.title}</h2>
      {item.subtitle ? <p>{item.subtitle}</p> : null}
      {firstText ? <p>{firstText}</p> : null}
      <div className="ui-actions">
        <button type="button" className="btn-secondary" onClick={() => { setVisible(false); void mark("dismissed"); }}>Dismiss</button>
        {item.action && "label" in item.action ? <a className="ui-text-link" href={item.action.href}>{item.action.label}</a> : null}
      </div>
    </section>
  );
}
