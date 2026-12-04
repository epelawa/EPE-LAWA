-- EPE LAWA — the "Verified" badge is now the admin's choice.
--
-- Before: publishing a submission always recorded a verification (so every
-- published business showed "Verified"), and staff had to type at least 10
-- characters of evidence to publish or to tick Verified.
-- Now: staff publish with or without the badge, the evidence note is optional
-- (a neutral note is stored when it is left empty), and the badge can be
-- switched on or off later for any published listing. Every change is audited.

drop function if exists public.business_review_decide(uuid, text, text, text);

create or replace function public.business_review_decide(
  p_business_id uuid,
  p_status text,
  p_note text,
  p_evidence text,
  p_verify boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare previous text;
begin
  perform public.require_capability('business.review');
  if not exists(select 1 from public.staff_profiles sp where sp.user_id = auth.uid() and sp.is_active and not sp.must_change_password)
  then raise exception using errcode = '42501', message = 'staff_password_change_required'; end if;
  if p_status not in ('reviewing','published','rejected') or p_status is null
     or length(btrim(coalesce(p_note,''))) not between 5 and 1000
     or length(btrim(coalesce(p_evidence,''))) > 2000
  then raise exception using errcode = '22023', message = 'invalid_decision'; end if;
  select status into previous from public.businesses where id = p_business_id and deleted_at is null for update;
  if previous is null or previous not in ('submitted','reviewing')
  then raise exception using errcode = '40001', message = 'business_review_conflict'; end if;
  if p_status = 'published' and coalesce(p_verify, true) then
    insert into public.business_verifications(business_id, verified_by, note)
    values (p_business_id, auth.uid(), coalesce(nullif(btrim(coalesce(p_evidence,'')), ''), 'Checked by EPE LAWA staff'));
  end if;
  update public.businesses
    set status = p_status, updated_at = now(),
        published_at = case when p_status = 'published' then now() else published_at end
    where id = p_business_id;
  perform public.audit_event('staff', 'business.review', 'business', p_business_id, 'success',
    jsonb_build_object('from', previous, 'to', p_status, 'note', btrim(coalesce(p_note,'')), 'verified', p_status = 'published' and coalesce(p_verify, true)));
end $function$;

revoke all on function public.business_review_decide(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.business_review_decide(uuid, text, text, text, boolean) to authenticated, service_role;

create or replace function public.business_staff_create(p_name text, p_category_id uuid, p_description text, p_area text, p_address text, p_landmark text, p_phone text, p_whatsapp text, p_email text, p_website text, p_hours jsonb, p_verify boolean, p_evidence text, p_logo_key text default null::text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_id    uuid := gen_random_uuid();
  v_base  text;
  v_slug  text;
  v_n     integer := 1;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  perform public.require_capability('business.review');
  if p_name is null or char_length(btrim(p_name)) not between 2 and 160 then
    raise exception using errcode = '22023', message = 'business_name_invalid';
  end if;
  if not exists (select 1 from public.business_categories c where c.id = p_category_id and c.is_active) then
    raise exception using errcode = '23503', message = 'business_category_unavailable';
  end if;
  if p_hours is not null and jsonb_typeof(p_hours) <> 'object' then
    raise exception using errcode = '22023', message = 'business_hours_invalid';
  end if;
  if p_evidence is not null and char_length(btrim(p_evidence)) > 2000 then
    raise exception using errcode = '22023', message = 'verification_evidence_too_long';
  end if;
  if p_logo_key is not null and (char_length(p_logo_key) > 608 or p_logo_key !~ '^(https://[^[:space:]]{3,}|[a-z0-9][a-z0-9/._-]{2,})$') then
    raise exception using errcode = '22023', message = 'business_logo_invalid';
  end if;
  v_base := coalesce(public.slugify(btrim(p_name)), 'business');
  v_slug := v_base;
  loop
    exit when not exists (select 1 from public.businesses b where b.slug = v_slug);
    v_n := v_n + 1;
    if v_n > 50 then
      v_slug := v_base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
      exit;
    end if;
    v_slug := v_base || '-' || v_n::text;
  end loop;
  insert into public.businesses (
    slug, owner_user_id, name, category_id, description, area, address, landmark,
    phone, whatsapp, email, website, hours, logo_key, status, published_at
  ) values (
    v_slug, null, btrim(p_name), p_category_id,
    nullif(btrim(coalesce(p_description, '')), ''),
    nullif(btrim(coalesce(p_area, '')), ''),
    nullif(btrim(coalesce(p_address, '')), ''),
    nullif(btrim(coalesce(p_landmark, '')), ''),
    nullif(btrim(coalesce(p_phone, '')), ''),
    nullif(btrim(coalesce(p_whatsapp, '')), ''),
    nullif(btrim(coalesce(p_email, '')), ''),
    nullif(btrim(coalesce(p_website, '')), ''),
    p_hours,
    nullif(btrim(coalesce(p_logo_key, '')), ''),
    'published',
    now()
  ) returning id into v_id;
  if p_verify then
    insert into public.business_verifications (business_id, verified_by, note)
    values (v_id, v_actor, coalesce(nullif(btrim(coalesce(p_evidence, '')), ''), 'Checked by EPE LAWA staff'));
  end if;
  perform public.audit_event('staff', 'business.staff_create', 'business', v_id, 'success',
    jsonb_build_object('name', btrim(p_name), 'category_id', p_category_id, 'verified', coalesce(p_verify, false)));
  return v_id;
end;
$function$;

-- Switch the Verified badge on or off for a published listing.
create or replace function public.business_set_verified(p_business_id uuid, p_verified boolean, p_note text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare v_actor uuid := auth.uid();
begin
  perform public.require_capability('business.review');
  if not exists(select 1 from public.staff_profiles sp where sp.user_id = v_actor and sp.is_active and not sp.must_change_password)
  then raise exception using errcode = '42501', message = 'staff_password_change_required'; end if;
  if p_verified is null or (p_note is not null and char_length(btrim(p_note)) > 2000)
  then raise exception using errcode = '22023', message = 'invalid_request'; end if;
  if not exists (select 1 from public.businesses b where b.id = p_business_id and b.deleted_at is null)
  then raise exception using errcode = '22023', message = 'business_not_found'; end if;
  if p_verified then
    if not exists (select 1 from public.business_verifications v where v.business_id = p_business_id and v.superseded_at is null) then
      insert into public.business_verifications (business_id, verified_by, note)
      values (p_business_id, v_actor, coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Checked by EPE LAWA staff'));
    end if;
  else
    update public.business_verifications set superseded_at = now()
      where business_id = p_business_id and superseded_at is null;
  end if;
  perform public.audit_event('staff', 'business.verified', 'business', p_business_id, 'success', jsonb_build_object('verified', p_verified));
  return p_verified;
end;
$function$;

revoke all on function public.business_set_verified(uuid, boolean, text) from public, anon;
grant execute on function public.business_set_verified(uuid, boolean, text) to authenticated, service_role;
