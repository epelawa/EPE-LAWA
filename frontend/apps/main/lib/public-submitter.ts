import "server-only";
import { createClient as createAnonClient } from "@supabase/supabase-js";
import { createClient, publicConfig } from "./supabase";
import { formAdminClient } from "./form-server";
import { timedGlobal } from "./timed-fetch";

/**
 * Who is sending a public submission (business, event, Ìtàn Ilú Mi, tourism…).
 *
 * Public forms accept submissions signed in or signed out. When the visitor is a
 * signed-in, email-verified member with an active profile, the row is linked to
 * that member. Everyone else — signed-out visitors and staff accounts, which have
 * no member profile — gives a name and email so reviewers can reply. Banned
 * members are refused.
 */
export type PublicSubmitter = {
  /** auth.users id when signed in with a verified email (any account type). */
  userId: string | null;
  /** profiles.user_id when the account has an active member profile. */
  memberId: string | null;
  /** Contact used for acknowledgement mail and stored on guest rows. */
  name: string | null;
  email: string | null;
  /** True when the row must carry submitter_name/submitter_email. */
  guest: boolean;
};

const EMAIL_RX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const text = (f: FormData, key: string) => {
  const value = f.get(key);
  return typeof value === "string" ? value.trim() : "";
};

export type SubmitterResult = { ok: true; submitter: PublicSubmitter } | { ok: false; message: string };

export function validateGuestContact(name: string, email: string): string | null {
  if (name.length < 2 || name.length > 100) return "Enter your name (2–100 characters) so our team can reply.";
  if (!email || email.length > 254 || !EMAIL_RX.test(email)) return "Enter a valid email address so our team can reply.";
  return null;
}

export async function resolvePublicSubmitter(f: FormData): Promise<SubmitterResult> {
  let user: { id: string; email?: string | null; email_confirmed_at?: string | null } | null = null;
  // The mobile app has no cookies: its routes pass the member's own access
  // token, which Supabase verifies exactly like a cookie session.
  const appToken = text(f, "app_access_token");
  try {
    if (appToken) {
      const { url, key } = publicConfig();
      const { data } = await createAnonClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: timedGlobal() }).auth.getUser(appToken);
      user = data.user ?? null;
    } else {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      user = data.user ?? null;
    }
  } catch {
    user = null;
  }

  const formName = text(f, "submitter_name");
  const formEmail = text(f, "submitter_email").toLowerCase();

  if (user && user.email_confirmed_at) {
    let memberId: string | null = null;
    let displayName: string | null = null;
    try {
      const db = formAdminClient();
      const [profile, ban] = await Promise.all([
        db.from("profiles").select("user_id,display_name").eq("user_id", user.id).is("deleted_at", null).maybeSingle(),
        db.from("member_bans").select("user_id,expires_at").eq("user_id", user.id).is("revoked_at", null).limit(5),
      ]);
      // A failed lookup is not "no profile" / "no ban": saving it as a guest
      // would lose the member's ownership of what they submitted.
      if (profile.error || ban.error) throw new Error("submitter lookup failed");
      const now = Date.now();
      if ((ban.data ?? []).some((row: { expires_at: string | null }) => !row.expires_at || Date.parse(row.expires_at) > now)) {
        return { ok: false, message: "Your account cannot submit community content right now. Contact support if you think this is a mistake." };
      }
      let found = profile.data as { user_id: string; display_name: string | null } | null;
      if (!found) {
        // Confirmed accounts made before the profile trigger have none yet:
        // create it (idempotent) so the submission belongs to the member.
        const created = await db.rpc("member_profile_autocreate", { p_user_id: user.id });
        if (!created.error && created.data) {
          const again = await db.from("profiles").select("user_id,display_name").eq("user_id", user.id).is("deleted_at", null).maybeSingle();
          if (again.error) throw new Error("submitter lookup failed");
          found = again.data as typeof found;
        }
      }
      if (found) {
        memberId = found.user_id;
        displayName = found.display_name ?? null;
      }
    } catch {
      return { ok: false, message: "Submissions are temporarily unavailable. Nothing was saved — please try again shortly." };
    }
    if (memberId) {
      return { ok: true, submitter: { userId: user.id, memberId, name: displayName, email: user.email ?? null, guest: false } };
    }
    // Signed in without a member profile (for example a staff account): use the
    // account email and the name typed in the form, or the email's local part.
    const email = (user.email ?? formEmail).toLowerCase();
    const name = formName || (email.split("@")[0] ?? "").slice(0, 100);
    const problem = validateGuestContact(name.length >= 2 ? name : "Staff", email);
    if (problem) return { ok: false, message: problem };
    return { ok: true, submitter: { userId: user.id, memberId: null, name: name.length >= 2 ? name : "Staff", email, guest: true } };
  }

  const problem = validateGuestContact(formName, formEmail);
  if (problem) return { ok: false, message: problem };
  return { ok: true, submitter: { userId: null, memberId: null, name: formName, email: formEmail, guest: true } };
}

export function randomSlugSuffix(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function slugifyTitle(value: string, fallback: string): string {
  const base = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return `${base || fallback}-${randomSlugSuffix()}`;
}
