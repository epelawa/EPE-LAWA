"use server";

import { revalidatePath } from "next/cache";
import { adminRedirect as redirect } from "../../../../lib/admin-redirect";
import { adminHref } from "../../../../lib/admin-path";
import { createStaffClient } from "../../../../lib/supabase";
import { ACTIONS } from "../../../../lib/chat-moderation";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const PAGE = "/moderation/chats";

function text(form: FormData, key: string, max = 1000): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function uuid(form: FormData, key: string): string | null {
  const value = text(form, key, 64);
  return UUID_RE.test(value) ? value : null;
}

function hours(form: FormData): number | null {
  const value = Number(text(form, "hours", 8));
  return Number.isInteger(value) && value >= 0 && value <= 24 * 365 ? value : null;
}

function int(form: FormData, key: string): number | null {
  const raw = text(form, key, 12);
  if (!raw) return null;
  const value = Number(raw);
  return Number.isInteger(value) ? value : null;
}

/** Runs one staff_chat_* function and comes back to the page with a plain result code. */
async function run(name: string, args: Record<string, unknown>, ok: string, tab: string) {
  let result = ok;
  try {
    const supabase = await createStaffClient();
    const { error } = await supabase.rpc(name, args);
    if (error) result = `error-${/^[a-z_]{3,40}$/.test(error.message) ? error.message : "failed"}`;
  } catch {
    result = "error-failed";
  }
  revalidatePath(adminHref(PAGE));
  return await redirect(adminHref(`${PAGE}?tab=${tab}&result=${result}`));
}

export async function resolveChatReport(form: FormData) {
  const report = uuid(form, "reportId");
  const action = text(form, "action", 40);
  const reason = text(form, "reason");
  if (!report || (action !== "dismiss" && !ACTIONS.has(action)) || reason.length < 3) return await redirect(adminHref(`${PAGE}?tab=reports&result=error-invalid`));
  return await run("staff_chat_report_resolve", { p_report: report, p_action: action, p_reason: reason, p_hours: hours(form) }, action === "dismiss" ? "dismissed" : "actioned", "reports");
}

export async function chatAct(form: FormData) {
  const action = text(form, "action", 40);
  const reason = text(form, "reason");
  const tab = text(form, "tab", 20) || "groups";
  if (!ACTIONS.has(action) || reason.length < 3) return await redirect(adminHref(`${PAGE}?tab=${tab}&result=error-invalid`));
  return await run("staff_chat_act", {
    p_action: action, p_user: uuid(form, "userId"), p_conversation: uuid(form, "conversationId"), p_message: uuid(form, "messageId"),
    p_reason: reason, p_hours: hours(form), p_report: null,
  }, "actioned", tab);
}

export async function updateGeneralGroup(form: FormData) {
  const slow = int(form, "slow_mode_seconds");
  const patch: Record<string, unknown> = {
    title: text(form, "title", 80) || undefined,
    about: text(form, "about", 500),
    rules: text(form, "rules", 4000),
    post_policy: text(form, "post_policy", 10) === "admins" ? "admins" : "all",
    locked: form.get("locked") === "on",
  };
  if (slow !== null) patch.slow_mode_seconds = Math.min(3600, Math.max(0, slow));
  return await run("staff_chat_general_update", { p_patch: patch }, "saved", "general");
}

export async function postAsEpeLawa(form: FormData) {
  const body = text(form, "body", 4000);
  if (!body) return await redirect(adminHref(`${PAGE}?tab=general&result=error-invalid`));
  return await run("staff_chat_post", {
    p_conversation: uuid(form, "conversationId"), p_body: body, p_as_org: form.get("as_org") !== "off",
    p_announce: form.get("announce") === "on", p_pin: form.get("pin") === "on",
  }, "posted", "general");
}

export async function createChannel(form: FormData) {
  const title = text(form, "title", 80);
  if (!title) return await redirect(adminHref(`${PAGE}?tab=general&result=error-invalid`));
  return await run("staff_chat_channel_create", { p_title: title, p_about: text(form, "about", 500), p_photo_key: null }, "created", "general");
}

export async function setWordFilter(form: FormData) {
  const phrase = text(form, "phrase", 80);
  const remove = form.get("remove") === "1";
  if (phrase.length < 2) return await redirect(adminHref(`${PAGE}?tab=safety&result=error-invalid`));
  return await run("staff_chat_word_filter", { p_phrase: phrase, p_action: text(form, "action", 10) === "flag" ? "flag" : "block", p_remove: remove }, remove ? "removed" : "saved", "safety");
}

export async function setChatLimits(form: FormData) {
  const patch: Record<string, number> = {};
  for (const key of ["max_group_members", "max_file_mb", "general_retention_days", "new_account_hours", "new_account_daily_messages", "edit_minutes"]) {
    const value = int(form, key);
    if (value !== null) patch[key] = value;
  }
  return await run("staff_chat_limits_set", { p_patch: patch }, "saved", "safety");
}
