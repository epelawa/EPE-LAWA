create or replace function public.admin_danger_reset_metrics(p_confirm text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.staff_roles_authorized() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if coalesce(p_confirm, '') <> 'RESET ANALYTICS AND PAID ORDERS' then
    raise exception 'confirmation_mismatch';
  end if;

  delete from public.payment_events;
  delete from public.payments;
  delete from public.delivery_requests;
  delete from public.order_status_history;
  delete from public.order_items;
  delete from public.orders;
  delete from public.listing_order_payments;
  delete from public.listing_order_events;
  delete from public.listing_orders;
  delete from public.store_orders;
  delete from public.site_visits;
  delete from public.article_views;
  delete from public.business_contact_clicks;
  delete from public.reader_presence;

  perform public.audit_event('staff', 'danger.reset_metrics', 'site', null, 'success', '{}'::jsonb);
end;
$$;

revoke all on function public.admin_danger_reset_metrics(text) from public, anon, authenticated;
grant execute on function public.admin_danger_reset_metrics(text) to authenticated;
