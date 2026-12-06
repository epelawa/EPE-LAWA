"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "../../../components/site-link";
import { createClient } from "../../../lib/supabase.client";
import { FOLLOW_ERROR_COPY, MESSAGE_POLICIES, messageErrorCopy, type MemberProfileCard, type MessagePolicy } from "../../../lib/member-social";
import styles from "../social.module.css";

/**
 * Follow / Message / Block for another member, or profile settings on your own
 * card. Every write goes through a database function (or the member_blocks
 * own-row rules) that derives the actor from the session; the page only shows
 * the confirmed result.
 */
export default function MemberActions({ card }: { card: MemberProfileCard }) {
  const router = useRouter();
  const [following, setFollowing] = useState(card.viewer_follows);
  const [followers, setFollowers] = useState(card.followers);
  const [busy, setBusy] = useState<"" | "follow" | "message" | "block" | "policy">("");
  const [error, setError] = useState("");
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [policy, setPolicy] = useState<MessagePolicy>(card.message_policy ?? "everyone");
  const [policySaved, setPolicySaved] = useState(false);
  const signedOut = card.message_block === "sign_in";
  const next = encodeURIComponent(`/members/${card.handle}`);

  const stats = <ul className={styles.stats}>
    <li><Link href={`/members/${card.handle}/connections?list=followers`}><strong>{followers}</strong> {followers === 1 ? "follower" : "followers"}</Link></li>
    <li><Link href={`/members/${card.handle}/connections?list=following`}><strong>{card.following}</strong> following</Link></li>
    <li><span><strong>{card.threads}</strong> {card.threads === 1 ? "discussion" : "discussions"}</span></li>
    <li><span><strong>{card.posts}</strong> {card.posts === 1 ? "message" : "messages"}</span></li>
    {card.answers ? <li><span><strong>{card.answers}</strong> {card.answers === 1 ? "answer" : "answers"} chosen</span></li> : null}
  </ul>;

  if (card.is_self) {
    const savePolicy = async (value: MessagePolicy) => {
      setBusy("policy"); setError(""); setPolicySaved(false);
      const previous = policy;
      setPolicy(value);
      const { error: rpcError } = await createClient().rpc("member_message_policy_set", { p_policy: value });
      setBusy("");
      if (rpcError) { setPolicy(previous); setError("Your message setting could not be saved. Please try again."); }
      else setPolicySaved(true);
    };
    return <>
      {stats}
      <div className={styles.actions}>
        <Link className="btn-primary" href="/dashboard?tab=profile">Edit profile</Link>
        <Link className="btn-secondary" href="/messages">Your messages</Link>
        <Link className="btn-ghost" href="/forum/following">Following feed</Link>
      </div>
      <div className={styles.policy}>
        <label className="label" htmlFor="message-policy">Who can message you</label>
        <select id="message-policy" className="input" value={policy} disabled={busy === "policy"} onChange={(event) => void savePolicy(event.target.value as MessagePolicy)}>
          {MESSAGE_POLICIES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <p className={styles.hint} role="status">{policySaved ? "Saved. " : ""}{MESSAGE_POLICIES.find((option) => option.value === policy)?.hint}</p>
      </div>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
    </>;
  }

  if (signedOut) {
    return <>
      {stats}
      <div className={styles.actions}>
        <Link className="btn-primary" href={`/login?next=${next}`}>Sign in to follow</Link>
        <Link className="btn-secondary" href={`/login?next=${next}`}>Sign in to message</Link>
      </div>
    </>;
  }

  const toggleFollow = async () => {
    setBusy("follow"); setError("");
    const previous = { following, followers };
    setFollowing(!following);
    setFollowers(Math.max(0, followers + (following ? -1 : 1)));
    const { data, error: rpcError } = await createClient().rpc("member_follow_toggle", { p_user_id: card.user_id });
    setBusy("");
    if (rpcError || typeof data !== "boolean") {
      setFollowing(previous.following); setFollowers(previous.followers);
      setError(FOLLOW_ERROR_COPY[rpcError?.message ?? ""] ?? "That could not be saved. Please try again.");
      return;
    }
    setFollowing(data);
    setFollowers(previous.followers + (data === previous.following ? 0 : data ? 1 : -1));
  };

  const openConversation = async () => {
    setBusy("message"); setError("");
    const { data, error: rpcError } = await createClient().rpc("dm_open", { p_user_id: card.user_id });
    if (rpcError || typeof data !== "string") { setBusy(""); setError(messageErrorCopy(rpcError?.message)); return; }
    router.push(`/messages/${data}`);
  };

  const setBlocked = async (block: boolean) => {
    setBusy("block"); setError("");
    const db = createClient();
    const { data: { session } } = await db.auth.getSession();
    const me = session?.user?.id;
    if (!me) { setBusy(""); setError("Your session ended. Sign in again."); return; }
    const result = block
      ? await db.from("member_blocks").insert({ blocker_id: me, blocked_id: card.user_id })
      : await db.from("member_blocks").delete().eq("blocker_id", me).eq("blocked_id", card.user_id);
    setBusy("");
    setConfirmBlock(false);
    if (result.error && result.error.code !== "23505") { setError(block ? "This member could not be blocked. Please try again." : "This member could not be unblocked. Please try again."); return; }
    router.refresh();
  };

  return <>
    {stats}
    <div className={styles.actions}>
      {card.viewer_blocked ? null : <button type="button" className={following ? `btn-secondary ${styles.following}` : "btn-primary"} aria-pressed={following} disabled={busy !== ""} onClick={() => void toggleFollow()}>
        {busy === "follow" ? "Saving…" : following ? "✓ Following" : card.follows_viewer ? "Follow back" : "Follow"}
      </button>}
      {card.message_block === null ? <button type="button" className="btn-secondary" disabled={busy !== ""} onClick={() => void openConversation()}>{busy === "message" ? "Opening…" : "💬 Message"}</button> : null}
      {card.viewer_blocked
        ? <button type="button" className="btn-ghost" disabled={busy !== ""} onClick={() => void setBlocked(false)}>{busy === "block" ? "Unblocking…" : "Unblock"}</button>
        : <button type="button" className="btn-ghost" disabled={busy !== ""} onClick={() => setConfirmBlock(true)}>Block</button>}
    </div>
    {card.message_block && card.message_block !== "blocked" ? <p className={styles.hint}>{messageErrorCopy(card.message_block)}</p> : null}
    {card.viewer_blocked ? <p className={styles.hint}>You blocked this member. You won't see each other's messages, and neither of you can follow or message the other.</p> : null}
    {confirmBlock ? <div className={styles.confirm} role="alertdialog" aria-labelledby="block-title">
      <strong id="block-title">Block @{card.handle}?</strong>
      <p className={styles.hint}>They won't be able to message you or follow you, any follows between you end, and their forum messages are hidden for you in the app. They are not told.</p>
      <div className={styles.actions}>
        <button type="button" className="btn-primary" disabled={busy !== ""} onClick={() => void setBlocked(true)}>{busy === "block" ? "Blocking…" : "Block"}</button>
        <button type="button" className="btn-ghost" onClick={() => setConfirmBlock(false)}>Cancel</button>
      </div>
    </div> : null}
    {error ? <p className={styles.error} role="alert">{error}</p> : null}
  </>;
}
