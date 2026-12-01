/**
 * Live, as-you-type checks for account forms. Pure (safe on client and server);
 * the server applies the same rules, so a hint never promises what the server
 * would refuse.
 */
import { PASSWORD_MIN, passwordProblem } from "./password-policy";

export type Hint = { tone: "ok" | "error" | "info"; message: string };

const LETTER = /\p{L}/u;
const NAME_ALLOWED = /^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u;

/** A display name that looks like a person's (or organisation's) real name. */
export function nameHint(raw: string): Hint | null {
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) return null;
  if (name.length < 2) return { tone: "error", message: "Enter at least 2 letters." };
  if (name.length > 60) return { tone: "error", message: "Keep it under 60 characters." };
  if (/\d/.test(name)) return { tone: "error", message: "Names don’t usually contain numbers." };
  if (/@|https?:|www\.|\.(com|ng|net|org)\b/i.test(name)) return { tone: "error", message: "Enter your name, not an email or link." };
  if (!NAME_ALLOWED.test(name)) return { tone: "error", message: "Use letters, spaces, hyphens or apostrophes only." };
  if ([...name].filter((c) => LETTER.test(c)).length < 2) return { tone: "error", message: "Enter at least 2 letters." };
  if (/(.)\1{3,}/iu.test(name)) return { tone: "error", message: "That doesn’t look like a real name." };
  if (/^[^aeiouy\s]{6,}$/iu.test(name.replace(/[^\p{L}\s]/gu, "")) && /^[a-z\s]+$/i.test(name)) return { tone: "error", message: "That doesn’t look like a real name." };
  return { tone: "ok", message: "Looks like a real name." };
}

export function nameProblem(raw: string): string | null {
  const hint = nameHint(raw);
  if (!hint) return "Enter your name.";
  return hint.tone === "error" ? hint.message : null;
}

const HANDLE = /^[a-z0-9_]{3,24}$/;

export function handleFormatHint(raw: string): Hint | null {
  const handle = raw.trim().toLowerCase();
  if (!handle) return null;
  if (handle.length < 3) return { tone: "error", message: "At least 3 characters." };
  if (handle.length > 24) return { tone: "error", message: "No more than 24 characters." };
  if (!HANDLE.test(handle)) return { tone: "error", message: "Only letters, numbers and underscores." };
  return null;
}

const DOMAIN_TYPOS: Record<string, string> = {
  "gmial.com": "gmail.com", "gmal.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com",
  "yahoo.co": "yahoo.com", "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com", "hotmial.com": "hotmail.com", "hotmail.co": "hotmail.com",
  "outlook.co": "outlook.com", "outlok.com": "outlook.com", "icloud.co": "icloud.com",
};

export function emailHint(raw: string): Hint | null {
  const email = raw.trim().toLowerCase();
  if (!email) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) return { tone: "error", message: "Enter a full email address, like name@example.com." };
  const domain = email.split("@")[1] ?? "";
  const fix = DOMAIN_TYPOS[domain];
  if (fix) return { tone: "info", message: `Did you mean ${email.split("@")[0]}@${fix}?` };
  return { tone: "ok", message: "Email looks right." };
}

export type PasswordCheck = { id: "length" | "letter" | "number" | "symbol" | "case"; label: string; ok: boolean };
export type PasswordStrength = { score: 0 | 1 | 2 | 3 | 4; label: string; checks: PasswordCheck[]; problem: string | null };

export function passwordStrength(password: string, context: { email?: string; handle?: string; name?: string } = {}): PasswordStrength {
  const checks: PasswordCheck[] = [
    { id: "length", label: `At least ${PASSWORD_MIN} characters`, ok: password.length >= PASSWORD_MIN },
    { id: "letter", label: "A letter", ok: /\p{L}/u.test(password) },
    { id: "number", label: "A number", ok: /\d/.test(password) },
    { id: "symbol", label: "A special character (like ! @ # ?)", ok: /[^\p{L}\p{M}\d\s]/u.test(password) },
    { id: "case", label: "Upper and lower case", ok: /\p{Lu}/u.test(password) && /\p{Ll}/u.test(password) },
  ];
  const problem = password ? passwordProblem(password, context) : null;
  const passed = checks.filter((check) => check.ok).length;
  let score: PasswordStrength["score"] = 0;
  if (password) {
    if (problem) score = passed >= 3 ? 1 : 0;
    else score = (password.length >= 14 && passed === 5 ? 4 : passed >= 5 ? 3 : 2) as PasswordStrength["score"];
  }
  const label = !password ? "" : problem
    ? (problem.includes("common") || problem.includes("sequence") || problem.includes("repeat") || problem.includes("email") ? "Weak — easy to guess" : "Too weak")
    : score === 4 ? "Very strong" : score === 3 ? "Strong" : "Fair";
  return { score, label, checks, problem };
}
