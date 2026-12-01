import "server-only";
import { authAdmin } from "./auth-email/service";
import { isValidHandle } from "./member-handle";

/**
 * Last-resort profile creation for a member whose identity has ALREADY been
 * verified server-side (confirmed email, handle checked as available). Used
 * when the `bootstrap_verified_member_profile` RPC returns false or errors —
 * Google sign-ups used to stall on "Finish your member profile" forever.
 * Never import this from a "use server" export: it trusts its caller.
 */
export async function createVerifiedProfileDirect(userId: string, handle: string, displayName: string): Promise<"ok" | "taken" | "failed"> {
  const name = displayName.trim();
  if (!userId || !isValidHandle(handle) || name.length < 1 || name.length > 60) return "failed";
  try {
    const db = authAdmin();
    const { error } = await db.from("profiles").insert({ user_id: userId, handle, display_name: name });
    if (!error) return "ok";
    if (error.code === "23505") {
      const { data } = await db.from("profiles").select("user_id").eq("user_id", userId).maybeSingle();
      return data ? "ok" : "taken";
    }
    console.error("profile repair insert failed", { code: error.code });
    return "failed";
  } catch (error) {
    console.error("profile repair unavailable", { message: error instanceof Error ? error.message.slice(0, 120) : "unknown" });
    return "failed";
  }
}
