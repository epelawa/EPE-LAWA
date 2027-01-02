import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  deliverResendMessage,
  MailDeliveryError,
  mailIdempotencyKey,
  outgoingMailConfig,
} from "./auth-mail-hook";
import {
  communicationEmail,
  communicationMessage,
  communicationToken,
  lagosDate,
  type CommunicationKind,
  type CommunicationSettings,
} from "./member-communication-core";
import { absoluteUrl } from "./site";

type ClaimRow = {
  delivery_id: number;
  member_id: string;
  recipient_email: string;
  recipient_name: string | null;
  communication_kind: CommunicationKind;
  for_date: string;
};

export type CommunicationFlushSummary = {
  date: string;
  claimed: number;
  sent: number;
  retry: number;
  cancelled: number;
  disabled: boolean;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).slice(0, 10) : [];
}

async function settings(db: SupabaseClient): Promise<CommunicationSettings> {
  const { data, error } = await db.rpc("member_communication_settings_get");
  if (error) throw new Error("communication_settings_unavailable");
  const value = record(data);
  return {
    birthday_enabled: value.birthday_enabled === true,
    checkin_enabled: value.checkin_enabled === true,
    daily_limit: typeof value.daily_limit === "number" ? value.daily_limit : 50,
    timezone: "Africa/Lagos",
    birthday_messages: strings(value.birthday_messages),
    checkin_messages: strings(value.checkin_messages),
  };
}

function claims(value: unknown): ClaimRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const row = record(entry);
    const kind = row.communication_kind;
    if (typeof row.delivery_id !== "number" || !Number.isSafeInteger(row.delivery_id) || row.delivery_id <= 0
      || typeof row.member_id !== "string" || typeof row.recipient_email !== "string"
      || (kind !== "birthday" && kind !== "checkin") || typeof row.for_date !== "string") return [];
    return [{
      delivery_id: row.delivery_id,
      member_id: row.member_id,
      recipient_email: row.recipient_email,
      recipient_name: typeof row.recipient_name === "string" ? row.recipient_name : null,
      communication_kind: kind,
      for_date: row.for_date,
    }];
  });
}

async function finish(db: SupabaseClient, id: number, result: "sent" | "retry" | "cancelled", providerId: string | null = null, error = "send_failed"): Promise<void> {
  const { error: finishError } = await db.rpc("member_communication_finish", {
    p_id: id,
    p_result: result,
    p_provider_id: providerId,
    p_error: error,
  });
  if (finishError) throw new Error("communication_finish_unavailable");
}

function failureCode(error: unknown): string {
  if (error instanceof MailDeliveryError) return `mail_failed:${error.status || error.stage}:${error.code}`.slice(0, 120);
  return "mail_failed:unknown";
}

export async function flushMemberCommunication(
  db: SupabaseClient,
  options: { date?: string; deadline?: number; fetcher?: typeof fetch; deliver?: typeof deliverResendMessage } = {},
): Promise<CommunicationFlushSummary> {
  const date = options.date ?? lagosDate();
  const current = await settings(db);
  const disabled = !current.birthday_enabled && !current.checkin_enabled;
  const summary: CommunicationFlushSummary = { date, claimed: 0, sent: 0, retry: 0, cancelled: 0, disabled };
  if (disabled) return summary;

  const mail = outgoingMailConfig(process.env);
  const tokenSecret = process.env.COMMUNICATION_UNSUBSCRIBE_SECRET?.trim() || process.env.FORM_RATE_SECRET?.trim() || process.env.CRON_SECRET?.trim();
  if (!tokenSecret || tokenSecret.length < 32) throw new Error("communication_token_config");
  const deadline = options.deadline ?? Date.now() + 270_000;
  const deliver = options.deliver ?? deliverResendMessage;

  for (const kind of ["birthday", "checkin"] as const) {
    if (kind === "birthday" ? !current.birthday_enabled : !current.checkin_enabled) continue;
    const { data, error } = await db.rpc("member_communication_claim", { p_kind: kind, p_date: date, p_limit: 50 });
    if (error) throw new Error("communication_claim_unavailable");
    const rows = claims(data);
    summary.claimed += rows.length;
    for (const row of rows) {
      if (Date.now() > deadline) {
        await finish(db, row.delivery_id, "retry", null, "deadline");
        summary.retry += 1;
        continue;
      }
      const { data: eligible, error: eligibleError } = await db.rpc("member_communication_eligible", {
        p_user: row.member_id,
        p_kind: row.communication_kind,
        p_date: row.for_date,
      });
      if (eligibleError) throw new Error("communication_eligibility_unavailable");
      if (eligible !== true) {
        await finish(db, row.delivery_id, "cancelled", null, "consent_changed");
        summary.cancelled += 1;
        continue;
      }

      const { token, hash } = communicationToken(tokenSecret, row.delivery_id, row.communication_kind);
      const { error: tokenError } = await db.rpc("member_communication_token_ensure", {
        p_delivery_id: row.delivery_id,
        p_kind: row.communication_kind,
        p_token_hash: hash,
      });
      if (tokenError) throw new Error("communication_token_unavailable");
      const unsubscribe = new URL(absoluteUrl("/communication/unsubscribe"));
      unsubscribe.searchParams.set("token", token);
      unsubscribe.searchParams.set("kind", row.communication_kind);
      const messages = row.communication_kind === "birthday" ? current.birthday_messages : current.checkin_messages;
      const content = communicationEmail({
        kind: row.communication_kind,
        message: communicationMessage(messages, row.for_date),
        displayName: row.recipient_name,
        unsubscribeUrl: unsubscribe.toString(),
      });
      try {
        const result = await deliver({
          to: row.recipient_email,
          ...content,
          idempotencyKey: mailIdempotencyKey(row.communication_kind, String(row.delivery_id), row.for_date),
        }, mail, options.fetcher);
        await finish(db, row.delivery_id, "sent", result.id);
        summary.sent += 1;
      } catch (error) {
        await finish(db, row.delivery_id, "retry", null, failureCode(error));
        summary.retry += 1;
      }
    }
  }
  return summary;
}
