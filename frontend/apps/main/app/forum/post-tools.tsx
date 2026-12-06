"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { buildQuote } from "../../lib/member-social";
import { editOwnPost, type EditFormState } from "./actions";
import styles from "./forum.module.css";

export const QUOTE_EVENT = "epe:forum-quote";

/** Puts a short quote of this message into the reply composer (same format as the app). */
export function QuoteButton({ author, body }: { author: string; body: string }) {
  return <button type="button" className={styles.postTool} onClick={() => {
    window.dispatchEvent(new CustomEvent(QUOTE_EVENT, { detail: buildQuote(author, body) }));
  }}>Quote</button>;
}

const initialEdit: EditFormState = { status: "idle", message: "", attempt: 0 };

/** Inline editor for the member's own message; the draft survives a failed save. */
export function PostEditor({ postId, threadSlug, body }: { postId: string; threadSlug: string; body: string }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(body);
  const [state, action, pending] = useActionState(editOwnPost, initialEdit);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
  useEffect(() => { if (state.status === "saved") setOpen(false); }, [state]);
  if (!open) return <button type="button" className={styles.postTool} onClick={() => { setDraft(body); setOpen(true); }}>Edit</button>;
  return <form action={action} className={styles.editForm} aria-busy={pending}>
    <input type="hidden" name="post_id" value={postId} />
    <input type="hidden" name="thread_slug" value={threadSlug} />
    <label className="sr-only" htmlFor={`edit-${postId}`}>Edit your message</label>
    <textarea ref={inputRef} id={`edit-${postId}`} name="body" className={styles.composerInput} rows={4} maxLength={20000} required value={draft} readOnly={pending} onChange={(event) => setDraft(event.target.value)} />
    {state.status === "error" ? <p className={styles.composerError} role="alert">{state.message}</p> : null}
    <span className={styles.editActions}>
      <button type="submit" className="btn-primary" disabled={pending || !draft.trim() || draft.trim() === body.trim()}>{pending ? "Saving…" : "Save"}</button>
      <button type="button" className="btn-ghost" disabled={pending} onClick={() => setOpen(false)}>Cancel</button>
    </span>
  </form>;
}
