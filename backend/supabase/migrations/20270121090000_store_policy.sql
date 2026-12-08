-- Phase F (iOS): store-policy switch for paid listings.
--
-- app_settings 'store.policy' (public, read by the app):
--   ios_listing_prices  false (default): on iPhone the business form never shows
--                       plan prices or bank details; the listing goes to admin
--                       review and the admin agrees the plan and price with the
--                       owner, the "Talk to the admin" path that already exists.
--                       true: iPhone shows the same plan picker as Android, once
--                       the owner has decided this meets the App Store rules.
-- Android and the website are never affected.
--
-- staff_setting_set gains the key with a strict check (exactly one boolean
-- field). Everything else in the function is unchanged from 20270118090000.

insert into public.app_settings (key, value, is_public) values
  ('store.policy', '{"ios_listing_prices": false}'::jsonb, true)
on conflict (key) do nothing;

create or replace function public.staff_setting_set(p_key text, p_value jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_latest text;
  v_min text;
begin
  if not public.staff_full_admin() then raise exception using errcode = '42501', message = 'not_allowed'; end if;
  if p_key not in ('listing.admin_whatsapp', 'listing.bank', 'listing.payment_note', 'app.update', 'store.policy') then
    raise exception using errcode = '22023', message = 'unknown_setting'; end if;
  if p_key = 'listing.admin_whatsapp' and not (jsonb_typeof(p_value) = 'string'
     and (p_value #>> '{}' = '' or p_value #>> '{}' ~ '^\+?[0-9]{8,15}$')) then
    raise exception using errcode = '22023', message = 'invalid_whatsapp'; end if;
  if p_key = 'listing.bank' and jsonb_typeof(p_value) <> 'object' then
    raise exception using errcode = '22023', message = 'invalid_bank'; end if;
  if p_key = 'app.update' then
    if jsonb_typeof(p_value) <> 'object'
       or exists (select 1 from jsonb_object_keys(p_value) k where k not in ('latest_version', 'min_version', 'notes', 'ios_url'))
       or exists (select 1 from jsonb_each(p_value) e where jsonb_typeof(e.value) <> 'string') then
      raise exception using errcode = '22023', message = 'invalid_app_update'; end if;
    v_latest := coalesce(p_value ->> 'latest_version', '');
    v_min := coalesce(p_value ->> 'min_version', '');
    if (v_latest <> '' and public.app_version_parts(v_latest) is null)
       or (v_min <> '' and public.app_version_parts(v_min) is null) then
      raise exception using errcode = '22023', message = 'invalid_version'; end if;
    if v_min <> '' and (v_latest = '' or public.app_version_parts(v_min) > public.app_version_parts(v_latest)) then
      raise exception using errcode = '22023', message = 'minimum_above_latest'; end if;
    if char_length(coalesce(p_value ->> 'notes', '')) > 500 then
      raise exception using errcode = '22023', message = 'notes_too_long'; end if;
    if coalesce(p_value ->> 'ios_url', '') <> '' and p_value ->> 'ios_url' !~ '^https://apps\.apple\.com/[A-Za-z0-9/_.?=&-]{1,200}$' then
      raise exception using errcode = '22023', message = 'invalid_ios_url'; end if;
    p_value := jsonb_build_object('latest_version', v_latest, 'min_version', v_min,
      'notes', btrim(coalesce(p_value ->> 'notes', '')), 'ios_url', coalesce(p_value ->> 'ios_url', ''));
  end if;
  if p_key = 'store.policy' then
    if jsonb_typeof(p_value) <> 'object'
       or exists (select 1 from jsonb_object_keys(p_value) k where k <> 'ios_listing_prices')
       or jsonb_typeof(p_value -> 'ios_listing_prices') is distinct from 'boolean' then
      raise exception using errcode = '22023', message = 'invalid_store_policy'; end if;
  end if;
  if length(p_value::text) > 2000 then raise exception using errcode = '22023', message = 'setting_too_long'; end if;
  insert into public.app_settings (key, value, is_public, updated_at, updated_by)
    values (p_key, p_value, true, now(), auth.uid())
    on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  perform public.audit_event('staff', 'settings.update', 'setting', null, 'success', jsonb_build_object('key', p_key));
end $$;
revoke all on function public.staff_setting_set(text, jsonb) from public, anon;
grant execute on function public.staff_setting_set(text, jsonb) to authenticated;
