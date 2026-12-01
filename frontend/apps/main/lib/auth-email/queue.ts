import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  authAdmin, lookupAccount, sendExistingAccountNotice, sendPasswordChanged, sendPasswordReset,
  sendSignupVerification, sendWelcome, type QueueKind,
} from "./service";

/**
 * The overnight queue: auth emails that could not be sent when requested
 * (provider quota, outage, configuration). Each row holds only the recipient
 * and the kind of email; sending issues a fresh code or link, so nothing
 * stored here can sign anybody in.
 *
 * `operator` claims and settles rows: the service role (midnight cron) or a
 * primary administrator's staff session ("Send all"); the database refuses
 * anyone else. Sending itself always uses the service role.
 */

export type QueueRow = { id: number; kind: QueueKind; email: string; attempts: number };
export type QueueResult = "sent" | "retry" | "cancelled" | "superseded";
export type FlushSummary = { claimed: number; sent: number; retry: number; cancelled: number; superseded: number };

const KINDS = new Set<QueueKind>(["verify", "existing", "reset", "invite", "welcome", "changed"]);

export function queueRow(value: unknown): QueueRow | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = Number(row.id);
  if (!Number.isSafeInteger(id) || typeof row.email !== "string" || !KINDS.has(row.kind as QueueKind)) return null;
  return { id, kind: row.kind as QueueKind, email: row.email, attempts: Number(row.attempts) || 0 };
}

/** What to do with one row, given the account as it is now. */
export async function sendQueued(row: QueueRow, db: SupabaseClient = authAdmin()): Promise<QueueResult> {
  const account = await lookupAccount(db, row.email).catch(() => undefined);
  if (account === undefined) return "retry";
  const options = { fromQueue: true };
  switch (row.kind) {
    case "verify": {
      if (!account) return "cancelled";
      if (account.confirmed) return "superseded";
      const out = await sendSignupVerification(db, { id: account.id, email: row.email, name: account.displayName }, options);
      return out.status === "sent" ? "sent" : "retry";
    }
    case "existing": {
      if (!account) return "cancelled";
      const out = await sendExistingAccountNotice(db, { id: account.id, email: row.email, name: account.displayName }, options);
      return out.status === "sent" ? "sent" : "retry";
    }
    case "reset":
    case "invite": {
      if (!account) return "cancelled";
      const out = await sendPasswordReset(db, { id: account.id, email: row.email, name: account.displayName }, row.kind === "invite", options);
      return out.status === "sent" ? "sent" : "retry";
    }
    case "welcome":
      if (!account) return "cancelled";
      return (await sendWelcome(row.email, account.displayName, options)) ? "sent" : "retry";
    case "changed":
      if (!account) return "cancelled";
      return (await sendPasswordChanged(row.email, account.displayName, options)) ? "sent" : "retry";
  }
}

/** Claim and send up to `limit` rows, stopping early when `deadline` (epoch ms) passes. */
export async function flushAuthEmailQueue(operator: SupabaseClient, options: { limit?: number; deadline?: number } = {}): Promise<FlushSummary> {
  const summary: FlushSummary = { claimed: 0, sent: 0, retry: 0, cancelled: 0, superseded: 0 };
  const { data, error } = await operator.rpc("auth_email_queue_claim", { p_limit: options.limit ?? 50 });
  if (error) throw new Error(error.message === "email_queue_forbidden" ? "email_queue_forbidden" : "email_queue_unavailable");
  const rows = (Array.isArray(data) ? data : []).map(queueRow).filter((row): row is QueueRow => row !== null);
  summary.claimed = rows.length;
  for (const row of rows) {
    // Out of time: hand the row straight back so the next run picks it up.
    const result: QueueResult = options.deadline && Date.now() > options.deadline ? "retry" : await sendQueued(row).catch(() => "retry" as const);
    summary[result] += 1;
    await operator.rpc("auth_email_queue_finish", { p_id: row.id, p_result: result, p_error: result === "retry" ? "send_failed" : null }).then(() => undefined, () => undefined);
  }
  return summary;
}
