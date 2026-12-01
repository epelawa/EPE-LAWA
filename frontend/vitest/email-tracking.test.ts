import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { emailEventLabel, emailEventTone, nextLagosMidnight, queueKindLabel } from "../apps/admin/lib/email-tracking";
import { resendEvent, resendWebhookSecret, verifyResendWebhook } from "../apps/main/lib/resend-webhook";
import { queueableFailure } from "../apps/main/lib/auth-email/service";
import { MailDeliveryError } from "../apps/main/lib/auth-mail-hook";
import { isMachineApiPath } from "../apps/main/lib/api-origin";

const SECRET = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;

describe("admin Emails page helpers", () => {
  it("finds the next midnight in Lagos (23:00 UTC)", () => {
    expect(nextLagosMidnight(new Date("2026-11-26T10:00:00Z")).toISOString()).toBe("2026-11-26T23:00:00.000Z");
    expect(nextLagosMidnight(new Date("2026-11-26T23:30:00Z")).toISOString()).toBe("2026-11-27T23:00:00.000Z");
    expect(nextLagosMidnight(new Date("2026-12-31T22:59:00Z")).toISOString()).toBe("2026-12-31T23:00:00.000Z");
  });
  it("labels events and kinds in plain words", () => {
    expect(emailEventLabel("mail_failed:429:daily_quota_exceeded")).toBe("Failed (429 daily_quota_exceeded)");
    expect(emailEventLabel("mail_bounced")).toBe("Bounced");
    expect(emailEventTone("mail_bounced")).toBe("danger");
    expect(emailEventTone("mail_queued")).toBe("warning");
    expect(queueKindLabel("reset")).toBe("Password reset");
  });
});

describe("what goes to the overnight queue", () => {
  it("queues quota, outages, network and configuration failures but not rejected recipients", () => {
    expect(queueableFailure(new MailDeliveryError("provider", 429, "daily_quota_exceeded", ""))).toBe(true);
    expect(queueableFailure(new MailDeliveryError("provider", 503, "http_error", ""))).toBe(true);
    expect(queueableFailure(new MailDeliveryError("provider", 403, "validation_error", ""))).toBe(true);
    expect(queueableFailure(new MailDeliveryError("network", 0, "timeout", ""))).toBe(true);
    expect(queueableFailure(new MailDeliveryError("config", 0, "missing_api_key", ""))).toBe(true);
    expect(queueableFailure(new MailDeliveryError("provider", 422, "validation_error", ""))).toBe(false);
  });
});

describe("Resend delivery webhook", () => {
  it("accepts only a well-formed signing secret", () => {
    expect(resendWebhookSecret({ RESEND_WEBHOOK_SECRET: SECRET } as NodeJS.ProcessEnv)).toBe(SECRET);
    expect(resendWebhookSecret({ RESEND_WEBHOOK_SECRET: "whsec_short" } as NodeJS.ProcessEnv)).toBeNull();
    expect(resendWebhookSecret({} as NodeJS.ProcessEnv)).toBeNull();
  });
  it("verifies Svix headers and rejects a tampered body", () => {
    const body = JSON.stringify({ type: "email.bounced", data: { email_id: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c", to: ["x@y.z"] } });
    const id = "msg_2abc", timestamp = new Date();
    const seconds = String(Math.floor(timestamp.getTime() / 1000));
    // Svix / Standard Webhooks: v1,base64(HMAC-SHA256(secret, "id.timestamp.body")).
    const signature = `v1,${createHmac("sha256", Buffer.from(SECRET.slice(6), "base64")).update(`${id}.${seconds}.${body}`).digest("base64")}`;
    const headers = new Headers({ "svix-id": id, "svix-timestamp": seconds, "svix-signature": signature });
    const payload = verifyResendWebhook(body, headers, SECRET);
    expect(resendEvent(payload)).toEqual({ event: "mail_bounced", providerId: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c" });
    expect(() => verifyResendWebhook(body.replace("bounced", "delivered"), headers, SECRET)).toThrow();
  });
  it("ignores events EPE LAWA does not track", () => {
    expect(resendEvent({ type: "email.opened", data: { email_id: "4ef9a417" } })).toBeNull();
    expect(resendEvent({ type: "email.delivered", data: { email_id: "bad id!" } })).toBeNull();
  });
  it("machine endpoints are exempt from the browser same-origin guard", () => {
    expect(isMachineApiPath("/api/webhooks/resend")).toBe(true);
    expect(isMachineApiPath("/api/auth/email-queue")).toBe(true);
  });
});
