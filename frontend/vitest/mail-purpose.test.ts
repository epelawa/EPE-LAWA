import { describe, expect, it } from "vitest";
import { mailPurpose } from "../apps/main/lib/auth-mail-hook";

describe("mailPurpose — every Resend email is counted on the admin Emails page", () => {
  it("labels each sender by its idempotency namespace", () => {
    expect(mailPurpose("newsletter/abc")).toBe("newsletter");
    expect(mailPurpose("digest/abc")).toBe("digest");
    expect(mailPurpose("business-ack/1")).toBe("business");
    expect(mailPurpose("history-correction-ack/2")).toBe("history");
    expect(mailPurpose("ai-reply/3")).toBe("ai_reply");
    expect(mailPurpose("support-staff/1")).toBe("support");
    expect(mailPurpose("auth/hash")).toBe("account");
  });

  it("does not double-count account emails that log their own events", () => {
    expect(mailPurpose("auth-v2/hash")).toBeNull();
  });
});
