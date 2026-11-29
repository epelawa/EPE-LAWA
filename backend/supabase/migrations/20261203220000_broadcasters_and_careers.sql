-- Broadcasters roster and Careers (jobs + applications).
-- Public reads go through security-invoker views; every write is a
-- security-definer RPC gated on a staff capability. Anon writes never touch
-- these tables directly: job applications are inserted by the server action
-- through the form admin client, exactly like business submissions.

-- A dedicated capability so HR-type access can be granted without touching
-- editorial or radio rights.
insert into public.capabilities (key, description) values
  ('careers.manage', 'Publish job openings and review applications')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Broadcasters
-- ---------------------------------------------------------------------------
create table if not exists public.broadcasters (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(btrim(name)) between 2 and 160),
  role          text not null check (char_length(btrim(role)) between 2 and 160),
  photo_key     text,
  photo_alt     text check (photo_alt is null or char_length(photo_alt) <= 300),
  highlights    text check (highlights is null or char_length(highlights) <= 4000),
  sort_order    integer not null default 100,
  status        text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  revision      integer not null default 1,
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

drop trigger if exists broadcasters_set_updated_at on public.broadcasters;
create trigger broadcasters_set_updated_at
  before update on public.broadcasters
  for each row execute function public.set_updated_at();

alter table public.broadcasters enable row level security;
revoke all on public.broadcasters from anon, authenticated;

drop policy if exists broadcasters_read_published on public.broadcasters;
create policy broadcasters_read_published on public.broadcasters
  for select to anon, authenticated
  using (status = 'published');

drop policy if exists broadcasters_read_staff on public.broadcasters;
create policy broadcasters_read_staff on public.broadcasters
  for select to authenticated
  using (public.has_capability('radio.manage'));

create or replace view public.published_broadcasters
  with (security_invoker = true)
as
select
  b.id,
  b.name,
  b.role,
  b.photo_key,
  b.photo_alt,
  b.highlights,
  b.sort_order,
  b.published_at
from public.broadcasters b
where b.status = 'published';
grant select on public.published_broadcasters to anon, authenticated;

-- Create or update one broadcaster. Optimistic revision locking, same as radio authoring.
create or replace function public.broadcaster_save(
  p_id               uuid,
  p_expected_revision integer,
  p_name             text,
  p_role             text,
  p_highlights       text,
  p_photo_key        text,
  p_photo_alt        text,
  p_sort_order       integer,
  p_status           text
)
returns table(resource_id uuid, new_revision integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
  v_revision integer;
begin
  perform public.require_capability('radio.manage');
  if v_actor is null then
    raise exception using errcode = '42501', message = 'broadcaster_save_denied';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 2 and 160
     or p_role is null or char_length(btrim(p_role)) not between 2 and 160 then
    raise exception using errcode = '22023', message = 'invalid_broadcaster_fields';
  end if;
  if p_highlights is not null and char_length(p_highlights) > 4000 then
    raise exception using errcode = '22023', message = 'invalid_highlights_length';
  end if;
  if p_photo_key is not null and (p_photo_key = '' or char_length(p_photo_key) > 300) then
    raise exception using errcode = '22023', message = 'invalid_photo_key';
  end if;
  if p_photo_key is not null and (p_photo_alt is null or char_length(btrim(p_photo_alt)) < 3) then
    raise exception using errcode = '22023', message = 'photo_alt_required';
  end if;
  if p_status not in ('draft', 'published', 'retired') then
    raise exception using errcode = '22023', message = 'invalid_broadcaster_status';
  end if;

  if p_id is null then
    insert into public.broadcasters (name, role, highlights, photo_key, photo_alt, sort_order, status, published_at)
    values (btrim(p_name), btrim(p_role), nullif(p_highlights, ''), p_photo_key, p_photo_alt,
      coalesce(p_sort_order, 100), p_status, case when p_status = 'published' then now() else null end)
    returning id, revision into v_id, v_revision;
  else
    update public.broadcasters set
      name = btrim(p_name),
      role = btrim(p_role),
      highlights = nullif(p_highlights, ''),
      photo_key = p_photo_key,
      photo_alt = p_photo_alt,
      sort_order = coalesce(p_sort_order, 100),
      status = p_status,
      published_at = case when p_status = 'published' then coalesce(published_at, now()) else published_at end,
      revision = revision + 1,
      updated_at = now()
    where id = p_id and revision = p_expected_revision
    returning id, revision into v_id, v_revision;
  end if;

  if v_id is null then
    raise exception using errcode = '40001', message = 'broadcaster_revision_conflict',
      hint = 'Reload the broadcaster list before saving again.';
  end if;

  perform public.audit_event('staff', 'broadcaster.save', 'broadcaster', v_id, 'success',
    jsonb_build_object('status', p_status, 'revision', v_revision));
  return query select v_id, v_revision;
end;
$$;
revoke all on function public.broadcaster_save(uuid, integer, text, text, text, text, text, integer, text) from public, anon;
grant execute on function public.broadcaster_save(uuid, integer, text, text, text, text, text, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Careers: postings and applications
-- ---------------------------------------------------------------------------
create table if not exists public.job_postings (
  id              uuid primary key default gen_random_uuid(),
  slug            citext not null unique,
  title           text not null check (char_length(btrim(title)) between 3 and 200),
  department      text,
  location        text not null default 'Epe, Lagos State',
  employment_type text not null default 'full-time'
                  check (employment_type in ('full-time', 'part-time', 'contract', 'internship', 'volunteer')),
  description     text not null check (char_length(description) between 10 and 8000),
  requirements    text check (requirements is null or char_length(requirements) <= 4000),
  apply_by        date,
  status          text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  revision        integer not null default 1,
  published_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.job_applications (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references public.job_postings(id) on delete cascade,
  full_name   text not null check (char_length(btrim(full_name)) between 2 and 160),
  email       text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone       text check (phone is null or char_length(phone) <= 24),
  note        text check (note is null or char_length(note) <= 3000),
  status      text not null default 'received' check (status in ('received', 'reviewing', 'shortlisted', 'accepted', 'rejected')),
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists job_applications_job_idx on public.job_applications (job_id, created_at);

drop trigger if exists job_postings_set_updated_at on public.job_postings;
create trigger job_postings_set_updated_at
  before update on public.job_postings
  for each row execute function public.set_updated_at();

alter table public.job_postings enable row level security;
revoke all on public.job_postings from anon, authenticated;
alter table public.job_applications enable row level security;
revoke all on public.job_applications from anon, authenticated;

drop policy if exists job_postings_read_open on public.job_postings;
create policy job_postings_read_open on public.job_postings
  for select to anon, authenticated
  using (status = 'open');

drop policy if exists job_postings_read_staff on public.job_postings;
create policy job_postings_read_staff on public.job_postings
  for select to authenticated
  using (public.has_capability('careers.manage'));

-- Applications contain candidate personal data; staff with the capability read them,
-- nobody else. There is deliberately no anon policy.
drop policy if exists job_applications_read_staff on public.job_applications;
create policy job_applications_read_staff on public.job_applications
  for select to authenticated
  using (public.has_capability('careers.manage'));

create or replace view public.open_job_postings
  with (security_invoker = true)
as
select
  j.id,
  j.slug::text as slug,
  j.title,
  j.department,
  j.location,
  j.employment_type,
  j.description,
  j.requirements,
  j.apply_by,
  j.published_at
from public.job_postings j
where j.status = 'open';
grant select on public.open_job_postings to anon, authenticated;

create or replace function public.job_save(
  p_id               uuid,
  p_expected_revision integer,
  p_title            text,
  p_department       text,
  p_location         text,
  p_employment_type  text,
  p_description      text,
  p_requirements     text,
  p_apply_by         date,
  p_status           text
)
returns table(resource_id uuid, new_revision integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
  v_revision integer;
  v_slug text;
begin
  perform public.require_capability('careers.manage');
  if v_actor is null then
    raise exception using errcode = '42501', message = 'job_save_denied';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 3 and 200
     or p_description is null or char_length(btrim(p_description)) not between 10 and 8000 then
    raise exception using errcode = '22023', message = 'invalid_job_fields';
  end if;
  if p_employment_type is not null and p_employment_type not in
     ('full-time', 'part-time', 'contract', 'internship', 'volunteer') then
    raise exception using errcode = '22023', message = 'invalid_employment_type';
  end if;
  if p_status not in ('draft', 'open', 'closed') then
    raise exception using errcode = '22023', message = 'invalid_job_status';
  end if;

  if p_id is null then
    v_slug := lower(
      regexp_replace(
        regexp_replace(btrim(p_title), '[^a-zA-Z0-9]+', '-', 'g'),
        '^-+|-+$', '', 'g'
      )
    );
    if v_slug = '' or v_slug is null then
      v_slug := 'job';
    end if;
    if exists (select 1 from public.job_postings j where lower(j.slug::text) = v_slug) then
      v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    end if;
    insert into public.job_postings (slug, title, department, location, employment_type, description, requirements, apply_by, status, published_at)
    values (v_slug::public.citext, btrim(p_title), nullif(p_department, ''), nullif(p_location, '') or 'Epe, Lagos State',
      coalesce(p_employment_type, 'full-time'), btrim(p_description), nullif(p_requirements, ''), p_apply_by,
      p_status, case when p_status = 'open' then now() else null end)
    returning id, revision into v_id, v_revision;
  else
    update public.job_postings set
      title = btrim(p_title),
      department = nullif(p_department, ''),
      location = nullif(p_location, '') or 'Epe, Lagos State',
      employment_type = coalesce(p_employment_type, 'full-time'),
      description = btrim(p_description),
      requirements = nullif(p_requirements, ''),
      apply_by = p_apply_by,
      status = p_status,
      published_at = case when p_status = 'open' then coalesce(published_at, now()) else published_at end,
      revision = revision + 1,
      updated_at = now()
    where id = p_id and revision = p_expected_revision
    returning id, revision into v_id, v_revision;
  end if;

  if v_id is null then
    raise exception using errcode = '40001', message = 'job_revision_conflict',
      hint = 'Reload the job list before saving again.';
  end if;

  perform public.audit_event('staff', 'job.save', 'job_posting', v_id, 'success',
    jsonb_build_object('status', p_status, 'revision', v_revision));
  return query select v_id, v_revision;
end;
$$;
revoke all on function public.job_save(uuid, integer, text, text, text, text, text, text, date, text) from public, anon;
grant execute on function public.job_save(uuid, integer, text, text, text, text, text, text, date, text) to authenticated;

create or replace function public.job_application_decide(
  p_application_id uuid,
  p_status         text,
  p_note           text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  perform public.require_capability('careers.manage');
  if v_actor is null then
    raise exception using errcode = '42501', message = 'job_application_decide_denied';
  end if;
  if p_status not in ('received', 'reviewing', 'shortlisted', 'accepted', 'rejected') then
    raise exception using errcode = '22023', message = 'invalid_application_status';
  end if;
  if p_status in ('accepted', 'rejected') and coalesce(char_length(btrim(coalesce(p_note, ''))), 0) < 5 then
    raise exception using errcode = '22023', message = 'decision_note_required';
  end if;

  update public.job_applications
  set status = p_status,
      decided_at = case when p_status in ('accepted', 'rejected') then now() else decided_at end
  where id = p_application_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'application_not_found';
  end if;

  perform public.audit_event('staff', 'job.application_decide', 'job_application', p_application_id, 'success',
    jsonb_build_object('status', p_status));
end;
$$;
revoke all on function public.job_application_decide(uuid, text, text) from public, anon;
grant execute on function public.job_application_decide(uuid, text, text) to authenticated;
