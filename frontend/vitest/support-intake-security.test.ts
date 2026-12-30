import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ challenge: vi.fn(), recipient: vi.fn(), rate: vi.fn(), db: vi.fn(), email: vi.fn(), add: vi.fn(), notify: vi.fn(), query: vi.fn() }));
vi.mock("../apps/main/node_modules/next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../apps/main/lib/form-challenge", () => ({ verifyFormChallenge: mock.challenge }));
vi.mock("../apps/main/lib/form-server", () => ({ formAdminClient: mock.db, formRateAllowance: mock.rate, formRateMessage: async () => "limited", formRecipientAllowance: mock.recipient, formRecipientLimitedMessage: "recipient limited" }));
vi.mock("../apps/main/lib/auth-mail-hook", () => ({ deliverResendMessage: mock.notify, outgoingMailConfig: () => ({}), emailShell: () => "shell" }));
vi.mock("../apps/main/lib/support/tickets", () => ({
  accessToken: () => "private", tokenHash: () => "hash", newReference: () => "EPE-ABC123", TICKET_COLUMNS: "id,reference", sendTicketEmail: mock.email, addTicketMessage: mock.add,
  ticketUrl: () => "https://epelawa.com/support/ticket/EPE-ABC123?token=private", ticketForLink: vi.fn(),
}));
import { findSupportTicket, openSupportTicket } from "../apps/main/app/support/actions";
const idle = { status: "idle" as const, message: "" };
const ticket = { id: "synthetic", reference: "EPE-ABC123", requester_email: "reader@example.invalid", subject: "Untrusted marketing https://bad.invalid" };
function data() {
  const f = new FormData();
  for (const [key, value] of Object.entries({ name: "Test Reader", email: "reader@example.invalid", category: "technical", subject: "Untrusted marketing https://bad.invalid", message: "Please help with an issue.", reference: "EPE-ABC123", "cf-turnstile-response": "token" })) f.set(key, value);
  return f;
}
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv("ENQUIRY_INTAKE_ENABLED", "true"); vi.stubEnv("SUPPORT_TICKETS_ENABLED", "true");
  mock.rate.mockResolvedValue(true); mock.recipient.mockResolvedValue(true); mock.challenge.mockResolvedValue({ ok: true }); mock.email.mockResolvedValue(true); mock.add.mockResolvedValue(true);
  mock.query.mockResolvedValue({ data: ticket, error: null });
  const query = { insert: () => query, select: () => query, eq: () => query, maybeSingle: mock.query };
  mock.db.mockReturnValue({ from: () => query });
});
afterEach(() => vi.unstubAllEnvs());
describe("public support email entry points", () => {
  it.each([openSupportTicket, findSupportTicket])("rejects direct server-action calls without a verified challenge", async (action) => {
    mock.challenge.mockResolvedValue({ ok: false, message: "verification refused" });
    expect(await action(idle, data())).toEqual({ status: "error", message: "verification refused" });
    expect(mock.db).not.toHaveBeenCalled(); expect(mock.email).not.toHaveBeenCalled(); expect(mock.notify).not.toHaveBeenCalled();
  });
  it("uses separate action contexts for opening and finding", async () => {
    await openSupportTicket(idle, data()); expect(mock.challenge).toHaveBeenLastCalledWith("token", "support_open");
    await findSupportTicket(idle, data()); expect(mock.challenge).toHaveBeenLastCalledWith("token", "support_find");
  });
  it("does not create a ticket or email a capped recipient", async () => {
    mock.recipient.mockResolvedValue(false); expect((await openSupportTicket(idle, data())).status).toBe("error");
    expect(mock.db).not.toHaveBeenCalled(); expect(mock.email).not.toHaveBeenCalled();
  });
  it("sends just one requester confirmation plus a staff notice, without echoing arbitrary subjects", async () => {
    expect((await openSupportTicket(idle, data())).status).toBe("success");
    expect(mock.email).toHaveBeenCalledTimes(1); expect(mock.notify).toHaveBeenCalledTimes(1);
    expect(mock.email.mock.calls[0][2]).not.toContain("bad.invalid");
  });
  it("keeps lookup results generic, including rate-limited recipients", async () => {
    const found = await findSupportTicket(idle, data()); expect(mock.email).toHaveBeenCalledTimes(1);
    expect(mock.email.mock.calls[0][2]).not.toContain("bad.invalid");
    mock.email.mockClear(); mock.query.mockResolvedValue({ data: null });
    expect(await findSupportTicket(idle, data())).toEqual(found); expect(mock.email).not.toHaveBeenCalled();
    mock.db.mockClear(); mock.recipient.mockResolvedValue(false);
    expect(await findSupportTicket(idle, data())).toEqual(found); expect(mock.db).not.toHaveBeenCalled();
  });
  it.each([openSupportTicket, findSupportTicket])("does not verify or send after the network limit refuses", async (action) => {
    mock.rate.mockResolvedValue(false); expect((await action(idle, data())).status).toBe("error");
    expect(mock.challenge).not.toHaveBeenCalled(); expect(mock.email).not.toHaveBeenCalled();
  });
});
