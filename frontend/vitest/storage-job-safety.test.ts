import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ listBucket: vi.fn(), removeObject: vi.fn(), replaceObject: vi.fn(), readObject: vi.fn() }));
vi.mock("../apps/admin/lib/storage-r2", () => m);
import { openStorageJob, runStorageCleanup } from "../apps/admin/lib/storage-jobs";
import type { SupabaseClient } from "@supabase/supabase-js";
const ID = "ab000000-0000-4000-8000-000000000001";
const old = { key: "media/covers/old.webp", size: 100, uploaded: "2020-01-01T00:00:00Z", contentType: "image/webp" };
function fixture() {
  const updates: Array<Record<string, unknown>> = [];
  const rpc = vi.fn().mockResolvedValue({ data: [], error: null });
  const from = vi.fn(() => ({ update: (value: Record<string, unknown>) => ({ eq: async () => { updates.push(value); return { error: null }; } }) }));
  return { db: { rpc, from } as unknown as SupabaseClient, rpc, from, updates };
}
beforeEach(() => vi.clearAllMocks());
it("opens through the atomic database RPC only, with no fail-open count fallback", async () => {
  const f = fixture();
  f.rpc.mockResolvedValueOnce({ data: ID, error: null });
  expect(await openStorageJob(f.db, "cleanup", "public:check", null)).toEqual({ id: ID });
  expect(f.rpc).toHaveBeenCalledWith("storage_job_open", { p_kind: "cleanup", p_scope: "public:check", p_started_by: null });
  expect(f.from).not.toHaveBeenCalled();
  f.rpc.mockResolvedValueOnce({ data: null, error: { message: "missing migration" } });
  expect(await openStorageJob(f.db, "cleanup", "public", null)).toEqual({ error: true });
  f.rpc.mockResolvedValueOnce({ data: null, error: null });
  expect(await openStorageJob(f.db, "cleanup", "public", null)).toEqual({ busy: true });
});
it("refuses an incomplete inventory before looking for candidates or deleting", async () => {
  const f = fixture();
  m.listBucket.mockResolvedValue({ state: "ready", complete: false, objects: [old] });
  await runStorageCleanup(f.db, ID, { buckets: ["public"], dryRun: false });
  expect(f.rpc).not.toHaveBeenCalled();
  expect(m.removeObject).not.toHaveBeenCalled();
  expect(f.updates.at(-1)).toMatchObject({ status: "failed" });
});
it("refuses deletion when the reference check fails", async () => {
  const f = fixture();
  m.listBucket.mockResolvedValue({ state: "ready", complete: true, objects: [old] });
  f.rpc.mockResolvedValue({ data: null, error: { message: "unavailable" } });
  await runStorageCleanup(f.db, ID, { buckets: ["private"], dryRun: false });
  expect(m.removeObject).not.toHaveBeenCalled();
  expect(f.updates.at(-1)).toMatchObject({ status: "failed" });
});
it("does not partially delete media when the separate staged inventory failed", async () => {
  const f = fixture();
  m.listBucket.mockResolvedValueOnce({ state: "ready", complete: true, objects: [old] }).mockResolvedValueOnce({ state: "unavailable" });
  await runStorageCleanup(f.db, ID, { buckets: ["public"], dryRun: false });
  expect(m.removeObject).not.toHaveBeenCalled();
  expect(f.updates.at(-1)).toMatchObject({ status: "failed" });
});
