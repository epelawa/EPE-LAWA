import { createHash, createHmac } from "node:crypto";
import { emailShell } from "./auth-mail-hook";

export type CommunicationKind = "birthday" | "checkin";
export type CommunicationSettings = {
  birthday_enabled: boolean;
  checkin_enabled: boolean;
  daily_limit: number;
  timezone: "Africa/Lagos";
  birthday_messages: string[];
  checkin_messages: string[];
};

export function validBirthDate(month: string, day: string): boolean {
  if (!month && !day) return true;
  if (!/^\d{1,2}$/.test(month) || !/^\d{1,2}$/.test(day)) return false;
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1) return false;
  const maximum = m === 2 ? 29 : [4, 6, 9, 11].includes(m) ? 30 : 31;
  return d <= maximum;
}

export function lagosDate(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function communicationMessage(messages: string[], date: string): string {
  const valid = messages.filter((message) => typeof message === "string" && message.trim()).map((message) => message.trim()).slice(0, 10);
  if (!valid.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "A gentle message from EPE LAWA.";
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
  return valid[((day % valid.length) + valid.length) % valid.length];
}

export function communicationToken(secret: string, deliveryId: number, kind: CommunicationKind): { token: string; hash: string } {
  const key = secret.trim();
  if (key.length < 32 || !Number.isSafeInteger(deliveryId) || deliveryId <= 0) throw new Error("invalid_communication_token_config");
  const token = createHmac("sha256", key).update(`epe-lawa/communication-unsubscribe/v1:${kind}:${deliveryId}`).digest("hex");
  return { token, hash: createHash("sha256").update(token).digest("hex") };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

export function communicationEmail(input: { kind: CommunicationKind; message: string; displayName: string | null; unsubscribeUrl: string }): { subject: string; text: string; html: string } {
  const name = input.displayName?.trim().slice(0, 60);
  const greeting = name ? `Hello ${name},` : "Hello,";
  const subject = input.kind === "birthday" ? "Happy birthday from EPE LAWA" : "A check-in from EPE LAWA";
  const text = `${greeting}\n\n${input.message}\n\nUnsubscribe: ${input.unsubscribeUrl}\n\nEPE LAWA`;
  const html = emailShell(subject, `
    <p style="margin:0 0 16px">${escapeHtml(greeting)}</p>
    <p style="margin:0 0 20px;line-height:1.7">${escapeHtml(input.message)}</p>
    <p style="margin:0"><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#294b91;font-weight:700">Unsubscribe from these emails</a></p>`,
  "You received this because you opted in. You can unsubscribe at any time.");
  return { subject, text, html };
}
