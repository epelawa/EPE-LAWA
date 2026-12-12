-- T149: delete a store completely.
-- The owner (from "Your store") or a stores admin can remove a store in one
-- step: the store row, its products and any unpaid fee orders go. Products
-- that an old marketplace order still points at are soft-deleted (hidden for
-- good) instead, because order_items keeps a RESTRICT link to them. Paid fee
-- orders stay as the payment record; the business itself is untouched and can
-- open a new, empty store later.
-- An owner can't delete a store that admins suspended (that would undo the
-- suspension); a stores admin can, and must give a reason.

create or replace function public.store_purge(p_business uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_products integer := 0;
  v_hidden integer := 0;
  v_orders integer := 0;
begin
  if not exists (select 1 from public.stores s where s.business_id = p_business) then
    raise exception using errcode = 'P0002', message = 'no_store';
  end if;
  -- Products still referenced by an order line: hide them for good.
  update public.products p set deleted_at = coalesce(p.deleted_at, now()), is_available = false
  where p.business_id = p_business
    and exists (select 1 from public.order_items i where i.product_id = p.id);
  get diagnostics v_hidden = row_count;
  delete from public.products p
  where p.business_id = p_business
    and not exists (select 1 from public.order_items i where i.product_id = p.id);
  get diagnostics v_products = row_count;
  delete from public.store_orders o where o.business_id = p_business and o.status <> 'paid';
  get diagnostics v_orders = row_count;
  delete from public.stores s where s.business_id = p_business;
  return jsonb_build_object('products_deleted', v_products, 'products_hidden', v_hidden, 'orders_deleted', v_orders);
end $$;
revoke all on function public.store_purge(uuid) from public, anon, authenticated;

-- Owner: "Delete store" in Your store.
create or replace function public.store_delete(p_business uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  perform public.store_owned(p_business);
  if exists (select 1 from public.stores s where s.business_id = p_business and s.status = 'suspended') then
    raise exception using errcode = '42501', message = 'store_suspended';
  end if;
  v_result := public.store_purge(p_business);
  perform public.audit_event('member', 'store.delete', 'business', p_business, 'success', v_result);
  return v_result;
end $$;
revoke all on function public.store_delete(uuid) from public, anon;
grant execute on function public.store_delete(uuid) to authenticated;

-- Stores admin: delete any store, with a reason (kept in the audit log).
create or replace function public.staff_store_delete(p_business uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
  v_result jsonb;
begin
  if not public.staff_can_stores() then raise exception using errcode = '42501', message = 'forbidden'; end if;
  if v_reason is null then raise exception using errcode = '22023', message = 'reason_required'; end if;
  v_result := public.store_purge(p_business);
  perform public.audit_event('staff', 'store.delete', 'business', p_business, 'success', v_result || jsonb_build_object('reason', v_reason));
  return v_result;
end $$;
revoke all on function public.staff_store_delete(uuid, text) from public, anon;
grant execute on function public.staff_store_delete(uuid, text) to authenticated;
