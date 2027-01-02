create or replace function public.member_delete_self(p_confirm text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_anonymized boolean := false;
begin
  if v_uid is null or coalesce(p_confirm, '') <> 'DELETE' then
    raise exception using errcode = '42501', message = 'confirmation_mismatch';
  end if;
  if exists (select 1 from public.staff_profiles where user_id = v_uid) then
    raise exception using errcode = '42501', message = 'member_delete_forbidden';
  end if;
  if not exists (select 1 from auth.users where id = v_uid) then
    raise exception 'member_not_found';
  end if;

  delete from auth.sessions where user_id = v_uid;
  update public.auth_email_tokens set revoked_at = now()
    where user_id = v_uid and purpose in ('reset', 'invite')
      and consumed_at is null and revoked_at is null;

  begin
    perform public.audit_event('member', 'member.delete_self', 'member', v_uid, 'success', jsonb_build_object('anonymized', false));
    delete from auth.users where id = v_uid;
    if not found then raise exception 'member_not_found'; end if;
    return;
  exception when foreign_key_violation or restrict_violation then
    null;
  end;

  v_anonymized := true;

  delete from public.payment_events e
    using public.payments p, public.orders o
    where e.provider = p.provider and e.event_id = p.raw_event_id
      and p.order_id = o.id and o.buyer_id = v_uid;
  update public.payments p set access_code = null, raw_event_id = null
    from public.orders o where p.order_id = o.id and o.buyer_id = v_uid;
  delete from public.delivery_requests d using public.orders o
    where d.order_id = o.id and o.buyer_id = v_uid;
  update public.order_status_history h set actor_id = null, note = null
    from public.orders o where h.order_id = o.id and o.buyer_id = v_uid;
  update public.orders set
    contact_name = 'Deleted member', contact_phone = '+0000000000',
    delivery_address = case when delivery_method = 'delivery' then 'Deleted member' else null end,
    delivery_landmark = null, notes = null, idempotency_key = null
    where buyer_id = v_uid;

  update public.listing_order_payments p set proof_key = null, reference = null, note = null
    where p.order_id in (select id from public.listing_orders where owner_user_id = v_uid);
  update public.listing_order_events e set actor_id = null, note = null, metadata = '{}'::jsonb
    where e.order_id in (select id from public.listing_orders where owner_user_id = v_uid);
  update public.listing_orders set owner_user_id = null, owner_viewed_by = null,
    custom_request = null, admin_notes = null, promo_code = null
    where owner_user_id = v_uid;
  update public.store_orders set user_id = null, payer_reference = null, proof_key = null
    where user_id = v_uid;

  update public.profiles set
    handle = 'deleted-' || substr(replace(v_uid::text, '-', ''), 1, 12),
    display_name = 'Deleted member', avatar_key = null, bio = null,
    is_verified = false, verified_at = null, verified_by = null,
    deleted_at = now(), message_policy = 'nobody', updated_at = now()
    where user_id = v_uid;
  delete from auth.identities where user_id = v_uid;
  update auth.users set
    email = 'deleted-' || replace(v_uid::text, '-', '') || '@deleted.invalid',
    email_confirmed_at = null, encrypted_password = '', raw_user_meta_data = '{}'::jsonb,
    raw_app_meta_data = '{}'::jsonb, phone = null, phone_confirmed_at = null,
    deleted_at = now(), last_sign_in_at = null, updated_at = now()
    where id = v_uid;

  perform public.audit_event('member', 'member.delete_self', 'member', v_uid, 'success', jsonb_build_object('anonymized', v_anonymized));
end;
$$;

revoke all on function public.member_delete_self(text) from public, anon, authenticated;
grant execute on function public.member_delete_self(text) to authenticated;
