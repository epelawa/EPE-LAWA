import { beforeEach, expect, test, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const storage = vi.hoisted(() => ({ removeObject: vi.fn() }));
vi.mock("../apps/admin/lib/storage-r2", () => storage);
import { expireManagedMedia } from "../apps/admin/lib/managed-media-expiry";

const row = { asset_id: "10000000-0000-4000-8000-000000000001", object_key: "media/managed-content/old.mp4" };

function fixture() {
  const rpc = vi.fn(async (name: string) => {
    if (name === "managed_media_cleanup_due") return { data: [row], error: null };
    if (name === "managed_media_claim_cleanup" || name === "managed_media_finish_cleanup") return { data: true, error: null };
    return { data: 1, error: null };
  });
  return { rpc, db: { rpc } as unknown as SupabaseClient };
}

beforeEach(() => {
  vi.clearAllMocks();
  storage.removeObject.mockResolvedValue(true);
});

test("managed media dry run never marks, claims or deletes objects", async () => {
  const { db, rpc } = fixture();
  const stats = await expireManagedMedia(db, true);
  expect(stats).toMatchObject({ scanned: 1, eligible: 1, removed: 0, failed: 0, dryRun: true });
  expect(rpc.mock.calls.some(([name]) => name === "managed_media_expire_due")).toBe(false);
  expect(rpc.mock.calls.some(([name]) => name === "managed_media_claim_cleanup")).toBe(false);
  expect(storage.removeObject).not.toHaveBeenCalled();
});

test("managed media deletion finishes metadata only after R2 acknowledgment", async () => {
  const { db, rpc } = fixture();
  const stats = await expireManagedMedia(db, false);
  expect(stats.removed).toBe(1);
  expect(storage.removeObject).toHaveBeenCalledWith("public", row.object_key);
  const finish = rpc.mock.calls.find(([name]) => name === "managed_media_finish_cleanup");
  expect(finish?.[1]).toMatchObject({ p_id: row.asset_id, p_deleted: true });
});

test("a lost reference claim or failed R2 delete never reports a removal", async () => {
  const { db, rpc } = fixture();
  rpc.mockImplementation(async (name: string) => name === "managed_media_claim_cleanup" ? { data: false, error: null } : { data: [row], error: null });
  const skipped = await expireManagedMedia(db, false);
  expect(skipped.removed).toBe(0);
  expect(storage.removeObject).not.toHaveBeenCalled();

  vi.clearAllMocks();
  rpc.mockImplementation(async (name: string) => {
    if (name === "managed_media_cleanup_due") return { data: [row], error: null };
    if (name === "managed_media_claim_cleanup" || name === "managed_media_finish_cleanup") return { data: true, error: null };
    return { data: 1, error: null };
  });
  storage.removeObject.mockResolvedValue(false);
  const failed = await expireManagedMedia(db, false);
  expect(failed.failed).toBe(1);
  expect(failed.removed).toBe(0);
  const finish = rpc.mock.calls.find(([name]) => name === "managed_media_finish_cleanup");
  expect(finish?.[1]).toMatchObject({ p_deleted: false });
});

test("an incomplete managed-media inventory stops before deletion", async () => {
  const { db, rpc } = fixture();
  rpc.mockImplementation(async (name: string) => name === "managed_media_cleanup_due" ? { data: null, error: { message: "unavailable" } } : { data: true, error: null });
  await expect(expireManagedMedia(db, false)).rejects.toThrow("cleanup_inventory_failed");
  expect(storage.removeObject).not.toHaveBeenCalled();
});
