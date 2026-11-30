import { describe, expect, it, vi } from "vitest";
import { deliverResendMessage, mailIdempotencyKey, outgoingMailConfig, renderAuthMessages } from "../apps/main/lib/auth-mail-hook";

const env = { AUTH_EMAIL_FROM: "EPE LAWA <hello@epelawa.com>", RESEND_API_KEY: "synthetic-resend" };
const message = renderAuthMessages({ user: { email: "reader@example.invalid" }, email_data: { email_action_type: "signup", token: "12345678", token_hash: "a".repeat(64), redirect_to: "https://epelawa.com/dashboard" } }, "https://project.example", "https://epelawa.com")[0];

describe("Resend-only outgoing mail", () => {
  it("requires a Resend key and the EPE LAWA .com sender", () => {
    expect(outgoingMailConfig(env)).toEqual({ apiKey: "synthetic-resend", from: "EPE LAWA <hello@epelawa.com>" });
    expect(() => outgoingMailConfig({ AUTH_EMAIL_FROM: "sender@gmail.com", RESEND_API_KEY: "synthetic" })).toThrow();
    expect(() => outgoingMailConfig({ AUTH_EMAIL_FROM: "hello@epelawa.com" })).toThrow();
    expect(() => outgoingMailConfig({ ...env, RESEND_API_KEY: "key\r\nX-Injected: yes" })).toThrow();
  });

  it("sends through Resend with a stable idempotency key", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    const config = outgoingMailConfig(env);
    await deliverResendMessage(message, config, fetcher);
    expect(fetcher.mock.calls[0][0]).toBe("https://api.resend.com/emails");
    expect(fetcher.mock.calls[0][1].headers["Idempotency-Key"]).toBe(message.idempotencyKey);
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ from: config.from, to: [message.to] });
    expect(mailIdempotencyKey("newsletter", "a", "b")).toBe(mailIdempotencyKey("newsletter", "a", "b"));
  });

  it("fails closed if the Resend provider rejects the request", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("bad", { status: 403 }));
    await expect(deliverResendMessage(message, outgoingMailConfig(env), fetcher)).rejects.toThrow();
  });
});
