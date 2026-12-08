/**
 * Linking a phone number so friends who have it can find you in chats.
 *
 * - Sign-up: the number typed on the form waits here (hashed, on this phone
 *   only) until the account is signed in, then goes to the server as a hash.
 * - Google sign-ups: Google doesn't share phone numbers with apps without an
 *   extra, separately reviewed permission, so these members are asked once
 *   (in Square) to add one themselves.
 * The server only ever sees a salted SHA-256 hash, never the number.
 */
import { readJson, removeJson, writeJson } from "../../lib/storage";
import { phoneSet } from "./api";
import { normalisePhone, phoneHash } from "./contacts";

const PENDING_FILE = "pending-phone.v1";
const PROMPT_FILE = "phone-prompt.v1";

/** Validate and keep the sign-up number until the account exists. Returns false for a bad number. */
export async function rememberSignupPhone(raw: string): Promise<boolean> {
  const normal = normalisePhone(raw);
  if (!normal) return false;
  await writeJson(PENDING_FILE, { hash: await phoneHash(normal), at: Date.now() });
  return true;
}

/** After sign-in: send the waiting number's hash (once). */
export async function applyPendingPhone(): Promise<boolean> {
  const pending = await readJson<{ hash?: string; at?: number } | null>(PENDING_FILE, null);
  if (!pending?.hash || !/^[0-9a-f]{64}$/.test(pending.hash)) return false;
  // A number typed a week ago on a form never finished isn't linked to a new account.
  if (!pending.at || Date.now() - pending.at > 7 * 24 * 60 * 60 * 1000) { removeJson(PENDING_FILE); return false; }
  try {
    await phoneSet(pending.hash);
    removeJson(PENDING_FILE);
    return true;
  } catch {
    return false; // Offline: tried again next launch.
  }
}

export function forgetPendingPhone(): void {
  removeJson(PENDING_FILE);
}

/** Ask a member once (per account, per phone) to add their number. */
export async function shouldPromptForPhone(userId: string): Promise<boolean> {
  const seen = await readJson<string[]>(PROMPT_FILE, []);
  return !(Array.isArray(seen) && seen.includes(userId));
}

export async function markPhonePrompted(userId: string): Promise<void> {
  const seen = await readJson<string[]>(PROMPT_FILE, []);
  const list = Array.isArray(seen) ? seen : [];
  if (!list.includes(userId)) await writeJson(PROMPT_FILE, [...list, userId].slice(-20));
}
