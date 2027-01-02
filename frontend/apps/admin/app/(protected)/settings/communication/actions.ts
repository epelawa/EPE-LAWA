"use server";
import "server-only";
import { adminRedirect as redirect } from "../../../../lib/admin-redirect";
import { adminHref } from "../../../../lib/admin-path";
import { createStaffClient } from "../../../../lib/supabase";

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function messages(form: FormData, key: string): string[] {
  return text(form, key).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export async function saveCommunicationSettings(form: FormData) {
  const birthday = messages(form, "birthday_messages");
  const checkin = messages(form, "checkin_messages");
  const daily = Number(text(form, "daily_limit"));
  const valid = Number.isSafeInteger(daily) && daily >= 1 && daily <= 50
    && birthday.length >= 1 && birthday.length <= 10 && checkin.length >= 1 && checkin.length <= 10
    && [...birthday, ...checkin].every((message) => message.length <= 500);
  if (!valid) return await redirect(adminHref("/settings/communication?result=invalid"));
  let saved = false;
  try {
    const db = await createStaffClient();
    const { error } = await db.rpc("member_communication_admin_update", {
      p_birthday_enabled: text(form, "birthday_enabled") === "true",
      p_checkin_enabled: text(form, "checkin_enabled") === "true",
      p_daily_limit: daily,
      p_timezone: "Africa/Lagos",
      p_birthday_messages: birthday,
      p_checkin_messages: checkin,
    });
    saved = !error;
  } catch {
    saved = false;
  }
  return await redirect(adminHref(`/settings/communication?result=${saved ? "saved" : "failed"}`));
}
