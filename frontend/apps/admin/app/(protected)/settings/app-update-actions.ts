"use server";
import "server-only";
import { adminRedirect as redirect } from "../../../lib/admin-redirect";
import { adminHref } from "../../../lib/admin-path";
import { createStaffClient } from "../../../lib/supabase";

const VERSION = /^\d{1,4}(\.\d{1,5}){0,3}$/;
const IOS_URL = /^https:\/\/apps\.apple\.com\/[A-Za-z0-9/_.?=&-]{1,200}$/;

function parts(version: string): number[] {
  return version.split(".").map(Number);
}

function newer(a: string, b: string): boolean {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * App update popup settings (item 14). The database re-checks every rule in
 * staff_setting_set('app.update'); this only gives a clear message first.
 */
export async function saveAppUpdate(form: FormData) {
  const latest = text(form, "latest_version");
  const minimum = text(form, "min_version");
  const notes = text(form, "notes");
  const iosUrl = text(form, "ios_url");
  const valid = (!latest || VERSION.test(latest)) && (!minimum || VERSION.test(minimum))
    && (!minimum || (latest !== "" && !newer(minimum, latest)))
    && notes.length <= 500 && (!iosUrl || IOS_URL.test(iosUrl));
  if (!valid) return await redirect(adminHref("/settings?appupdate=invalid#app-updates"));
  let saved = false;
  try {
    const db = await createStaffClient();
    const { error } = await db.rpc("staff_setting_set", { p_key: "app.update", p_value: { latest_version: latest, min_version: minimum, notes, ios_url: iosUrl } });
    saved = !error;
  } catch { /* never disclose provider errors */ }
  return await redirect(adminHref(`/settings?appupdate=${saved ? "saved" : "failed"}#app-updates`));
}

/**
 * Phase F store policy: whether iPhones show listing prices and bank details.
 * staff_setting_set('store.policy') accepts exactly { ios_listing_prices: boolean }.
 */
export async function saveStorePolicy(form: FormData) {
  const on = text(form, "ios_listing_prices") === "true";
  let saved = false;
  try {
    const db = await createStaffClient();
    const { error } = await db.rpc("staff_setting_set", { p_key: "store.policy", p_value: { ios_listing_prices: on } });
    saved = !error;
  } catch { /* never disclose provider errors */ }
  return await redirect(adminHref(`/settings?storepolicy=${saved ? "saved" : "failed"}#store-policy`));
}
