"use server";

import { revalidatePath } from "next/cache";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const CODE_RE = /^[A-Z0-9_-]{3,24}$/;

type Result = "saved" | "denied" | "invalid" | "failed" | "duplicate";

async function finish(result: Result, tab: string): Promise<never> {
  revalidatePath(adminHref("/listings"));
  return await redirect(adminHref(`/listings?tab=${tab}&result=${result}`));
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/** Naira typed by staff ("25000" or "25,000.50") to kobo; null when blank or not a number. */
function kobo(value: string): number | null {
  if (!value) return null;
  const naira = Number(value.replace(/[,\s₦]/g, ""));
  if (!Number.isFinite(naira) || naira < 0 || naira > 1_000_000_000) return null;
  return Math.round(naira * 100);
}

/** A WAT date-time from <input type="datetime-local"> as an ISO instant (the server's WAT clock is the truth). */
function watInstant(value: string): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+01:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function save(kind: "plan" | "addon" | "promo", row: Record<string, unknown>, tab: string): Promise<never> {
  let failure: { code?: string; message?: string } | null;
  try {
    const db = await createStaffClient();
    const { error } = await db.rpc("staff_listing_catalog_save", { p_kind: kind, p_row: row });
    failure = error;
  } catch {
    return await finish("failed", tab);
  }
  if (!failure) return await finish("saved", tab);
  if (failure.code === "42501" || failure.message === "not_allowed") return await finish("denied", tab);
  if (failure.code === "23505") return await finish("duplicate", tab);
  return await finish("invalid", tab);
}

export async function createPromo(form: FormData): Promise<void> {
  const code = text(form, "code").toUpperCase();
  const percent = text(form, "percent_off");
  const amount = kobo(text(form, "amount_off"));
  const maxUses = text(form, "max_uses");
  const percentOff = percent ? Number(percent) : null;
  if (!CODE_RE.test(code)) return await finish("invalid", "promos");
  if ((percentOff === null) === (amount === null)) return await finish("invalid", "promos");
  if (percentOff !== null && (!Number.isInteger(percentOff) || percentOff < 1 || percentOff > 100)) return await finish("invalid", "promos");
  if (amount !== null && amount <= 0) return await finish("invalid", "promos");
  const uses = maxUses ? Number(maxUses) : null;
  if (uses !== null && (!Number.isInteger(uses) || uses < 1 || uses > 1_000_000)) return await finish("invalid", "promos");
  const startsAt = watInstant(text(form, "starts_at"));
  const endsAt = watInstant(text(form, "ends_at"));
  if (startsAt && endsAt && endsAt <= startsAt) return await finish("invalid", "promos");
  return await save("promo", {
    code,
    percent_off: percentOff === null ? "" : String(percentOff),
    amount_off_kobo: amount === null ? "" : String(amount),
    max_uses: uses === null ? "" : String(uses),
    starts_at: startsAt ?? "",
    ends_at: endsAt ?? "",
    is_active: true,
  }, "promos");
}

export async function togglePromo(form: FormData): Promise<void> {
  const id = text(form, "id");
  if (!UUID_RE.test(id)) return await finish("invalid", "promos");
  return await save("promo", { id, is_active: text(form, "is_active") === "true" }, "promos");
}

export async function savePlan(form: FormData): Promise<void> {
  const id = text(form, "id");
  const name = text(form, "name");
  const days = Number(text(form, "duration_days"));
  const price = kobo(text(form, "price"));
  const badge = text(form, "badge");
  const category = text(form, "category_id");
  if (id && !UUID_RE.test(id)) return await finish("invalid", "plans");
  if (name.length < 2 || name.length > 80 || !Number.isFinite(days) || days < 1 || days > 366 || price === null) return await finish("invalid", "plans");
  if (badge && badge !== "featured" && badge !== "popular") return await finish("invalid", "plans");
  if (category && !UUID_RE.test(category)) return await finish("invalid", "plans");
  return await save("plan", {
    ...(id ? { id } : {}),
    name,
    description: text(form, "description").slice(0, 300),
    duration_hours: String(Math.round(days * 24)),
    price_kobo: String(price),
    badge,
    category_id: category,
    town: text(form, "town").slice(0, 120),
    is_active: form.get("is_active") === "on",
    sort_order: String(Math.max(0, Math.min(999, Number(text(form, "sort_order")) || 100))),
  }, "plans");
}

export async function retirePlan(form: FormData): Promise<void> {
  const id = text(form, "id");
  if (!UUID_RE.test(id)) return await finish("invalid", "plans");
  return await save("plan", { id, delete: "true" }, "plans");
}

export async function saveAddon(form: FormData): Promise<void> {
  const id = text(form, "id");
  const name = text(form, "name");
  const price = kobo(text(form, "price"));
  if (id && !UUID_RE.test(id)) return await finish("invalid", "addons");
  if (name.length < 2 || name.length > 80 || price === null) return await finish("invalid", "addons");
  return await save("addon", {
    ...(id ? { id } : {}),
    name,
    description: text(form, "description").slice(0, 300),
    price_kobo: String(price),
    is_active: form.get("is_active") === "on",
  }, "addons");
}
