/**
 * One password rule for sign-up, reset and change. Pure, so it is easy to test
 * and safe to import on the client for live hints.
 */

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** Very common choices that pass a length rule but fall to the first guesses. */
const COMMON = new Set([
  "password", "password1", "password12", "password123", "passw0rd", "qwerty", "qwertyuiop", "qwerty123", "iloveyou",
  "letmein", "welcome", "welcome1", "welcome123", "admin", "admin123", "administrator", "abc123", "abcdefg", "abcdefgh",
  "abcdefghij", "1234567890", "0123456789", "123456789", "12345678", "0987654321", "1q2w3e4r5t", "1qaz2wsx", "zaq12wsx",
  "football", "baseball", "sunshine", "princess", "dragon", "monkey", "superman", "trustno1", "nigeria", "nigeria123",
  "lagos", "lagos123", "epelawa", "epelawa123", "jesus", "jesus123", "godisgood", "blessing", "blessed",
]);

export function passwordProblem(password: string, context: { email?: string; handle?: string; name?: string } = {}): string | null {
  if (typeof password !== "string" || password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Use no more than ${PASSWORD_MAX} characters.`;
  const lower = password.toLowerCase();
  const squashed = lower.replace(/[^a-z0-9]/g, "");
  if (/^(.)\1+$/.test(password)) return "Don’t repeat one character — mix letters, numbers or words.";
  if (COMMON.has(lower) || COMMON.has(squashed) || COMMON.has(squashed.replace(/\d+$/, ""))) return "That password is too common. Choose something harder to guess.";
  if (/^(?:0123456789|1234567890|9876543210|abcdefghijklmnopqrstuvwxyz)+/.test(squashed) && new Set(squashed).size <= squashed.length / 2) {
    return "Avoid simple sequences like 1234567890.";
  }
  if (new Set(password).size < 4) return "Use a few different characters.";
  // Turn 28: a letter, a number and a special character, shown live as a checklist.
  if (!/\p{L}/u.test(password)) return "Add at least one letter.";
  if (!/\d/.test(password)) return "Add at least one number.";
  if (!/[^\p{L}\p{M}\d\s]/u.test(password)) return "Add at least one special character, like ! @ # or ?.";
  const local = (context.email ?? "").split("@")[0]?.toLowerCase() ?? "";
  for (const personal of [local, (context.handle ?? "").toLowerCase()]) {
    if (personal.length >= 4 && lower.includes(personal)) return "Don’t use your email or handle in your password.";
  }
  return null;
}
