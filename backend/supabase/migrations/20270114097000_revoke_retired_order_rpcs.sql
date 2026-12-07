-- Retired marketplace order functions (release audit).
--
-- Paystack, the storefront and marketplace orders were removed from the apps, but
-- the old request / advance functions stayed callable: Supabase's default
-- privileges had granted EXECUTE to anon and authenticated, so even a signed-out
-- visitor could still call them. No code uses them any more.
--
-- Revoke them from every request role. owns_order / sells_order stay executable by
-- signed-in members only (row-level policies on the old order tables call them);
-- the append-only trigger function needs no caller grant at all.

revoke all on function public.marketplace_order_request(uuid, integer, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.order_advance(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.owns_order(uuid) from public, anon;
revoke execute on function public.sells_order(uuid) from public, anon;
revoke execute on function public.guard_order_history_append_only() from public, anon, authenticated;
