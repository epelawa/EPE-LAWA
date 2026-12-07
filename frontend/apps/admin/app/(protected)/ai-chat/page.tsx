import type { Metadata } from "next";
import Link from "../../../components/admin-link";
import { EmptyPanel, Notice, PageFrame, PageIntro, Panel, StatusBadge, SubmitButton, buttonClassName } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { adminHref } from "../../../lib/admin-path";
import { cancelAdminChatAction, clearAdminChat, confirmAdminChatAction, sendAdminChat, toggleAdminChatAutoConfirm } from "../../../lib/ai-chat-actions";
import { CONFIRM_ABOVE_ITEMS, MAX_ITEMS_PER_PLAN, CONFIRM_EXPIRES_MINUTES } from "../../../lib/ai-chat-plan";
import { formAdminClient } from "../../../../main/lib/form-server";
import { AiPendingStatus } from "../../../components/ai-pending-status";
import styles from "./ai-chat.module.css";

export const metadata: Metadata = { title: "AI chat", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
// The AI may take a while to answer on the free models.
export const maxDuration = 60;

type Message = { id: string; role: "admin" | "ai"; content: string; action_id: string | null; model: string | null; created_at: string };
type Action = { id: string; status: string; needs_confirm: boolean; created_at: string };

const RESULTS: Record<string, { tone: "neutral" | "success" | "warning" | "danger"; text: string }> = {
  denied: { tone: "danger", text: "Only the owner and Super admins can use the AI chat." },
  empty: { tone: "warning", text: "Type an instruction or a question first." },
  unavailable: { tone: "danger", text: "The AI chat is unavailable right now (server key missing). Nothing was changed." },
  stale: { tone: "warning", text: "That plan was already confirmed, cancelled or expired." },
  cleared: { tone: "neutral", text: "The conversation was cleared. Pending plans were cancelled." },
  "auto-on": { tone: "warning", text: "Auto-run is ON — publishing and bulk edits run immediately. Deletes and member removal still wait for your Confirm. Each run is recorded in the audit." },
  "auto-off": { tone: "success", text: "Auto-run is OFF — deletes, publishing and bulk actions wait for your Confirm again." },
};

const EXAMPLES = [
  "Collate last week's published news and publish the roundup",
  "Delete article 1A2B3C4D",
  "Edit article 1A2B3C4D: make the headline shorter",
  "Reply to EPE-AB12CD to say we have fixed it, and mark it resolved",
  "Delete the member account someone@example.com",
];

const time = new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", hour: "numeric", minute: "2-digit", hour12: true, day: "numeric", month: "short" });

/** Action-run lines (✓ / ✗ / • / ⚠) render as coloured result rows inside the bubble. */
function contentLines(content: string) {
  return content.split("\n").map((line, index) => {
    if (line.startsWith("✓ ")) return { key: index, tone: "ok", text: line.slice(2) };
    if (line.startsWith("✗ ")) return { key: index, tone: "bad", text: line.slice(2) };
    if (line.startsWith("• ") || line.startsWith("⚠ ")) return { key: index, tone: "note", text: line.replace(/^[•⚠]\s*/, "") };
    return { key: index, tone: null, text: line };
  });
}

/** Admin ↔ AI chat (owner brief, turn 26): owner and Super admins only, Epe Division content only. */
export default async function AiChatPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const db = await createStaffClient();
  const access = await db.rpc("staff_full_admin");
  if (access.error || access.data !== true) {
    return <PageFrame><PageIntro title="AI chat" description="Talk to the AI about articles and support tickets." />
      <EmptyPanel title={access.error ? "Access could not be verified" : "Owner and Super admins only"} description="The AI chat is for the owner and Super admins." actions={<Link href={adminHref("/")}>Back to dashboard</Link>} />
    </PageFrame>;
  }
  const { result } = await searchParams;
  const { data: auth } = await db.auth.getUser();
  let messages: Message[] = [];
  let actions = new Map<string, Action>();
  let loadFailed = false;
  let autoConfirm = false;
  try {
    const svc = formAdminClient();
    const pref = await svc.from("ai_admin_chat_prefs").select("auto_confirm").eq("admin_id", auth.user?.id ?? "").maybeSingle();
    if (!pref.error) autoConfirm = (pref.data as { auto_confirm?: boolean } | null)?.auto_confirm === true;
    const read = await svc.from("ai_admin_chat_messages").select("id,role,content,action_id,model,created_at").eq("admin_id", auth.user?.id ?? "").order("created_at", { ascending: false }).limit(60);
    if (read.error) loadFailed = true;
    messages = ((read.data ?? []) as Message[]).reverse();
    const ids = [...new Set(messages.map((message) => message.action_id).filter((id): id is string => Boolean(id)))];
    if (ids.length) {
      const acts = await svc.from("ai_admin_chat_actions").select("id,status,needs_confirm,created_at").in("id", ids);
      actions = new Map(((acts.data ?? []) as Action[]).map((action) => [action.id, action]));
    }
  } catch {
    loadFailed = true;
  }
  // Only the newest message tied to a pending plan shows the Confirm button.
  const lastForAction = new Map<string, string>();
  for (const message of messages) if (message.action_id) lastForAction.set(message.action_id, message.id);
  const notice = result ? RESULTS[result] : undefined;

  return <PageFrame className="ui-stack">
    <PageIntro title="AI chat" description={<>Ask the AI to work on EPE LAWA&apos;s articles (by article ID, shown in the <Link href={adminHref("/newsroom")} className="ui-text-link">newsroom</Link>), support tickets (by number, EPE-XXXXXX) and member accounts (by exact email). It publishes, unpublishes, deletes, edits and replies — exactly as asked. Deletes always wait for your Confirm. With <strong>Auto-run on</strong> publishing and bulk edits run immediately; otherwise publishing and anything touching more than {CONFIRM_ABOVE_ITEMS} items also wait. At most {MAX_ITEMS_PER_PLAN} items per request.</>}
      actions={messages.length ? <form action={clearAdminChat}><SubmitButton className={buttonClassName("secondary")} pendingLabel="Clearing…">Clear conversation</SubmitButton></form> : undefined} />
    {notice ? <Notice tone={notice.tone} role={notice.tone === "danger" ? "alert" : "status"}>{notice.text}</Notice> : null}
    {loadFailed ? <Notice tone="danger" role="alert">The conversation could not be loaded. Sending still works.</Notice> : null}
    <Panel className={styles.chat}>
      <div className={styles.chatHead}>
        <span className={styles.avatar} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4L12 3Z" /><path d="M19 14l.9 2.3L22 17l-2.1.7L19 20l-.9-2.3L16 17l2.1-.7L19 14Z" /></svg>
        </span>
        <div className={styles.chatHeadText}>
          <strong>EPE LAWA assistant</strong>
          <span>{autoConfirm ? "Auto-run on · deletes still ask first" : "Auto-run off · asks before risky actions"}</span>
        </div>
        <form action={toggleAdminChatAutoConfirm}><SubmitButton className={buttonClassName(autoConfirm ? "danger" : "secondary")} pendingLabel="Switching…" aria-pressed={autoConfirm}>{autoConfirm ? "Auto-run ON" : "Auto-run OFF"}</SubmitButton></form>
      </div>
      <ol className={styles.log} aria-label="Conversation with the AI">
        {!messages.length ? <li className={`${styles.bubble} ${styles.ai}`}>Hello! I publish, unpublish, delete and edit articles by ID, reply to and update support tickets by number, and remove member accounts by email — for Epe Division content only. {autoConfirm ? "Auto-run is on: publishing and edits run straight away; deletes still wait for your Confirm." : "Deletes, publishing and bulk actions wait for your Confirm."} What would you like me to do?</li> : null}
        {messages.map((message) => {
          const action = message.action_id ? actions.get(message.action_id) : undefined;
          const pending = action?.status === "pending" && lastForAction.get(action.id) === message.id;
          const expired = pending && Date.now() - Date.parse(action.created_at) > CONFIRM_EXPIRES_MINUTES * 60_000;
          return <li key={message.id} className={`${styles.bubble} ${message.role === "admin" ? styles.me : styles.ai}`}>
            <span className={styles.who}>{message.role === "admin" ? "You" : "AI"} · <time dateTime={message.created_at}>{time.format(new Date(message.created_at))}</time>{message.model ? <> · <span className={styles.model}>{message.model}</span></> : null}</span>
            <span className={styles.text}>{contentLines(message.content).map((part) => part.tone
              ? <span key={part.key} className={`${styles.line} ${part.tone === "ok" ? styles.lineOk : part.tone === "bad" ? styles.lineBad : styles.lineNote}`}>{part.text}</span>
              : <span key={part.key}>{part.text}</span>)}
            </span>
            {pending && !expired ? <span className={styles.confirm}>
              <form action={confirmAdminChatAction}><input type="hidden" name="actionId" value={action.id} /><SubmitButton className={buttonClassName("danger")} pendingLabel="Running…">Confirm</SubmitButton></form>
              <form action={cancelAdminChatAction}><input type="hidden" name="actionId" value={action.id} /><SubmitButton className={buttonClassName("secondary")} pendingLabel="Cancelling…">Cancel</SubmitButton></form>
            </span> : null}
            {expired ? <StatusBadge tone="warning">Expired — ask again</StatusBadge> : null}
            {action && !pending && action.needs_confirm && message.role === "ai" && lastForAction.get(action.id) === message.id && action.status !== "pending" ? <StatusBadge tone={action.status === "done" ? "success" : action.status === "cancelled" || action.status === "expired" ? "neutral" : "warning"}>{action.status}</StatusBadge> : null}
          </li>;
        })}
      </ol>
      <span id="latest" />
      <div className={styles.composer}>
        <form action={sendAdminChat} className={styles.form}>
          <label htmlFor="ai-chat-message" className="sr-only">Message to the AI</label>
          <textarea id="ai-chat-message" name="message" rows={2} minLength={2} maxLength={2000} required placeholder={autoConfirm ? "Tell me anything — I run it immediately…" : "e.g. Unpublish article 1A2B3C4D, or reply to EPE-AB12CD…"} />
          <SubmitButton className={styles.send} pendingLabel="Working…">Send</SubmitButton>
          <AiPendingStatus className="ui-meta" />
        </form>
        <div className={styles.examples}>
          <span className="ui-meta">One tap:</span>
          {EXAMPLES.map((example) => <form key={example} action={sendAdminChat}><input type="hidden" name="message" value={example} /><button type="submit" className={styles.exampleChip}>{example}</button></form>)}
        </div>
      </div>
    </Panel>
  </PageFrame>;
}
