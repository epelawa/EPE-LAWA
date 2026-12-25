import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ rpc: vi.fn(), revalidate: vi.fn(), redirect: vi.fn() }));
vi.mock("../apps/admin/lib/supabase", () => ({ createStaffClient: async () => ({ rpc: m.rpc }) }));
vi.mock("../apps/admin/node_modules/next/cache", () => ({ revalidatePath: m.revalidate }));
vi.mock("../apps/admin/lib/admin-redirect", () => ({ adminRedirect: m.redirect }));
import { deleteMember } from "../apps/admin/app/(protected)/members/actions";

beforeEach(() => {
  vi.clearAllMocks();
  m.redirect.mockImplementation(async (href: string) => { throw new Error(`redirect:${href}`); });
});
function form(confirmed = false) {
  const data = new FormData();
  data.set("user_id", "ab000000-0000-4000-8000-000000000001");
  data.set("confirm_email", "member@example.invalid");
  if (confirmed) data.set("confirmed", "yes");
  return data;
}
it("refuses unconfirmed form submissions without calling the deletion RPC", async () => {
  await expect(deleteMember(form())).rejects.toThrow(/delete-confirm/);
  expect(m.rpc).not.toHaveBeenCalled();
});
it("uses the existing permission-checked audited RPC with the selected target email", async () => {
  m.rpc.mockResolvedValue({ error: null });
  await expect(deleteMember(form(true))).rejects.toThrow(/status=deleted/);
  expect(m.rpc).toHaveBeenCalledWith("admin_member_delete", {
    p_user_id: "ab000000-0000-4000-8000-000000000001", p_confirm_email: "member@example.invalid",
  });
  expect(m.revalidate).toHaveBeenCalledWith("/members");
});
it("does not claim success when the database rejects a protected target", async () => {
  m.rpc.mockResolvedValue({ error: { message: "member_delete_forbidden" } });
  await expect(deleteMember(form(true))).rejects.toThrow(/delete-mismatch/);
  expect(m.revalidate).not.toHaveBeenCalled();
});
