import { beforeEach, expect, it, vi } from "vitest";
import { saveQueuedSupportReply } from "../apps/main/lib/queued-support-reply";
import type { SupabaseClient } from "../apps/main/node_modules/@supabase/supabase-js";
const rpc = vi.fn();
const db = { rpc } as unknown as SupabaseClient;
const args = { p_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", p_body: "Synthetic private reply", p_internal: false, p_status: "open" };
beforeEach(() => { rpc.mockReset(); });
it("keeps legacy online replies on their existing permission-checked RPC", async () => {
  rpc.mockResolvedValue({ data: { status: "open" }, error: null });
  expect(await saveQueuedSupportReply(db,args,undefined)).toEqual({ data: { status: "open" }, replayed: false, unavailable: false });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("staff_support_reply", args);
});
it.each(["", "bad/id", {}, null, "x".repeat(101)])("refuses malformed supplied operation identities without any fallback %#", async (id) => {
  expect((await saveQueuedSupportReply(db,args,id)).data).toBe(null);
  expect(rpc).not.toHaveBeenCalled();
});
it.each([false, true])("uses the saved identity and reports replay status %s without a second write", async (replayed) => {
  rpc.mockResolvedValue({ data: { ok: true, replayed, result: { status: "open" } }, error: null });
  expect(await saveQueuedSupportReply(db,args,"saved-operation")).toEqual({ data: { status: "open" }, replayed, unavailable: false });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("staff_queue_execute", { p_operation_id: "saved-operation", p_name: "support.reply", p_arguments: args });
});
it.each(["PGRST202", "42883"])("fails closed when the receipt migration is unavailable: %s", async (code) => {
  rpc.mockResolvedValue({ data: null, error: { code, message: "private fixture error" } });
  expect(await saveQueuedSupportReply(db,args,"saved-operation")).toEqual({ data: null, replayed: false, unavailable: true });
  expect(rpc).toHaveBeenCalledOnce();
});
it.each([null, { ok: false }, { ok: true }, { ok: true, replayed: "yes" }])("rejects malformed receipt responses %#", async (data) => {
  rpc.mockResolvedValue({ data, error: null });
  expect((await saveQueuedSupportReply(db,args,"saved-operation")).data).toBe(null);
  expect(rpc).toHaveBeenCalledOnce();
});
