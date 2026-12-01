import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { codeDigest, linkDigest, newCode, newLinkToken, validCodeShape, validLinkShape } from "../apps/main/lib/auth-email/crypto";
import { existingAccountEmail, greeting, passwordChangedEmail, resetEmail, verificationEmail, welcomeEmail } from "../apps/main/lib/auth-email/templates";
import { passwordProblem } from "../apps/main/lib/password-policy";

const env = { SUPABASE_SERVICE_ROLE_KEY: "x".repeat(64) } as unknown as NodeJS.ProcessEnv;
const otherEnv = { SUPABASE_SERVICE_ROLE_KEY: "y".repeat(64) } as unknown as NodeJS.ProcessEnv;
const migration = readFileSync(new URL("../../backend/supabase/migrations/20261206100000_auth_email_tokens.sql", import.meta.url), "utf8");

describe("auth codes and links", () => {
  it("makes 6-digit codes and 256-bit link tokens", () => {
    const codes = new Set(Array.from({ length: 200 }, () => newCode()));
    for (const code of codes) expect(validCodeShape(code)).toBe(true);
    expect(codes.size).toBeGreaterThan(190);
    const token = newLinkToken();
    expect(validLinkShape(token)).toBe(true);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
  });

  it("stores only keyed hashes bound to purpose and address", () => {
    const a = codeDigest("signup", "Member@Example.com", "123456", env);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(a).not.toContain("123456");
    expect(codeDigest("signup", "member@example.com", "123456", env)).toBe(a);
    expect(codeDigest("reset", "member@example.com", "123456", env)).not.toBe(a);
    expect(codeDigest("signup", "other@example.com", "123456", env)).not.toBe(a);
    // A different server pepper gives a different hash: a leaked row is useless offline.
    expect(codeDigest("signup", "member@example.com", "123456", otherEnv)).not.toBe(a);
    const token = newLinkToken();
    expect(linkDigest("signup", token, env)).not.toBe(linkDigest("reset", token, env));
  });

  it("refuses to hash without a server-side pepper", () => {
    expect(() => codeDigest("signup", "a@b.co", "123456", {} as NodeJS.ProcessEnv)).toThrow();
  });
});

describe("auth token migration", () => {
  it("is service-role only, single-use, attempt-limited and rate-limited", () => {
    expect(migration).toMatch(/alter table public\.auth_email_tokens enable row level security/);
    expect(migration).toMatch(/revoke all on public\.auth_email_tokens from public, anon, authenticated/);
    for (const fn of ["auth_user_lookup(text)", "auth_email_token_issue(uuid, text, text, text, text, integer, integer, text)", "auth_email_code_consume(text, text, text, text)", "auth_email_link_consume(text, text, text)", "auth_email_link_peek(text, text)", "auth_revoke_user_sessions(uuid)"]) {
      expect(migration).toContain(`revoke all on function public.${fn} from public, anon, authenticated;`);
      expect(migration).toContain(`grant execute on function public.${fn} to service_role;`);
    }
    expect(migration).toMatch(/for update;/); // code check holds a row lock
    expect(migration).toMatch(/set consumed_at = now\(\)\s+where link_hash = p_link_hash[\s\S]*?consumed_at is null/); // one conditional update
    expect(migration).toMatch(/interval '60 seconds'/); // resend cooldown
    expect(migration).toMatch(/max_attempts smallint not null default 5/);
    expect(migration).toMatch(/set revoked_at = now\(\)\s+where email = v_email and purpose = p_purpose/); // new code voids old ones
    expect(migration).not.toMatch(/raise notice[^;]*code/i);
  });
});

describe("auth emails", () => {
  it("greets by name, varies the greeting and never breaks without a name", () => {
    expect(greeting("Adé Bello", "x")).toMatch(/^(Hello|Hi|Good day|Ẹ n lẹ) Adé,$/);
    expect(greeting(null, "x")).toMatch(/^(Hello|Hi|Good day|Ẹ n lẹ),$/);
    const seen = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map((seed) => greeting("Ada", seed).split(" ")[0]));
    expect(seen.size).toBeGreaterThan(1);
  });

  it("verification email has the code, the link, expiry and a plain-text twin", () => {
    const mail = verificationEmail({ name: "Ada", code: "042137", link: "https://epelawa.com/auth/confirm?token=abc", codeTtlSeconds: 300, linkTtlSeconds: 3600 });
    expect(mail.subject).toContain("042137");
    for (const part of [mail.text, mail.html]) {
      expect(part).toContain("042137");
      expect(part).toContain("https://epelawa.com/auth/confirm?token=abc");
      expect(part).toContain("5 minutes");
    }
    expect(mail.html).toContain("Confirm my email");
    expect(mail.html).toContain("#17264a");
  });

  it("escapes names and links in HTML", () => {
    const mail = resetEmail({ name: "<script>x</script>", link: "https://epelawa.com/auth/reset?token=a&b=\"c\"", ttlSeconds: 1800 });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&amp;b=&quot;c&quot;");
    expect(mail.text).toContain("30 minutes");
  });

  it("has welcome, existing-account, invitation and security templates", () => {
    expect(welcomeEmail({ name: "Ada", dashboardUrl: "https://epelawa.com/dashboard" }).text).toContain("hello@epelawa.com");
    expect(existingAccountEmail({ name: null, signInUrl: "https://epelawa.com/login", resetUrl: "https://epelawa.com/forgot-password" }).html).toContain("already have an EPE LAWA account");
    expect(resetEmail({ name: "Ada", link: "https://epelawa.com/auth/reset?token=t&invite=1", ttlSeconds: 172800, invite: true }).text).toContain("48 hours");
    expect(passwordChangedEmail({ name: "Ada", when: new Date("2026-11-26T12:00:00Z"), resetUrl: "https://epelawa.com/forgot-password" }).text).toMatch(/1:00\s?pm/i);
  });
});

describe("password policy", () => {
  it("enforces length, rejects common, repetitive and personal passwords", () => {
    expect(passwordProblem("short")).toMatch(/10 characters/);
    expect(passwordProblem("a".repeat(129))).toMatch(/128/);
    expect(passwordProblem("password123")).toMatch(/too common/);
    expect(passwordProblem("aaaaaaaaaaaa")).toMatch(/repeat/);
    expect(passwordProblem("1234567890")).not.toBeNull();
    expect(passwordProblem("adebello-2026!", { email: "adebello@example.com" })).toMatch(/email or handle/);
    expect(passwordProblem("Ọkọ̀ ojú omi Epe 7!")).toBeNull();
    expect(passwordProblem("lagoon-market-sunrise-7")).toBeNull();
    // Turn 28: letter + number + special character.
    expect(passwordProblem("lagoon-market-sunrise")).toMatch(/number/);
    expect(passwordProblem("lagoonmarket7")).toMatch(/special character/);
    expect(passwordProblem("Ọkọ̀ ojú omi Epe 7")).toMatch(/special character/);
  });
});

describe("delivery failures are explained and do not fake a sent email", () => {
  it("reports Resend's error name and message without the key", async () => {
    const { deliverResendMessage, MailDeliveryError } = await import("../apps/main/lib/auth-mail-hook");
    const fetcher = async () => new Response(JSON.stringify({ name: "validation_error", message: "The epelawa.com domain is not verified. key re_secret123" }), { status: 403 });
    const message = { to: "a@b.co", subject: "s", text: "t", html: "h", idempotencyKey: "k" };
    const error = await deliverResendMessage(message, { apiKey: "re_secret123", from: "EPE LAWA <hello@epelawa.com>" }, fetcher as typeof fetch).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MailDeliveryError);
    expect(error).toMatchObject({ status: 403, code: "validation_error" });
    expect((error as InstanceType<typeof MailDeliveryError>).detail).not.toContain("re_secret123");
  });

  it("falls back to hello@epelawa.com when AUTH_EMAIL_FROM is not set", async () => {
    const { outgoingMailConfig } = await import("../apps/main/lib/auth-mail-hook");
    expect(outgoingMailConfig({ RESEND_API_KEY: "synthetic" } as NodeJS.ProcessEnv).from).toBe("EPE LAWA <hello@epelawa.com>");
  });

  it("a failed send drops its token (no cooldown, no code screen) and logs the reason", () => {
    const source = readFileSync(new URL("../apps/main/lib/auth-email/service.ts", import.meta.url), "utf8");
    expect(source.match(/if \(!sent\) await discard\(db, issued\.id\);/g)?.length).toBe(3);
    expect(source).toMatch(/await logEvent\(db, failureEvent\(error\), purpose, to\)/);
  });

  it("the email health check is token-gated and never returns the key", () => {
    const route = readFileSync(new URL("../apps/main/app/api/health/email/route.ts", import.meta.url), "utf8");
    expect(route).toMatch(/if \(!authorised\(url\.searchParams\.get\("token"\)\)\) return new Response\("Not found", \{ status: 404/);
    expect(route).toMatch(/timingSafeEqual/);
    expect(route).not.toMatch(/apiKey: mail\.apiKey|resendKey: process/);
    expect(route).toMatch(/to: "delivered@resend\.dev"/);
  });
});

describe("sender value from Vercel", () => {
  it("turns a name-only AUTH_EMAIL_FROM (production had 'EPE LAWA') into a full sender", async () => {
    const { outgoingMailConfig, senderFrom } = await import("../apps/main/lib/auth-mail-hook");
    expect(senderFrom("EPE LAWA")).toBe("EPE LAWA <hello@epelawa.com>");
    expect(outgoingMailConfig({ RESEND_API_KEY: "k", AUTH_EMAIL_FROM: "EPE LAWA" } as NodeJS.ProcessEnv).from).toBe("EPE LAWA <hello@epelawa.com>");
    expect(senderFrom("EPE LAWA <news@epelawa.com>")).toBe("EPE LAWA <news@epelawa.com>");
    expect(() => outgoingMailConfig({ RESEND_API_KEY: "k", AUTH_EMAIL_FROM: "x@gmail.com" } as NodeJS.ProcessEnv)).toThrow();
  });
});
