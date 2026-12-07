"use server";

import { revalidatePath } from "next/cache";
import { refreshPublic } from "../../../lib/public-refresh";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";

const UUID_RE = /^[0-9a-f-]{36}$/i;

async function finish(status: "assigned" | "removed" | "denied" | "invalid" | "failed" | "partial"): Promise<never> {
  revalidatePath(adminHref("/ads"));
  refreshPublic("ads");
  return await redirect(adminHref(`/ads?ads=${status}`));
}

export async function assignAds(form: FormData): Promise<void> {
  const ids = form.getAll("featured").filter((v): v is string => typeof v === "string" && UUID_RE.test(v)).slice(0, 12);
  if (ids.length === 0) return await finish("invalid");
  let assigned = 0;
  let failure = false;
  const db = await createStaffClient();
  try {
    // New picks go after the current line-up so two ads never share a number.
    const { data: last } = await db.from("business_ad_slots").select("position").lt("position", 500).order("position", { ascending: false }).limit(1);
    const start = Math.min(480, ((last as { position: number }[] | null)?.[0]?.position ?? -1) + 1);
    for (const [index, id] of ids.entries()) {
      const { error } = await db.rpc("business_ad_assign", { p_business_id: id, p_position: start + index, p_active: true });
      if (!error) assigned += 1;
      else failure = true;
    }
  } catch {
    return await finish("failed");
  }
  if (!failure && assigned === ids.length) return await finish("assigned");
  if (assigned > 0) return await finish("partial");
  return await finish("denied");
}

export async function updateAdSlot(form: FormData): Promise<void> {
  const businessId = form.get("business_id");
  const position = Number(form.get("position"));
  const active = form.get("is_active") === "on";
  if (typeof businessId !== "string" || !UUID_RE.test(businessId) || !Number.isSafeInteger(position) || position < 0 || position > 999) return await finish("invalid");
  let error: boolean;
  const db = await createStaffClient();
  try {
    const written = await db.rpc("business_ad_assign", { p_business_id: businessId, p_position: position, p_active: active });
    error = Boolean(written.error);
  } catch {
    return await finish("failed");
  }
  return await finish(error ? "denied" : "assigned");
}

export async function removeAd(form: FormData): Promise<void> {
  const slotId = form.get("slot_id");
  if (typeof slotId !== "string" || !UUID_RE.test(slotId)) return await finish("invalid");
  let error: boolean;
  const db = await createStaffClient();
  try {
    const written = await db.rpc("business_ad_remove", { p_slot_id: slotId });
    error = Boolean(written.error);
    if (!error) {
      // The line-up stays gapless: every remaining slot is renumbered from zero
      // in its current order, so the public carousel never shows stale positions.
      const { data: remaining } = await db.from("business_ad_slots").select("business_id,position,is_active").order("position").order("created_at").limit(24);
      for (const [index, slot] of ((remaining ?? []) as { business_id: string; is_active: boolean }[]).entries()) {
        if (slot.business_id) await db.rpc("business_ad_assign", { p_business_id: slot.business_id, p_position: index, p_active: slot.is_active });
      }
    }
  } catch {
    return await finish("failed");
  }
  return await finish(error ? "denied" : "removed");
}
