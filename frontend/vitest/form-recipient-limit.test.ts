import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ rpc: vi.fn(), headers: vi.fn() }));
vi.mock("../apps/main/node_modules/next/headers", () => ({ headers: mock.headers }));
vi.mock("../apps/main/node_modules/@supabase/supabase-js", () => ({ createClient: () => ({ rpc: mock.rpc }) }));
import { formRecipientAllowance } from "../apps/main/lib/form-server";
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("VERCEL", "1"); vi.stubEnv("FORM_RATE_SECRET", "s".repeat(32));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://synthetic.supabase.co"); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic");
  mock.rpc.mockReset().mockResolvedValue({ data: true, error: null }); mock.headers.mockResolvedValue(new Headers());
});
afterEach(() => vi.unstubAllEnvs());
it("uses domain-separated opaque keys and the existing conservative shared enquiry budget", async () => {
  expect(await formRecipientAllowance(" Reader@Example.invalid ")).toBe(true);
  const first = mock.rpc.mock.calls[0][1];
  expect(first).toMatchObject({ p_scope: "enquiry", p_limit: 3, p_global_limit: 100 });
  expect(first.p_fingerprint).toMatch(/^[a-f0-9]{64}$/); expect(JSON.stringify(first)).not.toContain("Reader");
  await formRecipientAllowance("reader@example.invalid"); expect(mock.rpc.mock.calls[1][1].p_fingerprint).toBe(first.p_fingerprint);
  await formRecipientAllowance("other@example.invalid"); expect(mock.rpc.mock.calls[2][1].p_fingerprint).not.toBe(first.p_fingerprint);
});
it("refuses capped recipients, RPC errors and missing production secrets", async () => {
  mock.rpc.mockResolvedValueOnce({ data: false, error: null }); expect(await formRecipientAllowance("reader@example.invalid")).toBe(false);
  mock.rpc.mockResolvedValueOnce({ data: null, error: { code: "down" } }); expect(await formRecipientAllowance("reader@example.invalid")).toBe(false);
  vi.stubEnv("FORM_RATE_SECRET", ""); expect(await formRecipientAllowance("reader@example.invalid")).toBe(false);
  expect(mock.rpc).toHaveBeenCalledTimes(2);
});
