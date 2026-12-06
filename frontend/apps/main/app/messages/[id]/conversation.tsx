"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "../../../components/site-link";
import { createClient } from "../../../lib/supabase.client";
import { publicMediaUrl } from "../../../lib/media";
import { mergeMessages, messageErrorCopy, parseConversationInfo, type ConversationInfo, type DirectMessage } from "../../../lib/member-social";
import styles from "../../members/social.module.css";

const COLUMNS = "id,conversation_id,sender_id,body,created_at,edited_at,deleted_at";
const POLL_MS = 15_000;
const PAGE = 100;

function lastOf(rows: DirectMessage[]): { at: string; id: string } | null {
  const last = rows.at(-1);
  return last ? { at: last.created_at, id: last.id } : null;
}
const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

const dayFormat = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
const timeFormat = new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });

/**
 * A live one-to-one conversation. New messages arrive over a private realtime
 * channel (only the two participants may join "dm:<id>"; payloads carry ids,
 * rows are re-read through RLS) with a 15-second poll as a fallback. Sending,
 * editing and deleting go through dm_* database functions that re-check
 * blocks, message settings and rate limits on every call.
 */
export default function Conversation({ info: initialInfo, initialMessages, userId, hasOlder: initialHasOlder }: { info: ConversationInfo; initialMessages: DirectMessage[]; userId: string; hasOlder: boolean }) {
  const router = useRouter();
  const db = useMemo(() => createClient(), []);
  const [info, setInfo] = useState(initialInfo);
  const [messages, setMessages] = useState(initialMessages);
  const [hasOlder, setHasOlder] = useState(initialHasOlder);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [menuBusy, setMenuBusy] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Catch-up cursor: the newest message loaded by an in-order fetch. Messages
  // fetched one by one (my own send, an edit) do not move it, so a message that
  // arrived just before mine is still picked up by the next catch-up.
  const syncedRef = useRef<{ at: string; id: string } | null>(lastOf(initialMessages));
  const stickToBottom = useRef(true);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = bodyRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);
  useEffect(() => { scrollToBottom(false); }, [scrollToBottom]);
  useEffect(() => { if (stickToBottom.current) scrollToBottom(true); }, [messages.length, scrollToBottom]);

  const markRead = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    // Read only up to what is on screen: a message arriving meanwhile stays unread.
    const through = syncedRef.current?.id;
    if (!through) return;
    await db.rpc("dm_mark_read", { p_conversation_id: info.id, p_through: through });
  }, [db, info.id]);

  const fetchNew = useCallback(async () => {
    let fromPeer = false;
    for (let page = 0; page < 5; page += 1) {
      let request = db.from("dm_messages").select(COLUMNS).eq("conversation_id", info.id).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(PAGE);
      if (syncedRef.current) request = request.gte("created_at", syncedRef.current.at);
      const { data, error: fetchError } = await request;
      if (fetchError) break;
      const rows = (data ?? []) as DirectMessage[];
      if (!rows.length) break;
      syncedRef.current = lastOf(rows);
      setMessages((current) => mergeMessages(current, rows));
      if (rows.some((row) => row.sender_id !== userId)) fromPeer = true;
      if (rows.length < PAGE) break;
    }
    if (fromPeer) void markRead();
  }, [db, info.id, markRead, userId]);

  const refetchOne = useCallback(async (id: string) => {
    const { data } = await db.from("dm_messages").select(COLUMNS).eq("id", id).maybeSingle();
    if (data) setMessages((current) => mergeMessages(current, [data as DirectMessage]));
  }, [db]);

  const refreshInfo = useCallback(async () => {
    const { data } = await db.rpc("dm_conversation_info", { p_conversation_id: info.id });
    const parsed = parseConversationInfo(data);
    if (parsed) setInfo(parsed);
  }, [db, info.id]);

  useEffect(() => {
    void markRead();
    let stopped = false;
    const poll = () => { if (!stopped && document.visibilityState === "visible") { void fetchNew(); void refreshInfo(); } };
    const timer = window.setInterval(poll, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") { poll(); void markRead(); } };
    document.addEventListener("visibilitychange", onVisible);
    let channel: ReturnType<typeof db.channel> | null = null;
    void (async () => {
      try {
        await db.realtime.setAuth();
        if (stopped) return;
        channel = db.channel(`dm:${info.id}`, { config: { private: true } })
          .on("broadcast", { event: "message" }, () => void fetchNew())
          .on("broadcast", { event: "edit" }, (event) => {
            const id = (event.payload as { message_id?: unknown } | undefined)?.message_id;
            if (typeof id === "string") void refetchOne(id);
          })
          .on("broadcast", { event: "read" }, () => void refreshInfo())
          .subscribe();
      } catch { /* polling keeps the conversation current */ }
    })();
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); if (channel) void db.removeChannel(channel); };
  }, [db, fetchNew, info.id, markRead, refetchOne, refreshInfo]);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError("");
    stickToBottom.current = true;
    const { data, error: rpcError } = await db.rpc("dm_send", { p_conversation_id: info.id, p_body: body });
    setSending(false);
    if (rpcError || typeof data !== "string") {
      setError(messageErrorCopy(rpcError?.message));
      if (rpcError?.message && rpcError.message !== "rate_limited") void refreshInfo();
      inputRef.current?.focus();
      return;
    }
    setDraft("");
    await refetchOne(data);
    inputRef.current?.focus();
  };

  const saveEdit = async () => {
    if (!editing) return;
    const body = editing.body.trim();
    if (!body) return;
    const { error: rpcError } = await db.rpc("dm_message_edit", { p_message_id: editing.id, p_body: body });
    if (rpcError) { setError(rpcError.message === "own_message_not_found" ? "Messages can only be edited for 24 hours." : messageErrorCopy(rpcError.message)); return; }
    const id = editing.id;
    setEditing(null);
    await refetchOne(id);
  };

  const remove = async (id: string) => {
    if (!window.confirm("Delete this message for both of you?")) return;
    const { error: rpcError } = await db.rpc("dm_message_delete", { p_message_id: id });
    if (rpcError) { setError("That message could not be deleted."); return; }
    await refetchOne(id);
  };

  const loadOlder = async () => {
    const oldest = messages[0]?.created_at;
    if (!oldest) return;
    stickToBottom.current = false;
    const el = bodyRef.current;
    const previousHeight = el?.scrollHeight ?? 0;
    const { data } = await db.from("dm_messages").select(COLUMNS).eq("conversation_id", info.id).lt("created_at", oldest).order("created_at", { ascending: false }).limit(50);
    const rows = (data ?? []) as DirectMessage[];
    setHasOlder(rows.length === 50);
    setMessages((current) => mergeMessages(current, rows));
    window.requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - previousHeight; });
  };

  const setConversation = async (patch: { p_muted?: boolean; p_hidden?: boolean }) => {
    setMenuBusy(true);
    const { error: rpcError } = await db.rpc("dm_conversation_set", { p_conversation_id: info.id, p_muted: patch.p_muted ?? null, p_hidden: patch.p_hidden ?? null });
    setMenuBusy(false);
    if (rpcError) { setError("That setting could not be saved."); return; }
    if (patch.p_hidden) { router.push("/messages"); router.refresh(); return; }
    void refreshInfo();
  };

  const avatar = publicMediaUrl(info.peer.avatar_key);
  const peerHref = info.peer.handle ? `/members/${info.peer.handle}` : null;
  const lastOwn = [...messages].reverse().find((message) => message.sender_id === userId && !message.deleted_at);
  const seen = Boolean(lastOwn && info.peer_last_read_at && info.peer_last_read_at >= lastOwn.created_at);
  let lastDay = "";

  return <section className={styles.chat} aria-label={`Conversation with ${info.peer.display_name}`}>
    <header className={styles.chatHead}>
      <Link className="btn-ghost" href="/messages" aria-label="Back to messages">←</Link>
      <span className={styles.avatarSm} aria-hidden="true">{avatar ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={avatar} alt="" width={44} height={44} /> : info.peer.display_name.replace(/^@/, "").trim().slice(0, 1).toLocaleUpperCase("en-NG") || "•"}</span>
      <div className={styles.chatHeadMain}>
        <h1 className={styles.rowTitle}>{peerHref ? <Link href={peerHref}>{info.peer.display_name}</Link> : info.peer.display_name}{info.peer.verified ? " ✓" : ""}</h1>
        {info.peer.handle ? <span className={styles.rowSub}>@{info.peer.handle}{info.muted ? " · notifications muted" : ""}</span> : null}
      </div>
      <button type="button" className="btn-ghost" disabled={menuBusy} onClick={() => void setConversation({ p_muted: !info.muted })} aria-pressed={info.muted}>{info.muted ? "🔔 Unmute" : "🔕 Mute"}</button>
      <button type="button" className="btn-ghost" disabled={menuBusy} onClick={() => void setConversation({ p_hidden: true })} title="Hide from your inbox until a new message arrives">Archive</button>
    </header>
    <div className={styles.chatBody} ref={bodyRef} role="log" aria-live="polite" aria-relevant="additions" onScroll={(event) => {
      const el = event.currentTarget;
      stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    }}>
      {hasOlder ? <button type="button" className={`btn-ghost ${styles.older}`} onClick={() => void loadOlder()}>Load earlier messages</button> : null}
      {messages.length === 0 ? <p className={styles.hint}>Say hello 👋 Messages are private between the two of you.</p> : null}
      {messages.map((message) => {
        const own = message.sender_id === userId;
        const day = dayFormat.format(new Date(message.created_at));
        const separator = day !== lastDay ? <span className={styles.day}>{day}</span> : null;
        lastDay = day;
        const canEdit = own && !message.deleted_at && Date.now() - Date.parse(message.created_at) < EDIT_WINDOW_MS;
        return <div key={message.id} style={{ display: "contents" }}>
          {separator}
          <div className={own ? styles.msgOwn : styles.msg}>
            {message.deleted_at ? <span className={styles.msgDeleted}>Message deleted</span>
              : editing?.id === message.id ? <span className={styles.policy}>
                <label className="sr-only" htmlFor={`dm-edit-${message.id}`}>Edit message</label>
                <textarea id={`dm-edit-${message.id}`} className="input" rows={3} maxLength={4000} value={editing.body} onChange={(event) => setEditing({ id: message.id, body: event.target.value })} />
                <span className={styles.actions}><button type="button" className="btn-primary" onClick={() => void saveEdit()} disabled={!editing.body.trim()}>Save</button><button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button></span>
              </span>
              : <span className={styles.msgBody}>{message.body}</span>}
            <span className={styles.msgFoot}>
              {canEdit && editing?.id !== message.id ? <><button type="button" className={styles.msgTool} onClick={() => setEditing({ id: message.id, body: message.body })}>Edit</button><button type="button" className={styles.msgTool} onClick={() => void remove(message.id)}>Delete</button></> : null}
              {message.edited_at && !message.deleted_at ? <span>edited</span> : null}
              <time dateTime={message.created_at}>{timeFormat.format(new Date(message.created_at))}</time>
            </span>
          </div>
        </div>;
      })}
      {seen ? <span className={styles.seen}>Seen</span> : null}
    </div>
    {info.send_block ? <p className={styles.blockNote} role="status">{messageErrorCopy(info.send_block)}{peerHref && info.send_block === "blocked" && info.blocked_by_me ? <> <Link className="ui-text-link" href={peerHref}>Manage on their profile</Link>.</> : null}</p>
      : <form className={styles.composer} onSubmit={(event) => { event.preventDefault(); void send(); }}>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        <div className={styles.composerRow}>
          <label className="sr-only" htmlFor="dm-body">Message</label>
          <textarea ref={inputRef} id="dm-body" className="input" rows={1} maxLength={4000} placeholder="Write a message…" value={draft} readOnly={sending}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
              event.preventDefault();
              void send();
            }} />
          <button type="submit" className="btn-primary" disabled={sending || !draft.trim()}>{sending ? "Sending…" : "Send"}</button>
        </div>
      </form>}
  </section>;
}
