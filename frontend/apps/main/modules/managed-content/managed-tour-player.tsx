"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ManagedContentRow } from "@epelawa/managed-content";
import BrandedDialog from "../../components/branded-dialog";
import { createClient } from "../../lib/supabase.client";

type TourState = "started" | "completed" | "skipped";
type TourStep = { title: string; body: string };
type StoredProgress = { revision: number; index: number; state: TourState };

const STATES: TourState[] = ["started", "completed", "skipped"];
const clampIndex = (value: number, length: number) => Math.max(0, Math.min(Math.trunc(value) || 0, length - 1));

export function ManagedTourPlayer({ row }: { row: ManagedContentRow }) {
  const storageKey = useMemo(() => `epe-managed-tour:${row.id}`, [row.id]);
  const steps = useMemo<TourStep[]>(() => {
    const blocks = (Array.isArray(row.body) ? row.body : []).filter((block) => block && typeof block.text === "string" && block.text.trim());
    if (!blocks.length) return [{ title: row.title, body: row.subtitle || "Read this guided tour." }];
    return blocks.map((block) => ({
      title: block.type === "heading" ? block.text.trim() : row.title,
      body: block.text.trim(),
    }));
  }, [row.body, row.title, row.subtitle]);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [state, setState] = useState<TourState | "new">("new");

  const syncServer = useCallback(async (nextState: TourState) => {
    try {
      const db = createClient();
      const { data } = await db.auth.getSession();
      if (!data.session?.user) return;
      await db.rpc("managed_content_mark_state", { p_content_id: row.id, p_state: nextState });
    } catch {}
  }, [row.id]);

  const save = useCallback((nextState: TourState, nextIndex: number, sync: boolean) => {
    const bounded = clampIndex(nextIndex, steps.length);
    setIndex(bounded);
    setState(nextState);
    try {
      const progress: StoredProgress = { revision: row.revision, index: bounded, state: nextState };
      window.localStorage.setItem(storageKey, JSON.stringify(progress));
    } catch {}
    if (sync) void syncServer(nextState);
  }, [row.revision, steps.length, storageKey, syncServer]);

  useEffect(() => {
    let cancelled = false;
    let local: StoredProgress | null = null;
    try {
      const value = JSON.parse(window.localStorage.getItem(storageKey) ?? "null") as StoredProgress | null;
      if (value?.revision === row.revision && STATES.includes(value.state) && Number.isFinite(value.index)) local = value;
    } catch {}
    if (local) {
      setIndex(clampIndex(local.index, steps.length));
      setState(local.state);
    }
    async function loadRemote() {
      try {
        const db = createClient();
        const { data } = await db.auth.getSession();
        if (!data.session?.user || cancelled) return;
        const { data: remote, error } = await db.rpc("managed_content_state_get", { p_content_id: row.id });
        if (error || cancelled) return;
        const value = remote as { state?: string; revision?: number } | null;
        if (value?.revision === row.revision && STATES.includes(value.state as TourState)) setState(value.state as TourState);
      } catch {}
    }
    void loadRemote();
    return () => { cancelled = true; };
  }, [row.id, row.revision, storageKey, steps.length]);

  const start = () => {
    const nextIndex = state === "started" ? index : 0;
    setOpen(true);
    save("started", nextIndex, true);
  };
  const close = () => {
    setOpen(false);
    save(state === "new" ? "started" : state, index, false);
  };
  const next = () => {
    if (index >= steps.length - 1) {
      save("completed", index, true);
      setOpen(false);
      return;
    }
    save("started", index + 1, false);
  };
  const back = () => save("started", index - 1, false);
  const skip = () => {
    save("skipped", index, true);
    setOpen(false);
  };
  const current = steps[clampIndex(index, steps.length)];
  const last = index >= steps.length - 1;
  const label = state === "started" ? "Resume guided tour" : state === "new" ? "Start guided tour" : "Replay guided tour";

  return <div className="ui-stack-sm" data-managed-tour={row.slug} data-tour-state={state}>
    <button type="button" className="btn-secondary" aria-haspopup="dialog" onClick={start}>{label}</button>
    {state === "started" ? <p className="ui-meta">Step {index + 1} of {steps.length} saved on this device.</p> : null}
    <BrandedDialog open={open} onClose={close} title={row.title} description={row.subtitle}>
      <div className="ui-stack" aria-live="polite">
        <p className="ui-meta">Step {index + 1} of {steps.length}</p>
        <h3>{current.title}</h3>
        <p>{current.body}</p>
        <div className="ui-actions">
          <button type="button" className="btn-secondary" onClick={skip}>Skip tour</button>
          {index > 0 ? <button type="button" className="btn-secondary" onClick={back}>Back</button> : null}
          <button type="button" className="btn-primary" data-autofocus onClick={next}>{last ? "Finish" : "Next"}</button>
        </div>
      </div>
    </BrandedDialog>
  </div>;
}
