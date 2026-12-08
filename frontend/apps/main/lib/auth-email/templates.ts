import { emailShell } from "../auth-mail-hook";

/**
 * Branded auth emails (HTML + plain text). Pure functions: no I/O, no secrets
 * kept, easy to test. Every message greets the person by name when we know it.
 */

export type RenderedEmail = { subject: string; text: string; html: string };

const BUTTON = "display:inline-block;padding:13px 24px;background:#17264a;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:bold";
const P = "margin:0 0 16px;color:#25324d;line-height:1.55";
const MUTED = "margin:0;color:#5a6b8c;line-height:1.5;font-size:14px";
const GREETINGS = ["Hello", "Hi", "Good day", "Ẹ n lẹ"];

function escape(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function firstName(name: string | null | undefined): string {
  const clean = (name ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().split(/\s+/)[0] ?? "";
  return clean.slice(0, 40);
}

/** A varied, stable greeting: same person + subject → same greeting. */
export function greeting(name: string | null | undefined, seed: string): string {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const word = GREETINGS[hash % GREETINGS.length];
  const first = firstName(name);
  return first ? `${word} ${first},` : `${word},`;
}

function minutesLabel(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes >= 120 && minutes % 60 === 0) return `${minutes / 60} hours`;
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

const SIGN_OFF_TEXT = "— The EPE LAWA team\nhello@epelawa.com";

export function verificationEmail(input: { name?: string | null; code: string; link: string; codeTtlSeconds: number; linkTtlSeconds: number }): RenderedEmail {
  const subject = `${input.code} is your EPE LAWA verification code`;
  const hello = greeting(input.name, `verify:${input.link.slice(-6)}`);
  const spaced = input.code.split("").join(" ");
  const text = `${hello}\n\nYour EPE LAWA verification code is: ${input.code}\n\nIt expires in ${minutesLabel(input.codeTtlSeconds)}. Enter it on the page where you signed up.\n\nOr confirm with this link (valid for ${minutesLabel(input.linkTtlSeconds)}):\n${input.link}\n\nDidn't sign up? You can ignore this email — no account is activated without the code or link.\n\n${SIGN_OFF_TEXT}`;
  const html = emailShell("Confirm your email", `
    <p style="${P}">${escape(hello)}</p>
    <p style="${P}">Use this code to finish creating your EPE LAWA account:</p>
    <p style="margin:0 0 8px;font-size:32px;font-weight:bold;letter-spacing:8px;color:#17264a;font-family:'Courier New',monospace" aria-label="${escape(spaced)}">${escape(input.code)}</p>
    <p style="${MUTED};margin-bottom:20px">Expires in ${minutesLabel(input.codeTtlSeconds)}. Never share this code — EPE LAWA will never ask you for it.</p>
    <p style="${P}">Or confirm with one tap:</p>
    <p style="margin:0 0 20px"><a href="${escape(input.link)}" style="${BUTTON}">Confirm my email</a></p>
    <p style="${MUTED}">Didn’t sign up? Ignore this email — nothing is activated without the code or link.</p>`,
  "You are receiving this because someone used this address to create an EPE LAWA account.");
  return { subject, text, html };
}

export function existingAccountEmail(input: { name?: string | null; signInUrl: string; resetUrl: string }): RenderedEmail {
  const subject = "You already have an EPE LAWA account";
  const hello = greeting(input.name, "existing");
  const text = `${hello}\n\nSomeone (hopefully you) tried to create a new EPE LAWA account with this email address, but you already have one.\n\nSign in: ${input.signInUrl}\nForgot your password? Reset it: ${input.resetUrl}\n\nIf this wasn't you, no action is needed — your account has not changed.\n\n${SIGN_OFF_TEXT}`;
  const html = emailShell(subject, `
    <p style="${P}">${escape(hello)}</p>
    <p style="${P}">Someone (hopefully you) tried to create a new account with this email address, but you already have an EPE LAWA account.</p>
    <p style="margin:0 0 16px"><a href="${escape(input.signInUrl)}" style="${BUTTON}">Sign in</a></p>
    <p style="${P}">Forgot your password? <a href="${escape(input.resetUrl)}" style="color:#17264a;font-weight:bold">Reset it here</a>.</p>
    <p style="${MUTED}">If this wasn’t you, no action is needed — your account has not changed.</p>`);
  return { subject, text, html };
}

export function resetEmail(input: { name?: string | null; link: string; ttlSeconds: number; invite?: boolean; code?: string; codeTtlSeconds?: number }): RenderedEmail {
  const invite = input.invite === true;
  // Requested from the Android app: the same email also carries a 6-digit code to type in the app.
  if (!invite && input.code) return resetEmailWithCode({ ...input, code: input.code, codeTtlSeconds: input.codeTtlSeconds ?? 600 });
  const subject = invite ? "Set up your EPE LAWA staff account" : "Reset your EPE LAWA password";
  const hello = greeting(input.name, `${invite ? "invite" : "reset"}:${input.link.slice(-6)}`);
  const lead = invite
    ? "You've been invited to EPE LAWA's staff workspace. Choose a password to activate your sign-in."
    : "We received a request to reset the password for your EPE LAWA account.";
  const text = `${hello}\n\n${lead}\n\n${invite ? "Set your password" : "Choose a new password"} (link valid for ${minutesLabel(input.ttlSeconds)}, one use only):\n${input.link}\n\n${invite ? "Not expecting this? Ignore this email." : "Didn't ask for this? Ignore this email — your password stays the same."}\n\n${SIGN_OFF_TEXT}`;
  const html = emailShell(invite ? "You’re invited" : "Reset your password", `
    <p style="${P}">${escape(hello)}</p>
    <p style="${P}">${escape(lead)}</p>
    <p style="margin:0 0 16px"><a href="${escape(input.link)}" style="${BUTTON}">${invite ? "Set my password" : "Choose a new password"}</a></p>
    <p style="${MUTED};margin-bottom:12px">This link works once and expires in ${minutesLabel(input.ttlSeconds)}.</p>
    <p style="${MUTED}">${invite ? "Not expecting this? Ignore this email." : "Didn’t ask for this? Ignore this email — your password stays the same."}</p>`);
  return { subject, text, html };
}

function resetEmailWithCode(input: { name?: string | null; link: string; ttlSeconds: number; code: string; codeTtlSeconds: number }): RenderedEmail {
  const subject = `${input.code} is your EPE LAWA password reset code`;
  const hello = greeting(input.name, `reset:${input.link.slice(-6)}`);
  const spaced = input.code.split("").join(" ");
  const text = `${hello}\n\nWe received a request to reset the password for your EPE LAWA account.\n\nYour reset code is: ${input.code}\nIt expires in ${minutesLabel(input.codeTtlSeconds)}. Enter it in the EPE LAWA app.\n\nOr choose a new password on the website (link valid for ${minutesLabel(input.ttlSeconds)}, one use only):\n${input.link}\n\nDidn't ask for this? Ignore this email — your password stays the same.\n\n${SIGN_OFF_TEXT}`;
  const html = emailShell("Reset your password", `
    <p style="${P}">${escape(hello)}</p>
    <p style="${P}">We received a request to reset the password for your EPE LAWA account. Enter this code in the app:</p>
    <p style="margin:0 0 8px;font-size:32px;font-weight:bold;letter-spacing:8px;color:#17264a;font-family:'Courier New',monospace" aria-label="${escape(spaced)}">${escape(input.code)}</p>
    <p style="${MUTED};margin-bottom:20px">Expires in ${minutesLabel(input.codeTtlSeconds)}. Never share this code — EPE LAWA will never ask you for it.</p>
    <p style="${P}">Or choose a new password on the website:</p>
    <p style="margin:0 0 16px"><a href="${escape(input.link)}" style="${BUTTON}">Choose a new password</a></p>
    <p style="${MUTED}">Didn’t ask for this? Ignore this email — your password stays the same.</p>`);
  return { subject, text, html };
}

export function welcomeEmail(input: { name?: string | null; dashboardUrl: string }): RenderedEmail {
  const subject = "Welcome to EPE LAWA";
  const hello = greeting(input.name, "welcome");
  const text = `${hello}\n\nYour email is confirmed and your EPE LAWA account is ready. Read local news, chat in the Village Square, and find businesses across Epe Division.\n\nYour dashboard: ${input.dashboardUrl}\n\nDidn't create this account? Reset the password from the sign-in page and write to hello@epelawa.com.\n\n${SIGN_OFF_TEXT}`;
  const html = emailShell("Welcome to EPE LAWA", `
    <p style="${P}">${escape(hello)}</p>
    <p style="${P}">Your email is confirmed and your account is ready. Read local news, chat in the Village Square, and find businesses across Epe Division.</p>
    <p style="margin:0 0 16px"><a href="${escape(input.dashboardUrl)}" style="${BUTTON}">Open my dashboard</a></p>
    <p style="${MUTED}">Didn’t create this account? Reset the password from the sign-in page and write to hello@epelawa.com.</p>`);
  return { subject, text, html };
}

export function passwordChangedEmail(input: { name?: string | null; when: Date; resetUrl: string }): RenderedEmail {
  const subject = "Your EPE LAWA password was changed";
  const hello = greeting(input.name, "changed");
  const when = input.when.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", hour12: true, timeZone: "Africa/Lagos" });
  const text = `${hello}\n\nThe password for your EPE LAWA account was changed on ${when} (Lagos time). Other devices were signed out.\n\nNot you? Reset your password now: ${input.resetUrl}\nand write to hello@epelawa.com.\n\n${SIGN_OFF_TEXT}`;
  const html = emailShell("Your password was changed", `
    <p style="${P}">${escape(hello)}</p>
    <p style="${P}">The password for your EPE LAWA account was changed on <strong>${escape(when)}</strong> (Lagos time). Other devices were signed out.</p>
    <p style="${P}">Not you? <a href="${escape(input.resetUrl)}" style="color:#17264a;font-weight:bold">Reset your password now</a> and write to hello@epelawa.com.</p>`,
  "Security notice for your EPE LAWA account.");
  return { subject, text, html };
}

/** The code that approves a new phone for encrypted chats (requested from that phone). */
export function deviceCodeEmail(input: { name?: string | null; code: string; device: string; ttlSeconds: number }): RenderedEmail {
  const subject = `${input.code} is your EPE LAWA new phone code`;
  const hello = greeting(input.name, `device:${input.device}`);
  const spaced = input.code.split("").join(" ");
  const device = input.device.replace(/[\u0000-\u001f<>]/g, "").slice(0, 80) || "A new phone";
  const text = `${hello}\n\n${device} asked to read your encrypted EPE LAWA chats. If that is you, enter this code on that phone: ${input.code}\n\nIt expires in ${minutesLabel(input.ttlSeconds)} and works only for that phone.\n\nNot you? Don't share the code. Change your password and remove the phone in Me → Settings → Privacy & Security.\n\n${SIGN_OFF_TEXT}`;
  const html = emailShell("Approve your new phone", `
    <p style="${P}">${escape(hello)}</p>
    <p style="${P}"><strong>${escape(device)}</strong> asked to read your encrypted EPE LAWA chats. If that is you, enter this code on that phone:</p>
    <p style="margin:0 0 8px;font-size:32px;font-weight:bold;letter-spacing:8px;color:#17264a;font-family:'Courier New',monospace" aria-label="${escape(spaced)}">${escape(input.code)}</p>
    <p style="${MUTED};margin-bottom:20px">Expires in ${minutesLabel(input.ttlSeconds)} and works only for that phone. Never share this code — EPE LAWA will never ask you for it.</p>
    <p style="${MUTED}">Not you? Don’t share the code. Change your password and remove the phone in Me → Settings → Privacy &amp; Security.</p>`,
  "Security notice for your EPE LAWA account.");
  return { subject, text, html };
}

/** Sent after a phone was approved with an emailed code. */
export function deviceApprovedEmail(input: { name?: string | null; device: string; when: Date }): RenderedEmail {
  const subject = "A new phone can now read your EPE LAWA chats";
  const hello = greeting(input.name, "device-approved");
  const device = input.device.replace(/[\u0000-\u001f<>]/g, "").slice(0, 80) || "A new phone";
  const when = input.when.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", hour12: true, timeZone: "Africa/Lagos" });
  const text = `${hello}\n\n${device} was approved for your encrypted chats on ${when} (Lagos time), using the code we emailed you.\n\nNot you? Remove it in Me → Settings → Privacy & Security → Chat devices, change your password and write to hello@epelawa.com.\n\n${SIGN_OFF_TEXT}`;
  const html = emailShell("New phone approved", `
    <p style="${P}">${escape(hello)}</p>
    <p style="${P}"><strong>${escape(device)}</strong> was approved for your encrypted chats on <strong>${escape(when)}</strong> (Lagos time), using the code we emailed you.</p>
    <p style="${P}">Not you? Remove it in Me → Settings → Privacy &amp; Security → Chat devices, change your password and write to hello@epelawa.com.</p>`,
  "Security notice for your EPE LAWA account.");
  return { subject, text, html };
}
